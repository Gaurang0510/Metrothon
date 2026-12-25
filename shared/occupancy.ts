import type {
  ActiveCheckIn,
  CaptainReportStatus,
  ComputedLane,
  ComputedLaneStatus,
  DashboardKPIs,
  LaneDemand,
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

export function isRuleLegalOnParity(_rule: ParkingRule, _parity: ParityDay): boolean {
  return true;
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
  activeBookingsForLane: { vehicleType: VehicleType }[] = [],
  { enRoute2W, enRoute4W }: LaneDemand = { enRoute2W: 0, enRoute4W: 0 }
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
    enRoute2W,
    enRoute4W,
    effectiveFree2W: Math.max(0, free2W - Math.round(enRoute2W * 0.65)),
    effectiveFree4W: Math.max(0, free4W - Math.round(enRoute4W * 0.65)),
    demandLevel: (enRoute2W > 0 && enRoute2W >= free2W) || (enRoute4W > 0 && enRoute4W >= free4W)
      ? 'HIGH_CONTENTION' : enRoute2W + enRoute4W > 0 ? 'MODERATE' : 'LOW',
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

export function vehicleDemand(lane: ComputedLane, vehicle: VehicleType) {
  const physical = vehicle === '2W' ? lane.free2W : lane.free4W;
  // Cached snapshots from older app versions only include physical counts.
  const effective = (vehicle === '2W' ? lane.effectiveFree2W : lane.effectiveFree4W) ?? physical;
  const incoming = (vehicle === '2W' ? lane.enRoute2W : lane.enRoute4W) ?? 0;
  return { physical, effective, incoming, saturated: incoming >= physical };
}

// Stable non-cryptographic draw for a device, so polling doesn't shuffle its route.
function routeDraw(key: string): number {
  let hash = 2166136261;
  for (const char of key) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  return ((hash ^ (hash >>> 13)) >>> 0) / 4294967296;
}

export function recommendBestLane(
  lanes: ComputedLane[],
  vehicleType: VehicleType,
  area?: string,
  originLat?: number,
  originLng?: number,
  dispersionKey?: string
): ComputedLane | null {
  const ranked = lanes.flatMap(lane => {
    if (!lane.isLegalToday || lane.status === 'RED' || (area && area !== 'ALL' && lane.area !== area)) return [];
    const { effective, saturated } = vehicleDemand(lane, vehicleType);
    if (effective <= 0) return [];
    const distance = originLat !== undefined && originLng !== undefined
      ? haversineDistanceMeters(originLat, originLng, ...lane.center)
      : lane.walkMinutes * 150;
    const score = effective * 0.9 + lane.confidence * 0.08 + (lane.status === 'GREEN' ? 3 : 0)
      - distance / 250 - (saturated ? 100 : 0);
    return [{ lane, score, distance, saturated }];
  });
  if (!ranked.length) return null;
  // Only use contested lanes as a last resort. Keep the shortlist within
  // 1 km of the nearest viable choice, even if a distant lane is large.
  const open = ranked.filter(item => !item.saturated);
  const pool = open.length ? open : ranked;
  const nearest = Math.min(...pool.map(item => item.distance));
  const choices = pool.filter(item => item.distance <= nearest + 1000)
    .sort((a, b) => b.score - a.score || a.lane.id.localeCompare(b.lane.id)).slice(0, 3);
  if (choices.length === 1) return choices[0].lane;
  const weights = choices.map(item => 1 / (1 + (choices[0].score - item.score) / 4));
  const draw = dispersionKey ? routeDraw(dispersionKey) : Math.random();
  let cursor = draw * weights.reduce((sum, weight) => sum + weight, 0);
  for (const [index, weight] of weights.entries()) {
    cursor -= weight;
    if (cursor < 0) return choices[index].lane;
  }
  return choices[0].lane;
}

export function nearbyAlternatives(lanes: ComputedLane[], target: SeedLane, vehicle: VehicleType) {
  const distance = (lane: ComputedLane) => haversineDistanceMeters(...target.center, ...lane.center);
  return lanes.filter(lane => lane.id !== target.id && lane.isLegalToday && lane.status !== 'RED'
    && !vehicleDemand(lane, vehicle).saturated)
    .sort((a, b) => distance(a) - distance(b)).slice(0, 2);
}
