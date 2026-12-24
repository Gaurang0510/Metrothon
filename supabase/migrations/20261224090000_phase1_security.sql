-- Existing and seeded passes have no owner credential and expire normally.
ALTER TABLE public.check_ins ADD COLUMN checkout_token_hash text;

-- Keep old event text private. Only messages written for the public feed opt in.
ALTER TABLE public.system_events ADD COLUMN is_public boolean NOT NULL DEFAULT false;
CREATE INDEX idx_public_events_timestamp ON public.system_events ("timestamp" DESC) WHERE is_public;

-- Preserve existing accounts, including accounts previously disabled by an admin.
ALTER TABLE public.captains ADD COLUMN approval_pending boolean NOT NULL DEFAULT false;
ALTER TABLE public.captains ALTER COLUMN is_active SET DEFAULT false;
ALTER TABLE public.captains ADD CONSTRAINT pending_captains_inactive
  CHECK (NOT (approval_pending AND is_active));

-- All Vercel instances share the same counters. Store only hashed bucket keys.
CREATE TABLE public.auth_rate_limits (
  bucket text PRIMARY KEY,
  attempts integer NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX idx_auth_rate_limits_expiry ON public.auth_rate_limits (expires_at);
ALTER TABLE public.auth_rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.auth_rate_limits FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.auth_rate_limits TO service_role;

-- Return zero if the attempt is allowed, otherwise seconds until the window resets.
CREATE FUNCTION public.consume_auth_attempt(p_bucket text, p_limit integer)
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  current_time_utc timestamptz := clock_timestamp();
  window_end timestamptz := current_time_utc + interval '10 minutes';
  counter public.auth_rate_limits;
BEGIN
  INSERT INTO public.auth_rate_limits AS existing (bucket, attempts, expires_at)
  VALUES (p_bucket, 1, window_end)
  ON CONFLICT (bucket) DO UPDATE SET
    attempts = CASE WHEN existing.expires_at <= current_time_utc THEN 1
                    ELSE least(existing.attempts + 1, p_limit + 1) END,
    expires_at = CASE WHEN existing.expires_at <= current_time_utc THEN window_end
                      ELSE existing.expires_at END
  RETURNING * INTO counter;

  IF counter.attempts > p_limit THEN
    RETURN greatest(1, ceil(extract(epoch FROM counter.expires_at - current_time_utc))::integer);
  END IF;
  RETURN 0;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.consume_auth_attempt(text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_auth_attempt(text, integer) TO service_role;
