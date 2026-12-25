import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  ActiveCheckIn,
  AreaId,
  AuditActorRole,
  AuditLogEntry,
  BookingStatus,
  BookingSummary,
  CaptainAvailability,
  CaptainProfile,
  CaptainReportStatus,
  CaptainShift,
  FeeType,
  IntentSource,
  LaneDemand,
  ParityOverride,
  ParkingRecord,
  PaymentStatus,
  PenaltyStatus,
  PersistedStore,
  RewardClaim,
  SeedLane,
  SystemEvent,
  TelecomOperator,
  VehicleType,
} from '../../shared/types.ts';
import { PARKING_RETENTION_MS } from '../../shared/types.ts';
import {
  calculateExpiryPenalty,
  calculateOverstayPenalty,
  GRACE_PERIOD_MINUTES,
} from '../../shared/bookings.ts';
import { createInitialStore } from '../../shared/seedData.ts';
import { getSupabaseAdmin } from './supabase.ts';
import { adminPasscode, adminSessionHash, demoAdminPasscode, demoAdminSessionHash, requiresEnvPasscode } from './auth.ts';

const OTP_TTL_MS = 5 * 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const OTP_COOLDOWN_MS = 30 * 1000;
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const CHECK_IN_COLUMNS = 'id,lane_id,lane_name,vehicle_type,driver_label,created_at,expires_at';

const VALID_OVERRIDES = new Set<ParityOverride>(['AUTO', 'ODD', 'EVEN']);

interface RawLaneRow {
  id: string;
  name: string;
  local_name: string;
  area: AreaId;
  landmark: string;
  coordinates: [number, number][];
  center: [number, number];
  capacity_2w: number;
  capacity_4w: number;
  walk_minutes: number;
  rule: SeedLane['rule'];
  even_rule_text: string;
  odd_rule_text: string;
  even_rule_mr: string;
  odd_rule_mr: string;
  captain_status: CaptainReportStatus;
  last_reported_at: number | string;
  last_captain_note: string | null;
  fee_type?: FeeType | null;
  fee_note?: string | null;
  fee_verified?: boolean | null;
  photo_urls?: string[] | null;
  photo_captions?: Record<string, string> | null;
  street_view_url?: string | null;
  sort_order: number;
}

interface RawCheckInRow {
  id: string;
  lane_id: string;
  lane_name: string;
  vehicle_type: VehicleType;
  driver_label: string;
  created_at: number | string;
  expires_at: number | string;
}

interface RawEventRow {
  id: string;
  category: SystemEvent['category'];
  title: string;
  detail: string;
  lane_id: string | null;
  timestamp: number | string;
}

interface RawAppSettingsRow {
  id: number;
  parity_override: ParityOverride;
  weekly_update_count: number;
  weekly_target: number;
  reward_amount: number;
  updated_at: number | string;
}

interface RawRewardClaimRow {
  id: string;
  phone: string;
  operator: string;
  amount: number;
  claimed_at: number | string;
}

interface RawCaptainRow {
  id: string;
  full_name: string;
  mobile: string;
  assigned_lane_id: string;
  assigned_lane_name: string;
  area: AreaId;
  badge_id: string;
  id_proof_last4: string;
  shift: CaptainShift;
  address: string;
  emergency_contact: string;
  upi_operator: TelecomOperator;
  is_active: boolean | number;
  approval_pending: boolean;
  availability_status: CaptainAvailability;
  created_at: number | string;
  last_login_at: number | string | null;
}

interface RawOtpRow {
  id: string;
  mobile: string;
  otp_hash: string;
  salt: string;
  attempts: number;
  expires_at: number | string;
  consumed: boolean | number;
  created_at: number | string;
}

interface RawParkingRecordRow {
  id: string;
  record_type: 'REPORT' | 'CHECKIN' | 'CHECKOUT' | 'AUTO_EXPIRE';
  lane_id: string;
  lane_name: string;
  area: AreaId;
  status: CaptainReportStatus | null;
  vehicle_type: VehicleType | null;
  captain_id: string | null;
  captain_name: string | null;
  note: string | null;
  created_at: number | string;
}

interface RawBookingRow {
  id: string;
  lane_id: string;
  lane_name: string;
  area: AreaId;
  vehicle_type: VehicleType;
  vehicle_reg: string;
  driver_name: string;
  driver_mobile: string;
  start_time: number | string;
  end_time: number | string;
  duration_minutes: number;
  amount_inr: number;
  payment_status: PaymentStatus;
  qr_token_hash: string;
  qr_token_preview: string;
  status: BookingStatus;
  verified_by_captain_id: string | null;
  verified_by_captain_name: string | null;
  verified_at: number | string | null;
  rejection_reason: string | null;
  penalty_inr: number;
  penalty_reason: string | null;
  penalty_status: PenaltyStatus;
  overdue_minutes: number;
  penalty_applied_at: number | string | null;
  penalty_paid_at: number | string | null;
  created_at: number | string;
  updated_at: number | string;
}

interface RawAuditRow {
  id: string;
  actor_role: AuditActorRole;
  actor_id: string | null;
  actor_name: string | null;
  action: string;
  target_type: 'BOOKING' | 'CAPTAIN' | 'LANE' | 'SYSTEM';
  target_id: string | null;
  details: string;
  created_at: number | string;
}

function toNum(v: number | string | null | undefined): number {
  return Number(v ?? 0);
}

function toNumOrNull(v: number | string | null | undefined): number | null {
  return v === null || v === undefined ? null : Number(v);
}

function maskMobile(mobile: string): string {
  if (mobile.length < 4) return 'XXXX';
  return `XXXXXX${mobile.slice(-4)}`;
}

function canonicalVehicleReg(reg: string): string {
  return reg.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function hashSecret(secret: string, salt: string): string {
  return crypto.scryptSync(secret, salt, 32).toString('hex');
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function assertOk(error: { message: string } | null, context: string): void {
  if (error) {
    throw new Error(`[Supabase:${context}] ${error.message}`);
  }
}

function rowToLane(row: RawLaneRow): SeedLane {
  return {
    id: row.id,
    name: row.name,
    localName: row.local_name,
    area: row.area,
    landmark: row.landmark,
    coordinates: row.coordinates,
    center: row.center,
    capacity2W: Number(row.capacity_2w),
    capacity4W: Number(row.capacity_4w),
    walkMinutes: Number(row.walk_minutes),
    rule: row.rule,
    evenRuleText: row.even_rule_text,
    oddRuleText: row.odd_rule_text,
    evenRuleMr: row.even_rule_mr,
    oddRuleMr: row.odd_rule_mr,
    captainStatus: row.captain_status,
    lastReportedAt: toNum(row.last_reported_at),
    lastCaptainNote: row.last_captain_note ?? undefined,
    feeType: row.fee_type === 'paid' || row.fee_type === 'reservable' ? row.fee_type : 'free',
    feeNote: row.fee_note ?? undefined,
    feeVerified: Boolean(row.fee_verified),
    photoUrls: Array.isArray(row.photo_urls) ? row.photo_urls : [],
    photoCaptions: row.photo_captions && typeof row.photo_captions === 'object' ? row.photo_captions : {},
    streetViewUrl: row.street_view_url ?? undefined,
  };
}

function laneToRow(lane: SeedLane, sortOrder: number): RawLaneRow {
  return {
    id: lane.id,
    name: lane.name,
    local_name: lane.localName,
    area: lane.area,
    landmark: lane.landmark,
    coordinates: lane.coordinates,
    center: lane.center,
    capacity_2w: lane.capacity2W,
    capacity_4w: lane.capacity4W,
    walk_minutes: lane.walkMinutes,
    rule: lane.rule,
    even_rule_text: lane.evenRuleText,
    odd_rule_text: lane.oddRuleText,
    even_rule_mr: lane.evenRuleMr,
    odd_rule_mr: lane.oddRuleMr,
    captain_status: lane.captainStatus,
    last_reported_at: lane.lastReportedAt,
    last_captain_note: lane.lastCaptainNote ?? null,
    fee_type: lane.feeType ?? 'free',
    fee_note: lane.feeNote ?? null,
    fee_verified: Boolean(lane.feeVerified),
    photo_urls: lane.photoUrls ?? [],
    photo_captions: lane.photoCaptions ?? {},
    street_view_url: lane.streetViewUrl ?? null,
    sort_order: sortOrder,
  };
}

function rowToCheckIn(row: RawCheckInRow): ActiveCheckIn {
  return {
    id: row.id,
    laneId: row.lane_id,
    laneName: row.lane_name,
    vehicleType: row.vehicle_type,
    driverLabel: row.driver_label,
    createdAt: toNum(row.created_at),
    expiresAt: toNum(row.expires_at),
  };
}

function rowToEvent(row: RawEventRow): SystemEvent {
  return {
    id: row.id,
    category: row.category,
    title: row.title,
    detail: row.detail,
    laneId: row.lane_id ?? undefined,
    timestamp: toNum(row.timestamp),
  };
}

function rowToClaim(row: RawRewardClaimRow): RewardClaim {
  return {
    id: row.id,
    phone: row.phone,
    operator: row.operator,
    amount: Number(row.amount),
    claimedAt: toNum(row.claimed_at),
  };
}

function rowToCaptainProfile(
  row: RawCaptainRow,
  approvalsCount: number = 0,
  rejectionsCount: number = 0
): CaptainProfile {
  return {
    id: row.id,
    fullName: row.full_name,
    mobile: row.mobile,
    maskedMobile: maskMobile(row.mobile),
    assignedLaneId: row.assigned_lane_id,
    assignedLaneName: row.assigned_lane_name,
    area: row.area,
    badgeId: row.badge_id,
    idProofLast4: row.id_proof_last4,
    shift: row.shift,
    address: row.address,
    emergencyContact: row.emergency_contact,
    upiOperator: row.upi_operator,
    isActive: row.is_active === true || row.is_active === 1,
    approvalPending: row.approval_pending,
    availabilityStatus: row.availability_status ?? 'ON_DUTY',
    approvalsCount,
    rejectionsCount,
    createdAt: toNum(row.created_at),
    lastLoginAt: toNumOrNull(row.last_login_at),
  };
}

function rowToParkingRecord(row: RawParkingRecordRow): ParkingRecord {
  return {
    id: row.id,
    recordType: row.record_type,
    laneId: row.lane_id,
    laneName: row.lane_name,
    area: row.area,
    status: row.status,
    vehicleType: row.vehicle_type,
    captainId: row.captain_id,
    captainName: row.captain_name,
    note: row.note,
    createdAt: toNum(row.created_at),
  };
}

function rowToBookingSummary(row: RawBookingRow): BookingSummary {
  return {
    id: row.id,
    laneId: row.lane_id,
    laneName: row.lane_name,
    area: row.area,
    vehicleType: row.vehicle_type,
    vehicleReg: row.vehicle_reg,
    driverName: row.driver_name,
    driverMobileMasked: maskMobile(row.driver_mobile),
    startTime: toNum(row.start_time),
    endTime: toNum(row.end_time),
    durationMinutes: Number(row.duration_minutes),
    amountInr: Number(row.amount_inr),
    paymentStatus: row.payment_status,
    qrTokenPreview: row.qr_token_preview,
    status: row.status,
    verifiedByCaptainId: row.verified_by_captain_id,
    verifiedByCaptainName: row.verified_by_captain_name,
    verifiedAt: toNumOrNull(row.verified_at),
    rejectionReason: row.rejection_reason,
    penaltyInr: Number(row.penalty_inr ?? 0),
    penaltyReason: row.penalty_reason ?? null,
    penaltyStatus: (row.penalty_status ?? 'NONE') as PenaltyStatus,
    overdueMinutes: Number(row.overdue_minutes ?? 0),
    penaltyAppliedAt: toNumOrNull(row.penalty_applied_at),
    penaltyPaidAt: toNumOrNull(row.penalty_paid_at),
    createdAt: toNum(row.created_at),
    updatedAt: toNum(row.updated_at),
  };
}

function rowToAudit(row: RawAuditRow): AuditLogEntry {
  return {
    id: row.id,
    actorRole: row.actor_role,
    actorId: row.actor_id,
    actorName: row.actor_name,
    action: row.action,
    targetType: row.target_type,
    targetId: row.target_id,
    details: row.details,
    createdAt: toNum(row.created_at),
  };
}

export class ParkingConflict extends Error {}

function checkClaimError(error: { code: string; message: string } | null, context: string) {
  if (error?.code === 'PT409') throw new ParkingConflict(error.message);
  assertOk(error, context);
}

export class GullyPassDB {
  private client: SupabaseClient;

  constructor(client?: SupabaseClient) {
    this.client = client ?? getSupabaseAdmin();
  }

  public async init(): Promise<PersistedStore> {
    const store = await this.loadPersistedStore();
    await this.seedDefaultsIfNeeded(store.lanes);
    await this.purgeExpiredRecords();
    await this.expireStaleBookings();
    return store;
  }

  // -------------------------------------------------------
  // LIVE STORE (lanes, check_ins, system_events, app_settings, reward_claims)
  // -------------------------------------------------------

  public async loadPersistedStore(): Promise<PersistedStore> {
    const [lanesRes, checkInsRes, eventsRes, settingsRes, claimsRes] = await Promise.all([
      this.client.from('lanes').select('*').order('sort_order', { ascending: true }),
      this.client.from('check_ins').select(CHECK_IN_COLUMNS).order('created_at', { ascending: false }),
      this.client.from('system_events').select('*').eq('is_public', true).order('timestamp', { ascending: false }).limit(80),
      this.client.from('app_settings').select('*').eq('id', 1).maybeSingle(),
      this.client.from('reward_claims').select('*').order('claimed_at', { ascending: false }),
    ]);

    assertOk(lanesRes.error, 'loadLanes');
    assertOk(checkInsRes.error, 'loadCheckIns');
    assertOk(eventsRes.error, 'loadSystemEvents');
    assertOk(settingsRes.error, 'loadAppSettings');
    assertOk(claimsRes.error, 'loadRewardClaims');

    const laneRows = (lanesRes.data ?? []) as RawLaneRow[];
    if (laneRows.length === 0) {
      const initial = createInitialStore();
      await this.replacePersistedStore(initial);
      return initial;
    }

    const settings = settingsRes.data as RawAppSettingsRow | null;
    const fallback = createInitialStore();

    return {
      lanes: laneRows.map(rowToLane),
      checkIns: ((checkInsRes.data ?? []) as RawCheckInRow[]).map(rowToCheckIn),
      events: ((eventsRes.data ?? []) as RawEventRow[]).map(rowToEvent),
      parityOverride:
        settings && VALID_OVERRIDES.has(settings.parity_override) ? settings.parity_override : 'AUTO',
      weeklyUpdateCount: settings ? Number(settings.weekly_update_count) : fallback.weeklyUpdateCount,
      weeklyTarget: settings ? Number(settings.weekly_target) : fallback.weeklyTarget,
      rewardAmount: settings ? Number(settings.reward_amount) : fallback.rewardAmount,
      claims: ((claimsRes.data ?? []) as RawRewardClaimRow[]).map(rowToClaim),
    };
  }

  public async replacePersistedStore(store: PersistedStore): Promise<void> {
    const laneRows = store.lanes.map((l, idx) => laneToRow(l, idx + 1));
    const { error: laneErr } = await this.client.from('lanes').upsert(laneRows, { onConflict: 'id' });
    assertOk(laneErr, 'upsertLanes');

    const { error: delChkErr } = await this.client.from('check_ins').delete().neq('id', '');
    assertOk(delChkErr, 'clearCheckIns');
    if (store.checkIns.length > 0) {
      const { error: insChkErr } = await this.client.from('check_ins').insert(
        store.checkIns.map((c) => ({
          id: c.id,
          lane_id: c.laneId,
          lane_name: c.laneName,
          vehicle_type: c.vehicleType,
          driver_label: c.driverLabel,
          created_at: c.createdAt,
          expires_at: c.expiresAt,
        }))
      );
      assertOk(insChkErr, 'insertSeedCheckIns');
    }

    const { error: delEvtErr } = await this.client.from('system_events').delete().neq('id', '');
    assertOk(delEvtErr, 'clearEvents');
    if (store.events.length > 0) {
      const { error: insEvtErr } = await this.client.from('system_events').insert(
        store.events.slice(0, 80).map((e) => ({
          id: e.id,
          category: e.category,
          is_public: true,
          title: e.title,
          detail: e.detail,
          lane_id: e.laneId ?? null,
          timestamp: e.timestamp,
        }))
      );
      assertOk(insEvtErr, 'insertSeedEvents');
    }

    const { error: setErr } = await this.client.from('app_settings').upsert(
      {
        id: 1,
        parity_override: store.parityOverride,
        weekly_update_count: store.weeklyUpdateCount,
        weekly_target: store.weeklyTarget,
        reward_amount: store.rewardAmount,
        updated_at: Date.now(),
      },
      { onConflict: 'id' }
    );
    assertOk(setErr, 'upsertSettings');

    const { error: delClmErr } = await this.client.from('reward_claims').delete().neq('id', '');
    assertOk(delClmErr, 'clearClaims');
    if (store.claims.length > 0) {
      const { error: insClmErr } = await this.client.from('reward_claims').insert(
        store.claims.map((c) => ({
          id: c.id,
          phone: c.phone,
          operator: c.operator,
          amount: c.amount,
          claimed_at: c.claimedAt,
        }))
      );
      assertOk(insClmErr, 'insertClaims');
    }
  }

  public async updateLaneReport(
    laneId: string,
    captainStatus: CaptainReportStatus,
    lastReportedAt: number,
    lastCaptainNote: string | null
  ): Promise<void> {
    const { error } = await this.client
      .from('lanes')
      .update({
        captain_status: captainStatus,
        last_reported_at: lastReportedAt,
        last_captain_note: lastCaptainNote,
      })
      .eq('id', laneId);
    assertOk(error, 'updateLaneReport');
  }

  public async updateLaneFee(
    laneId: string,
    patch: { feeType: FeeType; feeNote: string | null; feeVerified: boolean }
  ): Promise<void> {
    const { error } = await this.client
      .from('lanes')
      .update({
        fee_type: patch.feeType,
        fee_note: patch.feeNote,
        fee_verified: patch.feeVerified,
      })
      .eq('id', laneId);
    assertOk(error, 'updateLaneFee');
  }

  public async insertLane(lane: SeedLane, sortOrder: number): Promise<void> {
    const row = laneToRow(lane, sortOrder);
    const { error } = await this.client.from('lanes').insert(row);
    // Gracefully support databases where migration 20261224130000_lane_photos.sql isn't applied yet
    if (
      error &&
      (error.code === 'PGRST204' ||
        /photo_captions|photo_urls|street_view_url/.test(error.message ?? ''))
    ) {
      const legacyRow: Partial<RawLaneRow> = { ...row };
      delete legacyRow.photo_urls;
      delete legacyRow.photo_captions;
      delete legacyRow.street_view_url;
      const { error: fallbackErr } = await this.client.from('lanes').insert(legacyRow);
      assertOk(fallbackErr, 'insertLane');
      return;
    }
    assertOk(error, 'insertLane');
  }

  public async uploadLanePhoto(
    laneId: string,
    fileBuffer: Buffer,
    contentType: 'image/jpeg' | 'image/png' | 'image/webp',
    ext: string
  ): Promise<string> {
    const objectPath = `${laneId}/${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${ext}`;
    const { error: uploadErr } = await this.client.storage
      .from('lane-photos')
      .upload(objectPath, fileBuffer, { contentType, upsert: false });
    if (uploadErr) {
      throw new Error(`[Supabase:uploadLanePhoto] ${uploadErr.message}`);
    }
    const { data } = this.client.storage.from('lane-photos').getPublicUrl(objectPath);
    return data.publicUrl;
  }

  public async removeStoragePhotoByUrl(publicUrl: string): Promise<void> {
    const marker = '/lane-photos/';
    const idx = publicUrl.indexOf(marker);
    if (idx === -1) return;
    const objectPath = decodeURIComponent(publicUrl.slice(idx + marker.length));
    if (!objectPath || objectPath.includes('..')) return;
    await this.client.storage.from('lane-photos').remove([objectPath]);
  }

  public async updateLanePhotos(
    laneId: string,
    photoUrls: string[],
    photoCaptions: Record<string, string>
  ): Promise<void> {
    const { error } = await this.client
      .from('lanes')
      .update({ photo_urls: photoUrls, photo_captions: photoCaptions })
      .eq('id', laneId);
    assertOk(error, 'updateLanePhotos');
  }

  public async registerIntent(laneId: string, vehicle: VehicleType, deviceHash: string, source: IntentSource) {
    const { data, error } = await this.client.rpc('register_lane_intent', {
      p_lane_id: laneId, p_vehicle_type: vehicle, p_device_hash: deviceHash, p_source: source,
    });
    assertOk(error, 'registerIntent');
    return Number(data);
  }

  public async cancelIntent(laneId: string, deviceHash: string) {
    const { error } = await this.client.from('lane_intents').update({ status: 'CANCELLED' })
      .eq('lane_id', laneId).eq('device_hash', deviceHash).eq('status', 'ACTIVE').gt('expires_at', Date.now());
    assertOk(error, 'cancelIntent');
  }

  public async expireIntents(nowMs = Date.now()) {
    const { count, error } = await this.client.from('lane_intents')
      .update({ status: 'EXPIRED' }, { count: 'exact' }).eq('status', 'ACTIVE').lte('expires_at', nowMs);
    assertOk(error, 'expireIntents');
    return count ?? 0;
  }

  public async laneDemand(): Promise<Map<string, LaneDemand>> {
    const { data, error } = await this.client.rpc('lane_demand');
    assertOk(error, 'laneDemand');
    const demand = new Map<string, LaneDemand>();
    for (const row of data ?? []) {
      demand.set(row.lane_id, { enRoute2W: Number(row.en_route_2w), enRoute4W: Number(row.en_route_4w) });
    }
    return demand;
  }

  public async insertCheckIn(checkIn: ActiveCheckIn, deviceHash?: string, limit?: number): Promise<string> {
    const checkoutToken = crypto.randomBytes(32).toString('hex');
    const { error } = await this.client.rpc('create_checkin_atomic', {
      p_device_hash: deviceHash ?? null,
      p_limit: limit ?? null,
      p_checkin: {
        id: checkIn.id,
        checkout_token_hash: hashToken(checkoutToken),
        lane_id: checkIn.laneId,
        lane_name: checkIn.laneName,
        vehicle_type: checkIn.vehicleType,
        driver_label: checkIn.driverLabel,
        created_at: checkIn.createdAt,
        expires_at: checkIn.expiresAt,
      },
    });
    checkClaimError(error, 'insertCheckIn');
    return checkoutToken;
  }

  public async checkout(id: string, token: string): Promise<ActiveCheckIn | null> {
    // Match ownership and expiry in the same statement that releases the spot.
    const { data, error } = await this.client
      .from('check_ins')
      .delete()
      .eq('id', id)
      .eq('checkout_token_hash', hashToken(token))
      .gt('expires_at', Date.now())
      .select(CHECK_IN_COLUMNS)
      .maybeSingle();
    assertOk(error, 'checkout');
    return data ? rowToCheckIn(data as RawCheckInRow) : null;
  }

  public async deleteCheckInsByIds(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    const { error } = await this.client.from('check_ins').delete().in('id', ids);
    assertOk(error, 'deleteCheckInsByIds');
  }

  public async insertSystemEvent(event: SystemEvent): Promise<void> {
    const { error } = await this.client.from('system_events').insert({
      id: event.id,
      category: event.category,
      is_public: true,
      title: event.title,
      detail: event.detail,
      lane_id: event.laneId ?? null,
      timestamp: event.timestamp,
    });
    assertOk(error, 'insertSystemEvent');
  }

  public async updateAppSettings(patch: {
    parityOverride?: ParityOverride;
    weeklyUpdateCount?: number;
    weeklyTarget?: number;
    rewardAmount?: number;
  }): Promise<void> {
    const update: Record<string, unknown> = { updated_at: Date.now() };
    if (patch.parityOverride !== undefined) update.parity_override = patch.parityOverride;
    if (patch.weeklyUpdateCount !== undefined) update.weekly_update_count = patch.weeklyUpdateCount;
    if (patch.weeklyTarget !== undefined) update.weekly_target = patch.weeklyTarget;
    if (patch.rewardAmount !== undefined) update.reward_amount = patch.rewardAmount;
    const { error } = await this.client.from('app_settings').update(update).eq('id', 1);
    assertOk(error, 'updateAppSettings');
  }

  public async insertRewardClaim(claim: RewardClaim): Promise<void> {
    const { error } = await this.client.from('reward_claims').insert({
      id: claim.id,
      phone: claim.phone,
      operator: claim.operator,
      amount: claim.amount,
      claimed_at: claim.claimedAt,
    });
    assertOk(error, 'insertRewardClaim');
  }

  private async seedDefaultsIfNeeded(seedLanes: SeedLane[]): Promise<void> {
    const now = Date.now();
    const { count: capCount, error: capErr } = await this.client
      .from('captains')
      .select('id', { count: 'exact', head: true });
    assertOk(capErr, 'countCaptains');

    if ((capCount ?? 0) === 0) {
      const lane1 = seedLanes.find((l) => l.id === 'variety-square-2') ?? seedLanes[0];
      const lane2 = seedLanes.find((l) => l.id === 'dharampeth-whc-1') ?? seedLanes[1] ?? seedLanes[0];
      const { error } = await this.client.from('captains').insert([
        {
          id: 'cap-seed-1',
          full_name: 'Rajesh Deshmukh',
          mobile: '9822100001',
          assigned_lane_id: lane1.id,
          assigned_lane_name: lane1.name,
          area: lane1.area,
          badge_id: 'GP-NGP-101',
          id_proof_last4: '4821',
          shift: 'Morning (7am-2pm)',
          address: 'Sitabuldi Main Rd, Nagpur',
          emergency_contact: '9822109901',
          upi_operator: 'Jio',
          is_active: true,
          availability_status: 'ON_DUTY',
          created_at: now - 3 * 24 * 60 * 60 * 1000,
        },
        {
          id: 'cap-seed-2',
          full_name: 'Suresh Kamble',
          mobile: '9822100002',
          assigned_lane_id: lane2.id,
          assigned_lane_name: lane2.name,
          area: lane2.area,
          badge_id: 'GP-NGP-102',
          id_proof_last4: '7390',
          shift: 'Evening (2pm-9pm)',
          address: 'Dharampeth West, Nagpur',
          emergency_contact: '9822109902',
          upi_operator: 'Airtel',
          is_active: true,
          availability_status: 'ON_DUTY',
          created_at: now - 2 * 24 * 60 * 60 * 1000,
        },
      ]);
      assertOk(error, 'seedCaptains');
    }

    const { count: recCount, error: recErr } = await this.client
      .from('parking_records')
      .select('id', { count: 'exact', head: true });
    assertOk(recErr, 'countParkingRecords');

    if ((recCount ?? 0) === 0) {
      const lane1 = seedLanes.find((l) => l.id === 'variety-square-2') ?? seedLanes[0];
      const lane2 = seedLanes.find((l) => l.id === 'central-bazaar-service') ?? seedLanes[0];
      const lane3 = seedLanes.find((l) => l.id === 'residency-rd-north') ?? seedLanes[0];

      await this.insertParkingRecord({
        recordType: 'REPORT',
        laneId: lane1.id,
        laneName: lane1.name,
        area: lane1.area,
        status: 'EMPTY',
        captainId: 'cap-seed-1',
        captainName: 'Rajesh Deshmukh',
        note: 'Morning shift opening check',
        createdAt: now - 4 * 60 * 1000,
      });
      await this.insertParkingRecord({
        recordType: 'REPORT',
        laneId: lane2.id,
        laneName: lane2.name,
        area: lane2.area,
        status: 'HALF',
        captainId: 'cap-seed-1',
        captainName: 'Rajesh Deshmukh',
        createdAt: now - 11 * 60 * 1000,
      });
      await this.insertParkingRecord({
        recordType: 'CHECKIN',
        laneId: lane3.id,
        laneName: lane3.name,
        area: lane3.area,
        vehicleType: '4W',
        note: 'Driver pass active (60m)',
        createdAt: now - 9 * 60 * 1000,
      });
      await this.insertParkingRecord({
        recordType: 'CHECKOUT',
        laneId: lane1.id,
        laneName: lane1.name,
        area: lane1.area,
        vehicleType: '2W',
        note: 'Released earlier today',
        createdAt: now - 26 * 60 * 60 * 1000,
      });
    }
  }

  // -------------------------------------------------------
  // AUDIT LOGS
  // -------------------------------------------------------

  public async addAuditLog(input: {
    actorRole: AuditActorRole;
    actorId?: string | null;
    actorName?: string | null;
    action: string;
    targetType: 'BOOKING' | 'CAPTAIN' | 'LANE' | 'SYSTEM';
    targetId?: string | null;
    details: string;
  }): Promise<AuditLogEntry> {
    const id = `aud-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const createdAt = Date.now();
    const { error } = await this.client.from('audit_logs').insert({
      id,
      actor_role: input.actorRole,
      actor_id: input.actorId ?? null,
      actor_name: input.actorName ?? null,
      action: input.action,
      target_type: input.targetType,
      target_id: input.targetId ?? null,
      details: input.details,
      created_at: createdAt,
    });
    assertOk(error, 'addAuditLog');
    return {
      id,
      actorRole: input.actorRole,
      actorId: input.actorId ?? null,
      actorName: input.actorName ?? null,
      action: input.action,
      targetType: input.targetType,
      targetId: input.targetId ?? null,
      details: input.details,
      createdAt,
    };
  }

  public async listAuditLogs(limit: number = 100): Promise<AuditLogEntry[]> {
    const safeLimit = Math.max(1, Math.min(250, Math.floor(limit)));
    const { data, error } = await this.client
      .from('audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(safeLimit);
    assertOk(error, 'listAuditLogs');
    return ((data ?? []) as RawAuditRow[]).map(rowToAudit);
  }

  // -------------------------------------------------------
  // AUTHENTICATION
  // -------------------------------------------------------

  public async consumeAuthAttempt(bucket: string, limit: number): Promise<number> {
    const { data, error } = await this.client.rpc('consume_auth_attempt', {
      p_bucket: hashToken(bucket),
      p_limit: limit,
    });
    assertOk(error, 'consumeAuthAttempt');
    if (typeof data !== 'number' || data < 0) throw new Error('Invalid rate limit response');
    return data;
  }

  public async hasClaimedAdminPassword(): Promise<boolean> {
    const { data, error } = await this.client
      .from('admin_credentials')
      .select('id')
      .eq('id', 1)
      .maybeSingle();
    assertOk(error, 'hasClaimedAdminPassword');
    return Boolean(data);
  }

  public async setupAdminPassword(
    passcode: string
  ): Promise<{ ok: true; token: string } | { ok: false; error: string }> {
    if (requiresEnvPasscode() || adminPasscode()) {
      return { ok: false, error: 'Admin passcode is managed via server environment.' };
    }
    if (await this.hasClaimedAdminPassword()) {
      return { ok: false, error: 'Admin passcode is already configured.' };
    }
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = hashSecret(passcode, salt);
    const { error } = await this.client.from('admin_credentials').insert({
      id: 1,
      password_hash: hash,
      salt,
      updated_at: Date.now(),
    });
    assertOk(error, 'setupAdminPassword');
    await this.addAuditLog({
      actorRole: 'ADMIN',
      actorName: 'Admin',
      action: 'ADMIN_SETUP',
      targetType: 'SYSTEM',
      details: 'First-run Admin passcode configured',
    });
    const token = await this.createAdminSession();
    return { ok: true, token };
  }

  public async verifyAdminPasscode(
    passcode: string
  ): Promise<{ ok: true; token: string } | { ok: false; error: string }> {
    const envPasscode = adminPasscode();
    if (requiresEnvPasscode() && !envPasscode) {
      return { ok: false, error: 'Admin sign-in is unavailable.' };
    }
    let matched = false;

    if (envPasscode) {
      const a = Buffer.from(passcode, 'utf-8');
      const b = Buffer.from(envPasscode, 'utf-8');
      matched = a.length === b.length && crypto.timingSafeEqual(a, b);
    } else {
      const { data, error } = await this.client
        .from('admin_credentials')
        .select('password_hash, salt')
        .eq('id', 1)
        .maybeSingle();
      assertOk(error, 'verifyAdminPasscode');
      if (!data) {
        return { ok: false, error: 'Admin passcode has not been set up yet.' };
      }
      const row = data as { password_hash: string; salt: string };
      const candidate = hashSecret(passcode, row.salt);
      const a = Buffer.from(candidate, 'hex');
      const b = Buffer.from(row.password_hash, 'hex');
      matched = a.length === b.length && crypto.timingSafeEqual(a, b);
    }

    if (!matched) {
      return { ok: false, error: 'Invalid admin passcode.' };
    }

    return { ok: true, token: await this.createAdminSession() };
  }

  private async createAdminSession(): Promise<string> {
    const token = crypto.randomBytes(32).toString('hex');
    const now = Date.now();
    const { error } = await this.client.from('admin_sessions').insert({
      token_hash: adminSessionHash(token),
      created_at: now,
      expires_at: now + SESSION_TTL_MS,
    });
    assertOk(error, 'createAdminSession');
    return token;
  }

  public async isAdminSessionValid(token: string): Promise<boolean> {
    if (!token || (requiresEnvPasscode() && !adminPasscode())) return false;
    const { data, error } = await this.client
      .from('admin_sessions')
      .select('token_hash')
      .eq('token_hash', adminSessionHash(token))
      .gt('expires_at', Date.now())
      .maybeSingle();
    assertOk(error, 'isAdminSessionValid');
    return Boolean(data);
  }

  public async createDemoAdminSession(): Promise<string> {
    const token = `demo-adm-${crypto.randomBytes(28).toString('hex')}`;
    const now = Date.now();
    const { error } = await this.client.from('admin_sessions').insert({
      token_hash: demoAdminSessionHash(token),
      created_at: now,
      expires_at: now + SESSION_TTL_MS,
    });
    assertOk(error, 'createDemoAdminSession');
    return token;
  }

  public async isDemoAdminSessionValid(token: string): Promise<boolean> {
    if (!token.startsWith('demo-adm-') || adminPasscode() || !demoAdminPasscode()) return false;
    const { data, error } = await this.client
      .from('admin_sessions')
      .select('token_hash')
      .eq('token_hash', demoAdminSessionHash(token))
      .gt('expires_at', Date.now())
      .maybeSingle();
    assertOk(error, 'isDemoAdminSessionValid');
    return Boolean(data);
  }

  public async revokeAdminSession(token: string): Promise<void> {
    if (!token) return;
    const hash = token.startsWith('demo-adm-') ? demoAdminSessionHash(token) : adminSessionHash(token);
    const { error } = await this.client
      .from('admin_sessions')
      .delete()
      .eq('token_hash', hash);
    assertOk(error, 'revokeAdminSession');
  }

  // -------------------------------------------------------
  // RETENTION & EXPIRY
  // -------------------------------------------------------

  public async purgeExpiredRecords(nowMs: number = Date.now()): Promise<number> {
    const cutoff = nowMs - PARKING_RETENTION_MS;
    const [recRes, otpRes, capSessRes, admSessRes, rateRes] = await Promise.all([
      this.client.from('parking_records').delete({ count: 'exact' }).lt('created_at', cutoff),
      this.client.from('otp_challenges').delete().lt('expires_at', nowMs - 60 * 60 * 1000),
      this.client.from('captain_sessions').delete().lt('expires_at', nowMs),
      this.client.from('admin_sessions').delete().lt('expires_at', nowMs),
      this.client.from('auth_rate_limits').delete().lt('expires_at', new Date(nowMs).toISOString()),
    ]);
    assertOk(recRes.error, 'purgeParkingRecords');
    assertOk(otpRes.error, 'purgeOtpChallenges');
    assertOk(capSessRes.error, 'purgeCaptainSessions');
    assertOk(admSessRes.error, 'purgeAdminSessions');
    assertOk(rateRes.error, 'purgeAuthRateLimits');
    return Number(recRes.count ?? 0);
  }

  public async expireStaleBookings(nowMs: number = Date.now()): Promise<number> {
    const graceMs = GRACE_PERIOD_MINUTES * 60 * 1000;

    const { data: staleData, error: staleErr } = await this.client
      .from('bookings')
      .select('*')
      .in('status', ['CONFIRMED', 'AWAITING_VERIFICATION'])
      .lt('end_time', nowMs - graceMs);
    assertOk(staleErr, 'selectStaleBookings');
    const stale = (staleData ?? []) as RawBookingRow[];

    for (const row of stale) {
      const { penaltyInr, reason } = calculateExpiryPenalty(row.vehicle_type);
      const overdueMinutes = Math.max(1, Math.ceil((nowMs - toNum(row.end_time)) / 60000));
      const patch =
        row.penalty_status === 'NONE'
          ? {
              status: 'EXPIRED' as const,
              penalty_inr: penaltyInr,
              penalty_reason: reason,
              penalty_status: 'UNPAID' as const,
              overdue_minutes: overdueMinutes,
              penalty_applied_at: row.penalty_applied_at ?? nowMs,
              updated_at: nowMs,
            }
          : {
              status: 'EXPIRED' as const,
              overdue_minutes: overdueMinutes,
              penalty_applied_at: row.penalty_applied_at ?? nowMs,
              updated_at: nowMs,
            };
      const { error } = await this.client.from('bookings').update(patch).eq('id', row.id);
      assertOk(error, 'expireBooking');
      await this.addAuditLog({
        actorRole: 'SYSTEM',
        action: 'BOOKING_EXPIRED_PENALTY',
        targetType: 'BOOKING',
        targetId: row.id,
        details: `${row.vehicle_reg} QR expired (${overdueMinutes}m past window) — ₹${penaltyInr} penalty applied`,
      });
    }

    const { data: overdueData, error: overdueErr } = await this.client
      .from('bookings')
      .select('*')
      .in('status', ['APPROVED', 'ACTIVE'])
      .lt('end_time', nowMs - graceMs);
    assertOk(overdueErr, 'selectOverdueActiveBookings');
    const overdueActive = (overdueData ?? []) as RawBookingRow[];

    for (const row of overdueActive) {
      const overstay = calculateOverstayPenalty(row.vehicle_type, toNum(row.end_time), nowMs);
      const { error } = await this.client
        .from('bookings')
        .update({
          status: 'COMPLETED',
          penalty_inr: overstay.penaltyInr,
          penalty_reason: overstay.reason,
          penalty_status: overstay.penaltyInr > 0 ? 'UNPAID' : 'NONE',
          overdue_minutes: overstay.overdueMinutes,
          penalty_applied_at: overstay.penaltyInr > 0 ? nowMs : null,
          updated_at: nowMs,
        })
        .eq('id', row.id);
      assertOk(error, 'completeOverdueBooking');
      await this.addAuditLog({
        actorRole: 'SYSTEM',
        action: overstay.penaltyInr > 0 ? 'PARKING_OVERSTAY_PENALTY' : 'PARKING_COMPLETED',
        targetType: 'BOOKING',
        targetId: row.id,
        details:
          overstay.penaltyInr > 0
            ? `${row.vehicle_reg} overstayed ${overstay.overdueMinutes}m past QR end — ₹${overstay.penaltyInr} penalty applied`
            : `${row.vehicle_reg} auto-completed at end of reserved window`,
      });
    }

    const dueSoon = nowMs + 15 * 60 * 1000;
    const { error: dueErr } = await this.client
      .from('bookings')
      .update({ status: 'AWAITING_VERIFICATION', updated_at: nowMs })
      .eq('status', 'CONFIRMED')
      .lte('start_time', dueSoon)
      .gte('end_time', nowMs);
    assertOk(dueErr, 'promoteDueBookings');

    return stale.length + overdueActive.length;
  }

  // -------------------------------------------------------
  // CAPTAINS & OTP AUTH
  // -------------------------------------------------------

  public async getCaptainByMobile(mobile: string): Promise<CaptainProfile | null> {
    const { data, error } = await this.client
      .from('captains')
      .select('*')
      .eq('mobile', mobile)
      .maybeSingle();
    assertOk(error, 'getCaptainByMobile');
    return data ? rowToCaptainProfile(data as RawCaptainRow) : null;
  }

  public async getCaptainById(id: string): Promise<CaptainProfile | null> {
    const { data, error } = await this.client
      .from('captains')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    assertOk(error, 'getCaptainById');
    if (!data) return null;

    const { data: statsData, error: statsErr } = await this.client
      .from('bookings')
      .select('status')
      .eq('verified_by_captain_id', id);
    assertOk(statsErr, 'getCaptainStats');

    let approvals = 0;
    let rejections = 0;
    for (const r of (statsData ?? []) as { status: BookingStatus }[]) {
      if (r.status === 'APPROVED' || r.status === 'ACTIVE' || r.status === 'COMPLETED') approvals += 1;
      else if (r.status === 'REJECTED') rejections += 1;
    }
    return rowToCaptainProfile(data as RawCaptainRow, approvals, rejections);
  }

  public async listCaptains(): Promise<CaptainProfile[]> {
    const [capRes, statsRes] = await Promise.all([
      this.client.from('captains').select('*').order('created_at', { ascending: false }),
      this.client
        .from('bookings')
        .select('verified_by_captain_id, status')
        .not('verified_by_captain_id', 'is', null),
    ]);
    assertOk(capRes.error, 'listCaptains');
    assertOk(statsRes.error, 'listCaptainStats');

    const statsMap = new Map<string, { approvals: number; rejections: number }>();
    for (const r of (statsRes.data ?? []) as { verified_by_captain_id: string; status: BookingStatus }[]) {
      const cur = statsMap.get(r.verified_by_captain_id) ?? { approvals: 0, rejections: 0 };
      if (r.status === 'APPROVED' || r.status === 'ACTIVE' || r.status === 'COMPLETED') cur.approvals += 1;
      else if (r.status === 'REJECTED') cur.rejections += 1;
      statsMap.set(r.verified_by_captain_id, cur);
    }

    return ((capRes.data ?? []) as RawCaptainRow[]).map((row) => {
      const s = statsMap.get(row.id);
      return rowToCaptainProfile(row, s?.approvals ?? 0, s?.rejections ?? 0);
    });
  }

  public async registerCaptain(input: {
    fullName: string;
    mobile: string;
    assignedLaneId: string;
    assignedLaneName: string;
    area: AreaId;
    idProofLast4: string;
    shift: CaptainShift;
    address: string;
    emergencyContact: string;
    upiOperator: TelecomOperator;
  }, approvedByAdmin = false): Promise<CaptainProfile> {
    const { count, error: countErr } = await this.client
      .from('captains')
      .select('id', { count: 'exact', head: true });
    assertOk(countErr, 'countCaptainsForBadge');

    const badgeNum = 101 + Number(count ?? 0);
    const id = `cap-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const badgeId = `GP-NGP-${badgeNum}`;
    const createdAt = Date.now();

    const { error } = await this.client.from('captains').insert({
      id,
      full_name: input.fullName,
      mobile: input.mobile,
      assigned_lane_id: input.assignedLaneId,
      assigned_lane_name: input.assignedLaneName,
      area: input.area,
      badge_id: badgeId,
      id_proof_last4: input.idProofLast4,
      shift: input.shift,
      address: input.address,
      emergency_contact: input.emergencyContact,
      upi_operator: input.upiOperator,
      is_active: approvedByAdmin,
      approval_pending: !approvedByAdmin,
      availability_status: approvedByAdmin ? 'ON_DUTY' : 'OFF_DUTY',
      created_at: createdAt,
    });
    assertOk(error, 'registerCaptain');
    return (await this.getCaptainById(id))!;
  }

  public async updateCaptain(
    id: string,
    patch: {
      fullName?: string;
      assignedLaneId?: string;
      assignedLaneName?: string;
      area?: AreaId;
      shift?: CaptainShift;
      address?: string;
      emergencyContact?: string;
      upiOperator?: TelecomOperator;
      isActive?: boolean;
      availabilityStatus?: CaptainAvailability;
    }
  ): Promise<CaptainProfile | null> {
    const existing = await this.getCaptainById(id);
    if (!existing) return null;

    const { error } = await this.client
      .from('captains')
      .update({
        full_name: patch.fullName ?? existing.fullName,
        assigned_lane_id: patch.assignedLaneId ?? existing.assignedLaneId,
        assigned_lane_name: patch.assignedLaneName ?? existing.assignedLaneName,
        area: patch.area ?? existing.area,
        shift: patch.shift ?? existing.shift,
        address: patch.address ?? existing.address,
        emergency_contact: patch.emergencyContact ?? existing.emergencyContact,
        upi_operator: patch.upiOperator ?? existing.upiOperator,
        // An availability update must never write back a stale activation decision.
        is_active: patch.isActive,
        approval_pending: patch.isActive ? false : undefined,
        availability_status: patch.availabilityStatus ?? existing.availabilityStatus,
      })
      .eq('id', id);
    assertOk(error, 'updateCaptain');

    if (patch.isActive === false) {
      const { error: sessErr } = await this.client
        .from('captain_sessions')
        .delete()
        .eq('captain_id', id);
      assertOk(sessErr, 'revokeCaptainSessions');
    }

    return this.getCaptainById(id);
  }

  public async createOtpChallenge(
    mobile: string
  ): Promise<{ ok: true; id: string; otp: string; expiresAt: number } | { ok: false; error: string; retryAfterSec?: number }> {
    const now = Date.now();
    const { data: recent, error: recentErr } = await this.client
      .from('otp_challenges')
      .select('created_at')
      .eq('mobile', mobile)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    assertOk(recentErr, 'checkRecentOtp');

    if (recent && now - toNum((recent as { created_at: number | string }).created_at) < OTP_COOLDOWN_MS) {
      const retryAfterSec = Math.ceil(
        (OTP_COOLDOWN_MS - (now - toNum((recent as { created_at: number | string }).created_at))) / 1000
      );
      return {
        ok: false,
        error: `Please wait ${retryAfterSec}s before requesting a new OTP.`,
        retryAfterSec,
      };
    }

    const { error: consumeErr } = await this.client
      .from('otp_challenges')
      .update({ consumed: true })
      .eq('mobile', mobile)
      .eq('consumed', false);
    assertOk(consumeErr, 'consumeOldOtps');

    const otp = String(crypto.randomInt(100000, 1000000));
    const salt = crypto.randomBytes(16).toString('hex');
    const otpHash = hashSecret(otp, salt);
    const id = `otp-${now}-${crypto.randomBytes(4).toString('hex')}`;
    const expiresAt = now + OTP_TTL_MS;

    const { error: insErr } = await this.client.from('otp_challenges').insert({
      id,
      mobile,
      otp_hash: otpHash,
      salt,
      attempts: 0,
      expires_at: expiresAt,
      consumed: false,
      created_at: now,
    });
    assertOk(insErr, 'insertOtpChallenge');
    return { ok: true, id, otp, expiresAt };
  }

  public async invalidateOtpChallenge(id: string): Promise<void> {
    const { error } = await this.client.from('otp_challenges').update({ consumed: true }).eq('id', id);
    assertOk(error, 'invalidateOtpChallenge');
  }

  public async verifyOtpAndCreateSession(
    mobile: string,
    otp: string
  ): Promise<
    | { ok: true; token: string; captain: CaptainProfile; expiresAt: number }
    | { ok: false; status: number; error: string }
  > {
    const now = Date.now();
    const { data, error } = await this.client
      .from('otp_challenges')
      .select('*')
      .eq('mobile', mobile)
      .eq('consumed', false)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    assertOk(error, 'selectOtpChallenge');
    const challenge = data as RawOtpRow | null;

    if (!challenge) {
      return { ok: false, status: 400, error: 'No active OTP found. Request a new OTP.' };
    }
    if (toNum(challenge.expires_at) <= now) {
      await this.client.from('otp_challenges').update({ consumed: true }).eq('id', challenge.id);
      return { ok: false, status: 400, error: 'OTP has expired. Please request a new one.' };
    }
    if (challenge.attempts >= OTP_MAX_ATTEMPTS) {
      await this.client.from('otp_challenges').update({ consumed: true }).eq('id', challenge.id);
      return { ok: false, status: 429, error: 'Too many invalid attempts. Request a new OTP.' };
    }

    const candidateHash = hashSecret(otp, challenge.salt);
    const a = Buffer.from(candidateHash, 'hex');
    const b = Buffer.from(challenge.otp_hash, 'hex');
    const isMatch = a.length === b.length && crypto.timingSafeEqual(a, b);

    if (!isMatch) {
      const nextAttempts = challenge.attempts + 1;
      await this.client
        .from('otp_challenges')
        .update({ attempts: nextAttempts, consumed: nextAttempts >= OTP_MAX_ATTEMPTS })
        .eq('id', challenge.id)
        .eq('consumed', false);
      const remaining = Math.max(0, OTP_MAX_ATTEMPTS - nextAttempts);
      return {
        ok: false,
        status: 401,
        error:
          remaining > 0
            ? `Invalid OTP. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`
            : 'Too many invalid attempts. Please request a new OTP.',
      };
    }

    const captain = await this.getCaptainByMobile(mobile);
    if (!captain) {
      return { ok: false, status: 404, error: 'Captain registration not found.' };
    }
    if (captain.approvalPending) {
      return { ok: false, status: 403, error: 'Waiting for admin approval.' };
    }
    if (!captain.isActive) {
      return { ok: false, status: 403, error: 'This Captain account has been deactivated by Admin.' };
    }

    const consumed = await this.client
      .from('otp_challenges')
      .update({ consumed: true })
      .eq('id', challenge.id)
      .eq('consumed', false)
      .gt('expires_at', Date.now())
      .select('id')
      .maybeSingle();
    assertOk(consumed.error, 'consumeOtp');
    if (!consumed.data) return { ok: false, status: 400, error: 'Request a new OTP.' };
    const { token, expiresAt } = await this.createSessionForCaptain(captain);
    return { ok: true, token, captain: (await this.getCaptainById(captain.id))!, expiresAt };
  }

  public async createSessionForCaptain(
    captain: CaptainProfile
  ): Promise<{ token: string; expiresAt: number }> {
    if (!captain.isActive || captain.approvalPending) throw new Error('Captain approval required.');
    const now = Date.now();
    const { error: updErr } = await this.client
      .from('captains')
      .update({ last_login_at: now })
      .eq('id', captain.id);
    assertOk(updErr, 'updateCaptainLastLogin');

    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = now + SESSION_TTL_MS;
    const { error: insErr } = await this.client.from('captain_sessions').insert({
      token_hash: hashToken(token),
      captain_id: captain.id,
      created_at: now,
      expires_at: expiresAt,
    });
    assertOk(insErr, 'insertCaptainSession');
    return { token, expiresAt };
  }

  public async getCaptainBySessionToken(token: string): Promise<CaptainProfile | null> {
    if (!token) return null;
    const { data: session, error: sessErr } = await this.client
      .from('captain_sessions')
      .select('captain_id, expires_at')
      .eq('token_hash', hashToken(token))
      .gt('expires_at', Date.now())
      .maybeSingle();
    assertOk(sessErr, 'getCaptainSession');
    if (!session) return null;

    const { data: cap, error: capErr } = await this.client
      .from('captains')
      .select('*')
      .eq('id', (session as { captain_id: string }).captain_id)
      .eq('is_active', true)
      .eq('approval_pending', false)
      .maybeSingle();
    assertOk(capErr, 'getCaptainForSession');
    return cap ? rowToCaptainProfile(cap as RawCaptainRow) : null;
  }

  public async revokeSessionToken(token: string): Promise<void> {
    if (!token) return;
    const { error } = await this.client
      .from('captain_sessions')
      .delete()
      .eq('token_hash', hashToken(token));
    assertOk(error, 'revokeSessionToken');
  }

  // -------------------------------------------------------
  // TIME-SLOT BOOKINGS & QR VERIFICATION
  // -------------------------------------------------------

  public async countOverlappingBookings(
    laneId: string,
    vehicleType: VehicleType,
    startTime: number,
    endTime: number
  ): Promise<number> {
    await this.expireStaleBookings();
    const { count, error } = await this.client
      .from('bookings')
      .select('id', { count: 'exact', head: true })
      .eq('lane_id', laneId)
      .eq('vehicle_type', vehicleType)
      .in('status', ['CONFIRMED', 'AWAITING_VERIFICATION', 'APPROVED', 'ACTIVE'])
      .lt('start_time', endTime)
      .gt('end_time', startTime);
    assertOk(error, 'countOverlappingBookings');
    return Number(count ?? 0);
  }

  public async peakClaims(laneId: string, vehicle: VehicleType, start: number, end: number) {
    const { data, error } = await this.client.rpc('lane_peak_claims', {
      p_lane_id: laneId, p_vehicle_type: vehicle, p_start: start, p_end: end,
    });
    assertOk(error, 'peakClaims');
    return Number(data);
  }

  public async createBooking(input: {
    laneId: string;
    laneName: string;
    area: AreaId;
    vehicleType: VehicleType;
    vehicleReg: string;
    driverName: string;
    driverMobile: string;
    startTime: number;
    endTime: number;
    durationMinutes: number;
    amountInr: number;
  }, limit?: number): Promise<{ booking: BookingSummary; qrToken: string }> {
    const now = Date.now();
    const id = `BKG-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const qrToken = `PK-${crypto.randomBytes(20).toString('base64url')}`;
    const qrTokenHash = hashToken(qrToken);
    const qrTokenPreview = qrToken.slice(-6).toUpperCase();
    const initialStatus: BookingStatus =
      input.startTime <= now + 15 * 60 * 1000 ? 'AWAITING_VERIFICATION' : 'CONFIRMED';

    const { data, error } = await this.client.rpc('create_booking_atomic', {
      p_limit: limit ?? null,
      p_booking: {
        id,
        lane_id: input.laneId,
        lane_name: input.laneName,
        area: input.area,
        vehicle_type: input.vehicleType,
        vehicle_reg: input.vehicleReg,
        driver_name: input.driverName,
        driver_mobile: input.driverMobile,
        start_time: input.startTime,
        end_time: input.endTime,
        duration_minutes: input.durationMinutes,
        amount_inr: input.amountInr,
        payment_status: 'PAID',
        qr_token_hash: qrTokenHash,
        qr_token_preview: qrTokenPreview,
        status: initialStatus,
        created_at: now,
        updated_at: now,
      },
    }).single();
    checkClaimError(error, 'createBooking');

    await this.addAuditLog({
      actorRole: 'DRIVER',
      actorName: input.driverName,
      action: 'BOOKING_CREATED',
      targetType: 'BOOKING',
      targetId: id,
      details: `${input.vehicleReg} (${input.vehicleType}) reserved ${input.laneName} for ${input.durationMinutes}m (₹${input.amountInr})`,
    });

    return { booking: rowToBookingSummary(data as RawBookingRow), qrToken };
  }

  public async getBookingById(id: string): Promise<BookingSummary | null> {
    await this.expireStaleBookings();
    const { data, error } = await this.client
      .from('bookings')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    assertOk(error, 'getBookingById');
    return data ? rowToBookingSummary(data as RawBookingRow) : null;
  }

  public async getBookingByQrToken(qrToken: string): Promise<BookingSummary | null> {
    await this.expireStaleBookings();
    if (!qrToken || qrToken.length < 8) return null;
    const { data, error } = await this.client
      .from('bookings')
      .select('*')
      .eq('qr_token_hash', hashToken(qrToken))
      .maybeSingle();
    assertOk(error, 'getBookingByQrToken');
    return data ? rowToBookingSummary(data as RawBookingRow) : null;
  }

  public async verifyBookingOwnershipByQr(
    bookingId: string,
    qrToken: string
  ): Promise<BookingSummary | null> {
    await this.expireStaleBookings();
    const { data, error } = await this.client
      .from('bookings')
      .select('*')
      .eq('id', bookingId)
      .eq('qr_token_hash', hashToken(qrToken))
      .maybeSingle();
    assertOk(error, 'verifyBookingOwnershipByQr');
    return data ? rowToBookingSummary(data as RawBookingRow) : null;
  }

  public async updateBookingStatus(
    id: string,
    status: BookingStatus,
    extras?: {
      verifiedByCaptainId?: string | null;
      verifiedByCaptainName?: string | null;
      verifiedAt?: number | null;
      rejectionReason?: string | null;
    }
  ): Promise<BookingSummary | null> {
    const { data: existing, error: fetchErr } = await this.client
      .from('bookings')
      .select('id')
      .eq('id', id)
      .maybeSingle();
    assertOk(fetchErr, 'updateBookingStatusFetch');
    if (!existing) return null;

    const patch: Record<string, unknown> = { status, updated_at: Date.now() };
    if (extras?.verifiedByCaptainId !== undefined && extras.verifiedByCaptainId !== null) {
      patch.verified_by_captain_id = extras.verifiedByCaptainId;
    }
    if (extras?.verifiedByCaptainName !== undefined && extras.verifiedByCaptainName !== null) {
      patch.verified_by_captain_name = extras.verifiedByCaptainName;
    }
    if (extras?.verifiedAt !== undefined && extras.verifiedAt !== null) {
      patch.verified_at = extras.verifiedAt;
    }
    if (extras?.rejectionReason !== undefined && extras.rejectionReason !== null) {
      patch.rejection_reason = extras.rejectionReason;
    }

    const { error } = await this.client.from('bookings').update(patch).eq('id', id);
    assertOk(error, 'updateBookingStatus');
    return this.getBookingById(id);
  }

  public async getUnpaidPenaltySummary(
    driverMobile: string,
    vehicleReg: string
  ): Promise<{ totalInr: number; count: number }> {
    await this.expireStaleBookings();
    const canonical = canonicalVehicleReg(vehicleReg);
    const { data, error } = await this.client
      .from('bookings')
      .select('driver_mobile, vehicle_reg, penalty_inr')
      .eq('penalty_status', 'UNPAID');
    assertOk(error, 'getUnpaidPenaltySummary');

    let totalInr = 0;
    let count = 0;
    for (const r of (data ?? []) as { driver_mobile: string; vehicle_reg: string; penalty_inr: number }[]) {
      if (r.driver_mobile === driverMobile || (canonical && canonicalVehicleReg(r.vehicle_reg) === canonical)) {
        totalInr += Number(r.penalty_inr ?? 0);
        count += 1;
      }
    }
    return { totalInr, count };
  }

  public async applyOverstayPenaltyIfDue(
    id: string,
    nowMs: number = Date.now()
  ): Promise<BookingSummary | null> {
    const { data, error } = await this.client
      .from('bookings')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    assertOk(error, 'applyOverstayPenaltyFetch');
    if (!data) return null;
    const row = data as RawBookingRow;
    const overstay = calculateOverstayPenalty(row.vehicle_type, toNum(row.end_time), nowMs);
    if (overstay.penaltyInr <= 0) return rowToBookingSummary(row);

    const { error: updErr } = await this.client
      .from('bookings')
      .update({
        penalty_inr: overstay.penaltyInr,
        penalty_reason: overstay.reason,
        penalty_status: 'UNPAID',
        overdue_minutes: overstay.overdueMinutes,
        penalty_applied_at: nowMs,
        updated_at: nowMs,
      })
      .eq('id', id);
    assertOk(updErr, 'applyOverstayPenalty');
    return this.getBookingById(id);
  }

  public async payBookingPenalty(id: string): Promise<BookingSummary | null> {
    const now = Date.now();
    const { data, error } = await this.client
      .from('bookings')
      .select('id, penalty_status')
      .eq('id', id)
      .maybeSingle();
    assertOk(error, 'payBookingPenaltyFetch');
    if (!data || (data as { penalty_status: PenaltyStatus }).penalty_status !== 'UNPAID') {
      return null;
    }
    const { error: updErr } = await this.client
      .from('bookings')
      .update({ penalty_status: 'PAID', penalty_paid_at: now, updated_at: now })
      .eq('id', id);
    assertOk(updErr, 'payBookingPenalty');
    return this.getBookingById(id);
  }

  public async waiveBookingPenalty(id: string): Promise<BookingSummary | null> {
    const now = Date.now();
    const { data, error } = await this.client
      .from('bookings')
      .select('id, penalty_status')
      .eq('id', id)
      .maybeSingle();
    assertOk(error, 'waiveBookingPenaltyFetch');
    if (!data || (data as { penalty_status: PenaltyStatus }).penalty_status !== 'UNPAID') {
      return null;
    }
    const { error: updErr } = await this.client
      .from('bookings')
      .update({ penalty_status: 'WAIVED', penalty_paid_at: now, updated_at: now })
      .eq('id', id);
    assertOk(updErr, 'waiveBookingPenalty');
    return this.getBookingById(id);
  }

  public async forceExpireBookingForAdmin(
    id: string,
    overdueMinutes: number = 18
  ): Promise<BookingSummary | null> {
    const now = Date.now();
    const { data, error } = await this.client
      .from('bookings')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    assertOk(error, 'forceExpireFetch');
    if (!data) return null;
    const row = data as RawBookingRow;
    const simulatedOverdue = Math.max(GRACE_PERIOD_MINUTES + 1, overdueMinutes);
    const simulatedEnd = now - simulatedOverdue * 60 * 1000;
    const isActiveOrApproved = row.status === 'APPROVED' || row.status === 'ACTIVE';

    if (isActiveOrApproved) {
      const overstay = calculateOverstayPenalty(row.vehicle_type, simulatedEnd, now);
      const { error: updErr } = await this.client
        .from('bookings')
        .update({
          status: 'COMPLETED',
          end_time: simulatedEnd,
          penalty_inr: overstay.penaltyInr,
          penalty_reason: overstay.reason,
          penalty_status: 'UNPAID',
          overdue_minutes: overstay.overdueMinutes,
          penalty_applied_at: now,
          updated_at: now,
        })
        .eq('id', id);
      assertOk(updErr, 'forceExpireOverstay');
    } else {
      const exp = calculateExpiryPenalty(row.vehicle_type);
      const { error: updErr } = await this.client
        .from('bookings')
        .update({
          status: 'EXPIRED',
          end_time: simulatedEnd,
          penalty_inr: exp.penaltyInr,
          penalty_reason: exp.reason,
          penalty_status: 'UNPAID',
          overdue_minutes: simulatedOverdue,
          penalty_applied_at: now,
          updated_at: now,
        })
        .eq('id', id);
      assertOk(updErr, 'forceExpireExpired');
    }
    return this.getBookingById(id);
  }

  public async listActiveBookings(nowMs: number): Promise<{ laneId: string; vehicleType: VehicleType }[]> {
    const { data, error } = await this.client
      .from('bookings')
      .select('id, lane_id, vehicle_type')
      .in('status', ['CONFIRMED', 'AWAITING_VERIFICATION', 'APPROVED', 'ACTIVE'])
      .lte('start_time', nowMs)
      .gt('end_time', nowMs);
    assertOk(error, 'listActiveBookings');
    return ((data ?? []) as { id: string; lane_id: string; vehicle_type: VehicleType }[]).map((r) => ({
      id: r.id,
      laneId: r.lane_id,
      vehicleType: r.vehicle_type,
    }));
  }

  public async listBookingsByLane(laneId: string, limit: number = 100): Promise<BookingSummary[]> {
    await this.expireStaleBookings();
    const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
    const { data, error } = await this.client
      .from('bookings')
      .select('*')
      .eq('lane_id', laneId)
      .order('start_time', { ascending: false })
      .limit(safeLimit);
    assertOk(error, 'listBookingsByLane');
    return ((data ?? []) as RawBookingRow[]).map(rowToBookingSummary);
  }

  public async listAllBookings(limit: number = 150): Promise<BookingSummary[]> {
    await this.expireStaleBookings();
    const safeLimit = Math.max(1, Math.min(300, Math.floor(limit)));
    const { data, error } = await this.client
      .from('bookings')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(safeLimit);
    assertOk(error, 'listAllBookings');
    return ((data ?? []) as RawBookingRow[]).map(rowToBookingSummary);
  }

  // -------------------------------------------------------
  // 7-DAY PARKING RECORDS
  // -------------------------------------------------------

  public async insertParkingRecord(input: {
    recordType: 'REPORT' | 'CHECKIN' | 'CHECKOUT' | 'AUTO_EXPIRE';
    laneId: string;
    laneName: string;
    area: AreaId;
    status?: CaptainReportStatus | null;
    vehicleType?: VehicleType | null;
    captainId?: string | null;
    captainName?: string | null;
    note?: string | null;
    createdAt?: number;
  }): Promise<ParkingRecord> {
    const id = `rec-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const createdAt = input.createdAt ?? Date.now();
    await this.purgeExpiredRecords();
    const { error } = await this.client.from('parking_records').insert({
      id,
      record_type: input.recordType,
      lane_id: input.laneId,
      lane_name: input.laneName,
      area: input.area,
      status: input.status ?? null,
      vehicle_type: input.vehicleType ?? null,
      captain_id: input.captainId ?? null,
      captain_name: input.captainName ?? null,
      note: input.note ?? null,
      created_at: createdAt,
    });
    assertOk(error, 'insertParkingRecord');
    return {
      id,
      recordType: input.recordType,
      laneId: input.laneId,
      laneName: input.laneName,
      area: input.area,
      status: input.status ?? null,
      vehicleType: input.vehicleType ?? null,
      captainId: input.captainId ?? null,
      captainName: input.captainName ?? null,
      note: input.note ?? null,
      createdAt,
    };
  }

  public async listRecentParkingRecords(limit: number = 100): Promise<ParkingRecord[]> {
    await this.purgeExpiredRecords();
    const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
    const cutoff = Date.now() - PARKING_RETENTION_MS;
    const { data, error } = await this.client
      .from('parking_records')
      .select('*')
      .gte('created_at', cutoff)
      .order('created_at', { ascending: false })
      .limit(safeLimit);
    assertOk(error, 'listRecentParkingRecords');
    return ((data ?? []) as RawParkingRecordRow[]).map(rowToParkingRecord);
  }
}
