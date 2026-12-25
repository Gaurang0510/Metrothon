export type AreaId = 'Sitabuldi' | 'Dharampeth' | 'Sadar';

export type VehicleType = '2W' | '4W';

export type ParkingRule = 'odd_only' | 'even_only' | 'all_days';

export type ParityDay = 'ODD' | 'EVEN';

export type ParityOverride = 'AUTO' | 'ODD' | 'EVEN';

export type CaptainReportStatus = 'EMPTY' | 'HALF' | 'FULL';

export type FeeType = 'free' | 'paid' | 'reservable';

export type OccupancyDataSource = 'CAPTAIN_REPORT' | 'TIME_PRIOR';

export type ComputedLaneStatus = 'GREEN' | 'YELLOW' | 'RED' | 'DISABLED';

export type LanguageMode = 'BILINGUAL' | 'EN' | 'MR' | 'HI';

export type EventCategory = 'REPORT' | 'CHECKIN' | 'CHECKOUT' | 'AUTO_EXPIRE' | 'PARITY' | 'WHATSAPP' | 'RESET';

export interface SeedLane {
  id: string;
  name: string;
  localName: string;
  area: AreaId;
  landmark: string;
  coordinates: [number, number][]; // [lat, lng] polyline vertices
  center: [number, number];
  capacity2W: number;
  capacity4W: number;
  walkMinutes: number;
  rule: ParkingRule;
  evenRuleText: string;
  oddRuleText: string;
  evenRuleMr: string;
  oddRuleMr: string;
  captainStatus: CaptainReportStatus;
  lastReportedAt: number;
  lastCaptainNote?: string;
  feeType: FeeType;
  feeNote?: string;
  feeVerified: boolean;
  photoUrls?: string[];
  photoCaptions?: Record<string, string>;
  streetViewUrl?: string;
}

export interface CreateLaneInput {
  name: string;
  localName?: string;
  area: AreaId;
  landmark: string;
  center: [number, number];
  coordinates?: [number, number][];
  capacity2W: number;
  capacity4W: number;
  walkMinutes: number;
  rule: ParkingRule;
  feeType: FeeType;
  feeNote?: string;
  feeVerified: boolean;
  captainStatus?: CaptainReportStatus;
  useTimePrior?: boolean;
  streetViewUrl?: string;
}

export interface ActiveCheckIn {
  id: string;
  laneId: string;
  laneName: string;
  vehicleType: VehicleType;
  driverLabel: string;
  createdAt: number;
  expiresAt: number;
}

export interface SystemEvent {
  id: string;
  category: EventCategory;
  title: string;
  detail: string;
  laneId?: string;
  timestamp: number;
}

export interface RewardClaim {
  id: string;
  phone: string;
  operator: string;
  amount: number;
  claimedAt: number;
}

export type PublicRewardClaim = Pick<RewardClaim, 'id' | 'operator' | 'amount' | 'claimedAt'>;
export type PublicCheckIn = Omit<ActiveCheckIn, 'driverLabel'>;

export interface PersistedStore {
  lanes: SeedLane[];
  checkIns: ActiveCheckIn[];
  events: SystemEvent[];
  parityOverride: ParityOverride;
  weeklyUpdateCount: number;
  weeklyTarget: number;
  rewardAmount: number;
  claims: RewardClaim[];
}

export type IntentSource = 'WEB' | 'WHATSAPP' | 'VOICE';

export interface LaneDemand {
  enRoute2W: number;
  enRoute4W: number;
}

export interface ComputedLane extends SeedLane, LaneDemand {
  effectiveFree2W: number;
  effectiveFree4W: number;
  demandLevel: 'LOW' | 'MODERATE' | 'HIGH_CONTENTION';
  isLegalToday: boolean;
  occupancyScore: number; // 0..1
  confidence: number; // 0..100
  status: ComputedLaneStatus;
  active2W: number;
  active4W: number;
  free2W: number;
  free4W: number;
  totalCapacity: number;
  totalActive: number;
  totalFree: number;
  minutesSinceUpdate: number;
  dataSource: OccupancyDataSource;
  googleMapsUrl: string;
}

export interface DashboardKPIs {
  totalCapacity: number;
  totalActiveCheckIns: number;
  utilizationPercent: number;
  avgConfidence: number;
  legalOpenLanes: number;
  totalLanes: number;
  disabledLanes: number;
  fullLanes: number;
}

export interface ServerStateSnapshot {
  serverTime: number;
  captainOtpMode: 'sms_gateway' | 'preview' | null;
  calendarParity: ParityDay;
  parityOverride: ParityOverride;
  effectiveParity: ParityDay;
  lanes: ComputedLane[];
  checkIns: PublicCheckIn[];
  events: SystemEvent[];
  kpis: DashboardKPIs;
  weeklyUpdateCount: number;
  weeklyTarget: number;
  rewardAmount: number;
  claims: PublicRewardClaim[];
}

export interface WhatsAppRequest {
  message: string;
  lat?: number;
  lng?: number;
  vehicleType?: VehicleType;
}

export interface WhatsAppResponse {
  ok: boolean;
  reply: string;
  effectiveParity: ParityDay;
  vehicleType: VehicleType;
  lane: {
    id: string;
    name: string;
    area: AreaId;
    freeSpots: number;
    walkMinutes: number;
    distanceMeters: number;
    status: ComputedLaneStatus;
    confidence: number;
    googleMapsUrl: string;
  } | null;
}

export const AREA_CENTERS: Record<AreaId, { center: [number, number]; zoom: number; label: string }> = {
  Sitabuldi: { center: [21.1458, 79.0882], zoom: 16, label: 'Sitabuldi' },
  Dharampeth: { center: [21.1422, 79.0600], zoom: 16, label: 'Dharampeth' },
  Sadar: { center: [21.1605, 79.0806], zoom: 16, label: 'Sadar' },
};

export const CHECKIN_DURATION_MS = 60 * 60 * 1000; // 60 minutes passive auto-checkout
export const PARKING_RETENTION_DAYS = 7;
export const PARKING_RETENTION_MS = PARKING_RETENTION_DAYS * 24 * 60 * 60 * 1000; // 1 week

export type CaptainShift = 'Morning (7am-2pm)' | 'Evening (2pm-9pm)' | 'Full Day (8am-8pm)';
export type TelecomOperator = 'Jio' | 'Airtel' | 'Vi' | 'BSNL';
export type CaptainAvailability = 'ON_DUTY' | 'ON_BREAK' | 'OFF_DUTY';

export interface CaptainProfile {
  id: string;
  fullName: string;
  mobile: string;
  maskedMobile: string;
  assignedLaneId: string;
  assignedLaneName: string;
  area: AreaId;
  badgeId: string;
  idProofLast4: string;
  shift: CaptainShift;
  address: string;
  emergencyContact: string;
  upiOperator: TelecomOperator;
  isActive: boolean;
  approvalPending: boolean;
  availabilityStatus: CaptainAvailability;
  approvalsCount?: number;
  rejectionsCount?: number;
  createdAt: number;
  lastLoginAt: number | null;
}

export interface CaptainRegistrationInput {
  fullName: string;
  mobile: string;
  assignedLaneId: string;
  shift: CaptainShift;
  idProofLast4: string;
  address: string;
  emergencyContact: string;
  upiOperator: TelecomOperator;
}

export interface ParkingRecord {
  id: string;
  recordType: 'REPORT' | 'CHECKIN' | 'CHECKOUT' | 'AUTO_EXPIRE';
  laneId: string;
  laneName: string;
  area: AreaId;
  status: CaptainReportStatus | null;
  vehicleType: VehicleType | null;
  captainId: string | null;
  captainName: string | null;
  note: string | null;
  createdAt: number;
}

export type BookingStatus =
  | 'CONFIRMED'
  | 'AWAITING_VERIFICATION'
  | 'APPROVED'
  | 'ACTIVE'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'EXPIRED'
  | 'REJECTED';

export type PaymentStatus = 'PAID' | 'PENDING';
export type PenaltyStatus = 'NONE' | 'UNPAID' | 'PAID' | 'WAIVED';

export interface BookingSummary {
  id: string;
  laneId: string;
  laneName: string;
  area: AreaId;
  vehicleType: VehicleType;
  vehicleReg: string;
  driverName: string;
  driverMobileMasked: string;
  startTime: number;
  endTime: number;
  durationMinutes: number;
  amountInr: number;
  paymentStatus: PaymentStatus;
  qrTokenPreview: string;
  status: BookingStatus;
  verifiedByCaptainId: string | null;
  verifiedByCaptainName: string | null;
  verifiedAt: number | null;
  rejectionReason: string | null;
  penaltyInr: number;
  penaltyReason: string | null;
  penaltyStatus: PenaltyStatus;
  overdueMinutes: number;
  penaltyAppliedAt: number | null;
  penaltyPaidAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface DriverLocalBooking extends BookingSummary {
  qrToken: string; // Stored client-side only for the booking owner's QR display/download
}

export type AuditActorRole = 'DRIVER' | 'CAPTAIN' | 'ADMIN' | 'SYSTEM';

export interface AuditLogEntry {
  id: string;
  actorRole: AuditActorRole;
  actorId: string | null;
  actorName: string | null;
  action: string;
  targetType: 'BOOKING' | 'CAPTAIN' | 'LANE' | 'SYSTEM';
  targetId: string | null;
  details: string;
  createdAt: number;
}

export interface AdminAuthStatus {
  configured: boolean;
  envManaged: boolean;
  authenticated: boolean;
}

