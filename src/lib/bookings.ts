import type { VehicleType } from '../types.ts';

export const MIN_BOOKING_MINUTES = 30;
export const MAX_BOOKING_MINUTES = 720; // 12 hours

/** Grace period after booking endTime before expiry / overstay penalty applies */
export const GRACE_PERIOD_MINUTES = 5;

/** Flat penalty when a reserved QR pass expires unused / unverified */
export const EXPIRY_NO_SHOW_PENALTY: Record<VehicleType, number> = {
  '2W': 20,
  '4W': 50,
};

/** Base late fee + per-30-min block fee for overstaying past endTime + grace period */
export const OVERSTAY_BASE_PENALTY: Record<VehicleType, number> = {
  '2W': 10,
  '4W': 25,
};

export const OVERSTAY_PER_30MIN_RATE: Record<VehicleType, number> = {
  '2W': 15,
  '4W': 40,
};

/**
 * Transparent ParkSetu / GullyPass Nagpur parking tariff calculator.
 * 2W: ₹5 per 30-minute block (₹10/hr)
 * 4W: ₹15 per 30-minute block (₹30/hr)
 */
export function calculateBookingCharge(vehicleType: VehicleType, durationMinutes: number): number {
  const safeMinutes = Math.max(MIN_BOOKING_MINUTES, durationMinutes);
  const blocks = Math.ceil(safeMinutes / 30);
  const ratePerBlock = vehicleType === '2W' ? 5 : 15;
  return blocks * ratePerBlock;
}

/**
 * Flat penalty when a QR reservation window ends without check-in/verification.
 */
export function calculateExpiryPenalty(vehicleType: VehicleType): {
  penaltyInr: number;
  reason: string;
} {
  const penaltyInr = EXPIRY_NO_SHOW_PENALTY[vehicleType];
  return {
    penaltyInr,
    reason: `QR time expired without parking verification (₹${penaltyInr} ${vehicleType} fee)`,
  };
}

/**
 * Overstay penalty when an approved/active vehicle stays beyond endTime + grace period.
 */
export function calculateOverstayPenalty(
  vehicleType: VehicleType,
  endTimeMs: number,
  actualTimeMs: number = Date.now()
): { overdueMinutes: number; penaltyInr: number; reason: string | null } {
  const graceEnd = endTimeMs + GRACE_PERIOD_MINUTES * 60 * 1000;
  if (actualTimeMs <= graceEnd) {
    return { overdueMinutes: 0, penaltyInr: 0, reason: null };
  }
  const overdueMinutes = Math.max(1, Math.ceil((actualTimeMs - endTimeMs) / 60000));
  const billableMinutes = Math.max(1, Math.ceil((actualTimeMs - graceEnd) / 60000));
  const blocks = Math.ceil(billableMinutes / 30);
  const penaltyInr =
    OVERSTAY_BASE_PENALTY[vehicleType] + blocks * OVERSTAY_PER_30MIN_RATE[vehicleType];
  return {
    overdueMinutes,
    penaltyInr,
    reason: `QR window overstay (${overdueMinutes}m late · ₹${penaltyInr})`,
  };
}

export function formatDurationLabel(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  const hrs = Math.floor(safe / 60);
  const mins = safe % 60;
  if (hrs === 0) return `${mins}m`;
  if (mins === 0) return `${hrs}h`;
  return `${hrs}h ${mins}m`;
}

export function normalizeVehicleReg(value: string): string {
  return value
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 16);
}
