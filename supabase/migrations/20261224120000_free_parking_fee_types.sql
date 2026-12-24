-- Add fee_type, fee_note, and fee_verified to public.lanes
ALTER TABLE public.lanes
  ADD COLUMN IF NOT EXISTS fee_type text NOT NULL DEFAULT 'free' CHECK (fee_type IN ('free', 'paid', 'reservable')),
  ADD COLUMN IF NOT EXISTS fee_note text,
  ADD COLUMN IF NOT EXISTS fee_verified boolean NOT NULL DEFAULT false;

-- Mark existing lanes that support bookings/tariffs as reservable
UPDATE public.lanes
SET fee_type = 'reservable',
    fee_verified = true
WHERE id IN (
  'variety-square-2',
  'central-bazaar-service',
  'modi-no3-spur',
  'dharampeth-whc-1',
  'zenda-chowk-alley',
  'gokulpeth-pocket',
  'residency-rd-north',
  'mount-rd-backlane'
) OR id IN (SELECT DISTINCT lane_id FROM public.bookings);
