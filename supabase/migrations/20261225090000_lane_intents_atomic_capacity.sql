CREATE TABLE public.lane_intents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lane_id text NOT NULL REFERENCES public.lanes(id) ON DELETE CASCADE,
  vehicle_type text NOT NULL CHECK (vehicle_type IN ('2W','4W')),
  device_hash text NOT NULL,
  source text NOT NULL CHECK (source IN ('WEB','WHATSAPP','VOICE')),
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','ARRIVED','CANCELLED','EXPIRED')),
  created_at bigint NOT NULL,
  expires_at bigint NOT NULL CHECK (expires_at > created_at)
);
CREATE INDEX lane_intents_lane_status_expiry ON public.lane_intents(lane_id, status, expires_at);
CREATE INDEX lane_intents_device ON public.lane_intents(device_hash);
CREATE UNIQUE INDEX lane_intents_active_device ON public.lane_intents(device_hash) WHERE status = 'ACTIVE';
CREATE INDEX lane_intents_active_expiry ON public.lane_intents(expires_at) WHERE status = 'ACTIVE';
ALTER TABLE public.lane_intents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lane_intents FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.lane_intents TO service_role;

CREATE FUNCTION public.register_lane_intent(p_lane_id text, p_vehicle_type text, p_device_hash text, p_source text)
RETURNS bigint LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  now_ms bigint;
  until_ms bigint;
BEGIN
  -- Serialize replacements even when the device has no previous row.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_device_hash, 0));
  now_ms := floor(extract(epoch FROM clock_timestamp()) * 1000);
  SELECT now_ms + least(12, greatest(10, walk_minutes + 7)) * 60000
    INTO STRICT until_ms FROM public.lanes WHERE id = p_lane_id;
  UPDATE public.lane_intents
    SET status = CASE WHEN expires_at <= now_ms THEN 'EXPIRED' ELSE 'CANCELLED' END
    WHERE device_hash = p_device_hash AND status = 'ACTIVE';
  INSERT INTO public.lane_intents(lane_id, vehicle_type, device_hash, source, created_at, expires_at)
    VALUES (p_lane_id, p_vehicle_type, p_device_hash, p_source, now_ms, until_ms);
  RETURN until_ms;
END;
$$;

-- Aggregate in Postgres so PostgREST's row limit never truncates the driver count.
CREATE FUNCTION public.lane_demand()
RETURNS TABLE(lane_id text, en_route_2w bigint, en_route_4w bigint)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT i.lane_id, count(*) FILTER (WHERE vehicle_type = '2W'), count(*) FILTER (WHERE vehicle_type = '4W')
  FROM public.lane_intents i
  WHERE status = 'ACTIVE' AND expires_at > extract(epoch FROM statement_timestamp()) * 1000
  GROUP BY i.lane_id
$$;

-- Count the peak simultaneous claims in [start, end), including check-ins
-- that survive a fee change. Adjacent reservations can reuse the same spot.
CREATE FUNCTION public.lane_peak_claims(p_lane_id text, p_vehicle_type text, p_start bigint, p_end bigint)
RETURNS integer LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  WITH claims AS (
    SELECT start_time AS starts, end_time AS ends FROM public.bookings
    WHERE lane_id = p_lane_id AND vehicle_type = p_vehicle_type
      AND status IN ('CONFIRMED','AWAITING_VERIFICATION','APPROVED','ACTIVE')
      AND start_time < p_end AND end_time > p_start
    UNION ALL
    SELECT created_at, expires_at FROM public.check_ins
    WHERE lane_id = p_lane_id AND vehicle_type = p_vehicle_type
      AND created_at < p_end AND expires_at > p_start
  ), changes AS (
    SELECT starts AS at_ms, 1 AS delta FROM claims
    UNION ALL SELECT ends, -1 FROM claims
  ), concurrent AS (
    SELECT sum(delta) OVER (ORDER BY at_ms RANGE UNBOUNDED PRECEDING) AS n FROM changes
  )
  SELECT coalesce(max(n), 0)::integer FROM concurrent
$$;

-- Both writers acquire the same row lock. Read the claims in a subsequent
-- statement so a waiter sees the previous writer's commit at READ COMMITTED.
CREATE FUNCTION public.lock_lane_capacity(p_lane_id text, p_vehicle_type text, p_start bigint,
  p_end bigint, p_limit integer, p_free boolean)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  lane public.lanes;
  capacity integer;
BEGIN
  SELECT * INTO STRICT lane FROM public.lanes WHERE id = p_lane_id FOR UPDATE;
  IF p_end <= p_start OR p_vehicle_type NOT IN ('2W','4W') THEN
    RAISE EXCEPTION 'Invalid parking request';
  END IF;
  capacity := CASE WHEN p_vehicle_type = '2W' THEN lane.capacity_2w ELSE lane.capacity_4w END;
  -- The server may lower the physical ceiling for estimated unregistered cars.
  IF (lane.fee_type = 'free') <> p_free
     OR (lane.captain_status = 'FULL' AND p_start <= extract(epoch FROM clock_timestamp()) * 1000)
     OR public.lane_peak_claims(p_lane_id, p_vehicle_type, p_start, p_end) >= least(capacity, p_limit)
  THEN
    RAISE SQLSTATE 'PT409' USING MESSAGE = 'LANE_FULL';
  END IF;
END;
$$;

CREATE FUNCTION public.create_checkin_atomic(p_checkin jsonb, p_device_hash text DEFAULT NULL, p_limit integer DEFAULT NULL)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  c public.check_ins := jsonb_populate_record(NULL::public.check_ins, p_checkin);
BEGIN
  PERFORM public.lock_lane_capacity(c.lane_id, c.vehicle_type, c.created_at, c.expires_at, p_limit, true);
  INSERT INTO public.check_ins SELECT c.*;
  IF p_device_hash IS NOT NULL THEN
    UPDATE public.lane_intents SET status = 'ARRIVED'
      WHERE device_hash = p_device_hash AND lane_id = c.lane_id AND vehicle_type = c.vehicle_type
        AND status = 'ACTIVE' AND expires_at > extract(epoch FROM clock_timestamp()) * 1000;
  END IF;
  RETURN c.id;
END;
$$;

CREATE FUNCTION public.create_booking_atomic(p_booking jsonb, p_limit integer DEFAULT NULL)
RETURNS public.bookings LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  b public.bookings := jsonb_populate_record(NULL::public.bookings, p_booking);
BEGIN
  PERFORM public.lock_lane_capacity(b.lane_id, b.vehicle_type, b.start_time, b.end_time, p_limit, false);
  IF EXISTS (SELECT 1 FROM public.bookings WHERE lane_id = b.lane_id
    AND regexp_replace(upper(vehicle_reg), '[^A-Z0-9]', '', 'g') =
        regexp_replace(upper(b.vehicle_reg), '[^A-Z0-9]', '', 'g')
    AND status IN ('CONFIRMED','AWAITING_VERIFICATION','APPROVED','ACTIVE')
    AND start_time < b.end_time AND end_time > b.start_time) THEN
    RAISE SQLSTATE 'PT409' USING MESSAGE = 'VEHICLE_OVERLAP';
  END IF;
  INSERT INTO public.bookings (id, lane_id, lane_name, area, vehicle_type, vehicle_reg, driver_name,
    driver_mobile, start_time, end_time, duration_minutes, amount_inr, payment_status, qr_token_hash,
    qr_token_preview, status, created_at, updated_at)
  VALUES (b.id, b.lane_id, b.lane_name, b.area, b.vehicle_type, b.vehicle_reg, b.driver_name,
    b.driver_mobile, b.start_time, b.end_time, b.duration_minutes, b.amount_inr, b.payment_status,
    b.qr_token_hash, b.qr_token_preview, b.status, b.created_at, b.updated_at)
  RETURNING * INTO b;
  RETURN b;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.register_lane_intent(text,text,text,text), public.lane_demand(),
  public.lane_peak_claims(text,text,bigint,bigint), public.lock_lane_capacity(text,text,bigint,bigint,integer,boolean),
  public.create_checkin_atomic(jsonb,text,integer), public.create_booking_atomic(jsonb,integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.register_lane_intent(text,text,text,text), public.lane_demand(),
  public.lane_peak_claims(text,text,bigint,bigint), public.lock_lane_capacity(text,text,bigint,bigint,integer,boolean),
  public.create_checkin_atomic(jsonb,text,integer), public.create_booking_atomic(jsonb,integer)
  TO service_role;
