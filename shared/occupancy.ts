import type {
  ActiveCheckIn,
  CaptainReportStatus,
  ComputedLane,
  ComputedLaneStatus,
  DashboardKPIs,
  ParityDay,
  ParityOverride,
  ParkingRule,
  SeedLane,
  VehicleType,
} from './types.ts';

// Confidence-weighted occupancy model constants
const W_CAPTAIN = 0.58;
const W_CHECKINS = 0.27;
const W_PRIOR = 0.15;
const DECAY_LAMBDA = 0.012; // Exponential decay rate per minute (~58m half-life)

export function getCalendarParity(date: Date = new Date()): ParityDay {
  return date.getDate() % 2 === 0 ? 'EVEN' : 'ODD';
}

export function getEffectiveParity(override: ParityOverride, date: Date = new Date()): ParityDay {
  if (override === 'ODD' || override === 'EVEN') return override;
  return getCalendarParity(date);
}

export function isRuleLegalOnParity(rule: ParkingRule, parity: ParityDay): boolean {
  if (rule === 'all_days') return true;
  if (rule === 'even_only') return parity === 'EVEN';
  return parity === 'ODD';
}

export function captainStatusToOccupancy(status: CaptainReportStatus): number {
  if (status === 'EMPTY') return 0.14;
  if (status === 'HALF') return 0.56;
  return 0.94;
}

/**
 * Time-of-day prior reflecting typical Nagpur market demand (Sitabuldi / Dharampeth / Sadar).
 */
export function getTimeOfDayPrior(nowMs: number): number {
  const hour = new Date(nowMs).getHours();
  if (hour >= 11 && hour < 14) return 0.68; // Midday market rush
  if (hour >= 17 && hour < 21) return 0.78; // Evening shopping peak
  if (hour >= 9 && hour < 11) return 0.44;
  if (hour >= 14 && hour < 17) return 0.52;
  return 0.22; // Late night / early morning
}

export function buildGoogleMapsUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${lat.toFixed(6)},${lng.toFixed(6)}`;
}

export function haversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

/**
 * Computes live occupancy, confidence score, and free counts using:
 * Score = (w1 * CaptainReport + w2 * (ActiveCheckIns / Capacity) + w3 * TimeOfDayPrior)
 *         weighted by exponential time decay exp(-lambda * minutesSinceLastUpdate).
 */
export function computeLaneState(
  lane: SeedLane,
  activeCheckInsForLane: ActiveCheckIn[],
  effectiveParity: ParityDay,
  nowMs: number = Date.now(),
  activeBookingsForLane: { vehicleType: VehicleType }[] = []
): ComputedLane {
  const isLegalToday = isRuleLegalOnParity(lane.rule, effectiveParity);
  const minutesSinceUpdate = Math.max(0, Math.round((nowMs - lane.lastReportedAt) / 60000));
  const decayFactor = Math.exp(-DECAY_LAMBDA * minutesSinceUpdate);

  const checkIn2W = activeCheckInsForLane.filter((c) => c.vehicleType === '2W').length;
  const checkIn4W = activeCheckInsForLane.filter((c) => c.vehicleType === '4W').length;
  const booked2W = activeBookingsForLane.filter((b) => b.vehicleType === '2W').length;
  const booked4W = activeBookingsForLane.filter((b) => b.vehicleType === '4W').length;
  const active2W = checkIn2W + booked2W;
  const active4W = checkIn4W + booked4W;
  const totalCapacity = lane.capacity2W + lane.capacity4W;
  const totalActive = active2W + active4W;

  const captainSignal = captainStatusToOccupancy(lane.captainStatus);
  const checkInRatio = totalCapacity > 0 ? Math.min(1, totalActive / totalCapacity) : 0;
  const prior = getTimeOfDayPrior(nowMs);

  // Blend captain report + real active check-ins + decayed time-of-day prior
  const weightedBase =
    W_CAPTAIN * captainSignal * decayFactor +
    W_CHECKINS * checkInRatio +
    W_PRIOR * prior * (1 - decayFactor * 0.45);

  const decayedCheckInBump = totalCapacity > 0 ? Math.min(0.45, (totalActive / totalCapacity) * 1.6) : 0;
  const occupancyScore = Math.max(0, Math.min(1, weightedBase + decayedCheckInBump * 0.4));

  // Confidence decays smoothly as the captain report ages, boosted by live check-in activity
  const freshnessConfidence = Math.round(45 + 49 * Math.exp(-0.0085 * minutesSinceUpdate));
  const activityBoost = Math.min(6, totalActive * 2);
  const confidence = Math.max(35, Math.min(98, freshnessConfidence + activityBoost));

  // Estimate baseline parked vehicles from captain report, plus active driver check-ins
  const baselineRatio =
    lane.captainStatus === 'EMPTY' ? 0.25 : lane.captainStatus === 'HALF' ? 0.62 : 1.0;

  const baseOccupied2W = Math.round(lane.capacity2W * baselineRatio * decayFactor + lane.capacity2W * prior * (1 - decayFactor));
  const baseOccupied4W = Math.round(lane.capacity4W * baselineRatio * decayFactor + lane.capacity4W * prior * (1 - decayFactor));

  const rawFree2W = isLegalToday ? Math.max(0, lane.capacity2W - Math.max(active2W, Math.min(lane.capacity2W, baseOccupied2W + (lane.captainStatus === 'FULL' ? 0 : active2W)))) : 0;
  const rawFree4W = isLegalToday ? Math.max(0, lane.capacity4W - Math.max(active4W, Math.min(lane.capacity4W, baseOccupied4W + (lane.captainStatus === 'FULL' ? 0 : active4W)))) : 0;

  // Ensure FULL status reflects 0 free spots unless explicitly overridden by captain
  const free2W = lane.captainStatus === 'FULL' ? 0 : rawFree2W;
  const free4W = lane.captainStatus === 'FULL' ? 0 : rawFree4W;
  const totalFree = free2W + free4W;

  let status: ComputedLaneStatus;
  if (!isLegalToday) {
    status = 'DISABLED';
  } else if (lane.captainStatus === 'FULL' || totalFree === 0 || occupancyScore >= 0.78) {
    status = 'RED';
  } else if (lane.captainStatus === 'HALF' || occupancyScore >= 0.45) {
    status = 'YELLOW';
  } else {
    status = 'GREEN';
  }

  return {
    ...lane,
    isLegalToday,
    occupancyScore: Number(occupancyScore.toFixed(3)),
    confidence,
    status,
    active2W,
    active4W,
    free2W,
    free4W,
    totalCapacity,
    totalActive,
    totalFree,
    minutesSinceUpdate,
    dataSource: minutesSinceUpdate < 60 ? 'CAPTAIN_REPORT' : 'TIME_PRIOR',
    googleMapsUrl: buildGoogleMapsUrl(lane.center[0], lane.center[1]),
  };
}

export function computeDashboardKPIs(lanes: ComputedLane[], activeCheckIns: ActiveCheckIn[]): DashboardKPIs {
  const legalLanes = lanes.filter((l) => l.isLegalToday);
  const totalCapacity = legalLanes.reduce((sum, l) => sum + l.totalCapacity, 0);
  const totalFree = legalLanes.reduce((sum, l) => sum + l.totalFree, 0);
  const utilizationPercent =
    totalCapacity > 0 ? Math.round(((totalCapacity - totalFree) / totalCapacity) * 100) : 0;
  const avgConfidence =
    lanes.length > 0
      ? Math.round(lanes.reduce((sum, l) => sum + l.confidence, 0) / lanes.length)
      : 0;

  return {
    totalCapacity,
    totalActiveCheckIns: activeCheckIns.length,
    utilizationPercent,
    avgConfidence,
    legalOpenLanes: legalLanes.filter((l) => l.status === 'GREEN' || l.status === 'YELLOW').length,
    totalLanes: lanes.length,
    disabledLanes: lanes.filter((l) => l.status === 'DISABLED').length,
    fullLanes: lanes.filter((l) => l.status === 'RED').length,
  };
}

export function recommendBestLane(
  lanes: ComputedLane[],
  vehicleType: VehicleType,
  area?: string,
  originLat?: number,
  originLng?: number
): ComputedLane | null {
  const candidates = lanes.filter((lane) => {
    if (!lane.isLegalToday) return false;
    if (area && area !== 'ALL' && lane.area !== area) return false;
    const spots = vehicleType === '2W' ? lane.free2W : lane.free4W;
    return spots > 0 && lane.status !== 'RED';
  });

  if (candidates.length === 0) return null;

  return [...candidates].sort((a, b) => {
    const spotsA = vehicleType === '2W' ? a.free2W : a.free4W;
    const spotsB = vehicleType === '2W' ? b.free2W : b.free4W;
    const distPenaltyA =
      originLat !== undefined && originLng !== undefined
        ? haversineDistanceMeters(originLat, originLng, a.center[0], a.center[1]) / 250
        : a.walkMinutes * 0.6;
    const distPenaltyB =
      originLat !== undefined && originLng !== undefined
        ? haversineDistanceMeters(originLat, originLng, b.center[0], b.center[1]) / 250
        : b.walkMinutes * 0.6;

    const scoreA = spotsA * 0.9 + a.confidence * 0.08 + (a.status === 'GREEN' ? 3 : 0) - distPenaltyA;
    const scoreB = spotsB * 0.9 + b.confidence * 0.08 + (b.status === 'GREEN' ? 3 : 0) - distPenaltyB;
    return scoreB - scoreA;
  })[0];
}
