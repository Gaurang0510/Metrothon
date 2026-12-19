-- GullyPass / ParkSetu Nagpur: Complete Postgres schema (SQLite + live JSON store)

CREATE TABLE IF NOT EXISTS public.lanes (
  id text PRIMARY KEY,
  name text NOT NULL,
  local_name text NOT NULL,
  area text NOT NULL CHECK (area IN ('Sitabuldi', 'Dharampeth', 'Sadar')),
  landmark text NOT NULL,
  coordinates jsonb NOT NULL,
  center jsonb NOT NULL,
  capacity_2w integer NOT NULL CHECK (capacity_2w >= 0),
  capacity_4w integer NOT NULL CHECK (capacity_4w >= 0),
  walk_minutes integer NOT NULL CHECK (walk_minutes >= 0),
  rule text NOT NULL CHECK (rule IN ('odd_only', 'even_only', 'all_days')),
  even_rule_text text NOT NULL,
  odd_rule_text text NOT NULL,
  even_rule_mr text NOT NULL,
  odd_rule_mr text NOT NULL,
  captain_status text NOT NULL CHECK (captain_status IN ('EMPTY', 'HALF', 'FULL')),
  last_reported_at bigint NOT NULL,
  last_captain_note text,
  sort_order integer NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS public.check_ins (
  id text PRIMARY KEY,
  lane_id text NOT NULL REFERENCES public.lanes(id) ON DELETE CASCADE,
  lane_name text NOT NULL,
  vehicle_type text NOT NULL CHECK (vehicle_type IN ('2W', '4W')),
  driver_label text NOT NULL,
  created_at bigint NOT NULL,
  expires_at bigint NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_check_ins_lane_id ON public.check_ins (lane_id);
CREATE INDEX IF NOT EXISTS idx_check_ins_expires_at ON public.check_ins (expires_at);

CREATE TABLE IF NOT EXISTS public.system_events (
  id text PRIMARY KEY,
  category text NOT NULL CHECK (category IN ('REPORT', 'CHECKIN', 'CHECKOUT', 'AUTO_EXPIRE', 'PARITY', 'WHATSAPP', 'RESET')),
  title text NOT NULL,
  detail text NOT NULL,
  lane_id text,
  timestamp bigint NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_system_events_timestamp ON public.system_events (timestamp DESC);

CREATE TABLE IF NOT EXISTS public.app_settings (
  id integer PRIMARY KEY CHECK (id = 1),
  parity_override text NOT NULL DEFAULT 'AUTO' CHECK (parity_override IN ('AUTO', 'ODD', 'EVEN')),
  weekly_update_count integer NOT NULL DEFAULT 0 CHECK (weekly_update_count >= 0),
  weekly_target integer NOT NULL DEFAULT 20 CHECK (weekly_target > 0),
  reward_amount integer NOT NULL DEFAULT 250 CHECK (reward_amount > 0),
  updated_at bigint NOT NULL
);

CREATE TABLE IF NOT EXISTS public.reward_claims (
  id text PRIMARY KEY,
  phone text NOT NULL,
  operator text NOT NULL,
  amount integer NOT NULL CHECK (amount > 0),
  claimed_at bigint NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_reward_claims_claimed_at ON public.reward_claims (claimed_at DESC);

CREATE TABLE IF NOT EXISTS public.captains (
  id text PRIMARY KEY,
  full_name text NOT NULL,
  mobile text UNIQUE NOT NULL,
  assigned_lane_id text NOT NULL,
  assigned_lane_name text NOT NULL,
  area text NOT NULL CHECK (area IN ('Sitabuldi', 'Dharampeth', 'Sadar')),
  badge_id text NOT NULL,
  id_proof_last4 text NOT NULL,
  shift text NOT NULL,
  address text NOT NULL,
  emergency_contact text NOT NULL,
  upi_operator text NOT NULL CHECK (upi_operator IN ('Jio', 'Airtel', 'Vi', 'BSNL')),
  is_active boolean NOT NULL DEFAULT true,
  availability_status text NOT NULL DEFAULT 'ON_DUTY' CHECK (availability_status IN ('ON_DUTY', 'ON_BREAK', 'OFF_DUTY')),
  created_at bigint NOT NULL,
  last_login_at bigint
);

CREATE TABLE IF NOT EXISTS public.otp_challenges (
  id text PRIMARY KEY,
  mobile text NOT NULL,
  otp_hash text NOT NULL,
  salt text NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  expires_at bigint NOT NULL,
  consumed boolean NOT NULL DEFAULT false,
  created_at bigint NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_otp_mobile ON public.otp_challenges (mobile, created_at DESC);

CREATE TABLE IF NOT EXISTS public.captain_sessions (
  token_hash text PRIMARY KEY,
  captain_id text NOT NULL REFERENCES public.captains(id) ON DELETE CASCADE,
  created_at bigint NOT NULL,
  expires_at bigint NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_captain_sessions_captain_id ON public.captain_sessions (captain_id);

CREATE TABLE IF NOT EXISTS public.admin_credentials (
  id integer PRIMARY KEY CHECK (id = 1),
  password_hash text NOT NULL,
  salt text NOT NULL,
  updated_at bigint NOT NULL
);

CREATE TABLE IF NOT EXISTS public.admin_sessions (
  token_hash text PRIMARY KEY,
  created_at bigint NOT NULL,
  expires_at bigint NOT NULL
);

CREATE TABLE IF NOT EXISTS public.parking_records (
  id text PRIMARY KEY,
  record_type text NOT NULL CHECK (record_type IN ('REPORT', 'CHECKIN', 'CHECKOUT', 'AUTO_EXPIRE')),
  lane_id text NOT NULL,
  lane_name text NOT NULL,
  area text NOT NULL CHECK (area IN ('Sitabuldi', 'Dharampeth', 'Sadar')),
  status text CHECK (status IS NULL OR status IN ('EMPTY', 'HALF', 'FULL')),
  vehicle_type text CHECK (vehicle_type IS NULL OR vehicle_type IN ('2W', '4W')),
  captain_id text,
  captain_name text,
  note text,
  created_at bigint NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_parking_records_created_at ON public.parking_records (created_at DESC);

CREATE TABLE IF NOT EXISTS public.bookings (
  id text PRIMARY KEY,
  lane_id text NOT NULL,
  lane_name text NOT NULL,
  area text NOT NULL CHECK (area IN ('Sitabuldi', 'Dharampeth', 'Sadar')),
  vehicle_type text NOT NULL CHECK (vehicle_type IN ('2W', '4W')),
  vehicle_reg text NOT NULL,
  driver_name text NOT NULL,
  driver_mobile text NOT NULL,
  start_time bigint NOT NULL,
  end_time bigint NOT NULL,
  duration_minutes integer NOT NULL CHECK (duration_minutes > 0),
  amount_inr integer NOT NULL CHECK (amount_inr >= 0),
  payment_status text NOT NULL CHECK (payment_status IN ('PAID', 'PENDING')),
  qr_token_hash text UNIQUE NOT NULL,
  qr_token_preview text NOT NULL,
  status text NOT NULL CHECK (status IN ('CONFIRMED', 'AWAITING_VERIFICATION', 'APPROVED', 'ACTIVE', 'COMPLETED', 'CANCELLED', 'EXPIRED', 'REJECTED')),
  verified_by_captain_id text,
  verified_by_captain_name text,
  verified_at bigint,
  rejection_reason text,
  penalty_inr integer NOT NULL DEFAULT 0,
  penalty_reason text,
  penalty_status text NOT NULL DEFAULT 'NONE' CHECK (penalty_status IN ('NONE', 'UNPAID', 'PAID', 'WAIVED')),
  overdue_minutes integer NOT NULL DEFAULT 0,
  penalty_applied_at bigint,
  penalty_paid_at bigint,
  created_at bigint NOT NULL,
  updated_at bigint NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_bookings_lane_time ON public.bookings (lane_id, start_time, end_time);
CREATE INDEX IF NOT EXISTS idx_bookings_status ON public.bookings (status);
CREATE INDEX IF NOT EXISTS idx_bookings_vehicle_reg ON public.bookings (vehicle_reg);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id text PRIMARY KEY,
  actor_role text NOT NULL CHECK (actor_role IN ('DRIVER', 'CAPTAIN', 'ADMIN', 'SYSTEM')),
  actor_id text,
  actor_name text,
  action text NOT NULL,
  target_type text NOT NULL CHECK (target_type IN ('BOOKING', 'CAPTAIN', 'LANE', 'SYSTEM')),
  target_id text,
  details text NOT NULL,
  created_at bigint NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_created_at ON public.audit_logs (created_at DESC);

ALTER TABLE public.lanes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.check_ins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reward_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.captains ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.otp_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.captain_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.parking_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
  public.lanes,
  public.check_ins,
  public.system_events,
  public.app_settings,
  public.reward_claims,
  public.captains,
  public.otp_challenges,
  public.captain_sessions,
  public.admin_credentials,
  public.admin_sessions,
  public.parking_records,
  public.bookings,
  public.audit_logs
FROM anon, authenticated;
