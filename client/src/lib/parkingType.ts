import type { FeeType } from '../../../shared/types';

export type ParkingType = 'free' | 'paid';

// Reservable lanes use the same hourly tariff as paid lanes.
export function parkingTypeFor(fee: FeeType): ParkingType {
  return fee === 'free' ? 'free' : 'paid';
}
