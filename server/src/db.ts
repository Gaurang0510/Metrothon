import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AreaId,
  AuditActorRole,
  AuditLogEntry,
  BookingStatus,
  BookingSummary,
  CaptainAvailability,
  CaptainProfile,
  CaptainReportStatus,
  CaptainShift,
  ParkingRecord,
  PaymentStatus,
  PenaltyStatus,
  SeedLane,
  TelecomOperator,
  VehicleType,
} from '../../shared/types.ts';
import { PARKING_RETENTION_MS } from '../../shared/types.ts';
import {
  calculateExpiryPenalty,
  calculateOverstayPenalty,
  GRACE_PERIOD_MINUTES,
} from '../../shared/bookings.ts';

const OTP_TTL_MS = 5 * 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const OTP_COOLDOWN_MS = 30 * 1000;
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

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
  is_active: number;
  availability_status: CaptainAvailability;
  created_at: number;
  last_login_at: number | null;
}

interface RawOtpRow {
  id: string;
  mobile: string;
  otp_hash: string;
  salt: string;
  attempts: number;
  expires_at: number;
  consumed: number;
  created_at: number;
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
  created_at: number;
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
  start_time: number;
  end_time: number;
  duration_minutes: number;
  amount_inr: number;
  payment_status: PaymentStatus;
  qr_token_hash: string;
  qr_token_preview: string;
  status: BookingStatus;
  verified_by_captain_id: string | null;
  verified_by_captain_name: string | null;
  verified_at: number | null;
  rejection_reason: string | null;
  penalty_inr: number;
  penalty_reason: string | null;
  penalty_status: PenaltyStatus;
  overdue_minutes: number;
  penalty_applied_at: number | null;
  penalty_paid_at: number | null;
  created_at: number;
  updated_at: number;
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
  created_at: number;
}

function maskMobile(mobile: string): string {
  if (mobile.length < 4) return 'XXXX';
  return `XXXXXX${mobile.slice(-4)}`;
}

function hashSecret(secret: string, salt: string): string {
  return crypto.scryptSync(secret, salt, 32).toString('hex');
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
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
    isActive: row.is_active !== 0,
    availabilityStatus: row.availability_status ?? 'ON_DUTY',
    approvalsCount,
    rejectionsCount,
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at,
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
    createdAt: row.created_at,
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
    startTime: row.start_time,
    endTime: row.end_time,
    durationMinutes: row.duration_minutes,
    amountInr: row.amount_inr,
    paymentStatus: row.payment_status,
    qrTokenPreview: row.qr_token_preview,
    status: row.status,
    verifiedByCaptainId: row.verified_by_captain_id,
    verifiedByCaptainName: row.verified_by_captain_name,
    verifiedAt: row.verified_at,
    rejectionReason: row.rejection_reason,
    penaltyInr: Number(row.penalty_inr ?? 0),
    penaltyReason: row.penalty_reason ?? null,
    penaltyStatus: (row.penalty_status ?? 'NONE') as PenaltyStatus,
    overdueMinutes: Number(row.overdue_minutes ?? 0),
    penaltyAppliedAt: row.penalty_applied_at ?? null,
    penaltyPaidAt: row.penalty_paid_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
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
    createdAt: row.created_at,
  };
}

export class GullyPassDB {
  private db: DatabaseSync;

  constructor(dataDir: string, seedLanes: SeedLane[]) {
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    const dbPath = path.resolve(dataDir, 'gullypass.db');
    this.db = new DatabaseSync(dbPath);
    this.initSchema();
    this.runMigrations();
    this.seedDefaults(seedLanes);
    this.purgeExpiredRecords();
    this.expireStaleBookings();
  }

  private initSchema(): void {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS captains (
        id TEXT PRIMARY KEY,
        full_name TEXT NOT NULL,
        mobile TEXT UNIQUE NOT NULL,
        assigned_lane_id TEXT NOT NULL,
        assigned_lane_name TEXT NOT NULL,
        area TEXT NOT NULL,
        badge_id TEXT NOT NULL,
        id_proof_last4 TEXT NOT NULL,
        shift TEXT NOT NULL,
        address TEXT NOT NULL,
        emergency_contact TEXT NOT NULL,
        upi_operator TEXT NOT NULL,
        is_active INTEGER NOT NULL DEFAULT 1,
        availability_status TEXT NOT NULL DEFAULT 'ON_DUTY',
        created_at INTEGER NOT NULL,
        last_login_at INTEGER
      );

      CREATE TABLE IF NOT EXISTS otp_challenges (
        id TEXT PRIMARY KEY,
        mobile TEXT NOT NULL,
        otp_hash TEXT NOT NULL,
        salt TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        expires_at INTEGER NOT NULL,
        consumed INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_otp_mobile ON otp_challenges(mobile, created_at DESC);

      CREATE TABLE IF NOT EXISTS captain_sessions (
        token_hash TEXT PRIMARY KEY,
        captain_id TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        FOREIGN KEY (captain_id) REFERENCES captains(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS admin_credentials (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        password_hash TEXT NOT NULL,
        salt TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS admin_sessions (
        token_hash TEXT PRIMARY KEY,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS parking_records (
        id TEXT PRIMARY KEY,
        record_type TEXT NOT NULL,
        lane_id TEXT NOT NULL,
        lane_name TEXT NOT NULL,
        area TEXT NOT NULL,
        status TEXT,
        vehicle_type TEXT,
        captain_id TEXT,
        captain_name TEXT,
        note TEXT,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_parking_records_created_at ON parking_records(created_at DESC);

      CREATE TABLE IF NOT EXISTS bookings (
        id TEXT PRIMARY KEY,
        lane_id TEXT NOT NULL,
        lane_name TEXT NOT NULL,
        area TEXT NOT NULL,
        vehicle_type TEXT NOT NULL,
        vehicle_reg TEXT NOT NULL,
        driver_name TEXT NOT NULL,
        driver_mobile TEXT NOT NULL,
        start_time INTEGER NOT NULL,
        end_time INTEGER NOT NULL,
        duration_minutes INTEGER NOT NULL,
        amount_inr INTEGER NOT NULL,
        payment_status TEXT NOT NULL,
        qr_token_hash TEXT UNIQUE NOT NULL,
        qr_token_preview TEXT NOT NULL,
        status TEXT NOT NULL,
        verified_by_captain_id TEXT,
        verified_by_captain_name TEXT,
        verified_at INTEGER,
        rejection_reason TEXT,
        penalty_inr INTEGER NOT NULL DEFAULT 0,
        penalty_reason TEXT,
        penalty_status TEXT NOT NULL DEFAULT 'NONE',
        overdue_minutes INTEGER NOT NULL DEFAULT 0,
        penalty_applied_at INTEGER,
        penalty_paid_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_bookings_lane_time ON bookings(lane_id, start_time, end_time);
      CREATE INDEX IF NOT EXISTS idx_bookings_status ON bookings(status);

      CREATE TABLE IF NOT EXISTS audit_logs (
        id TEXT PRIMARY KEY,
        actor_role TEXT NOT NULL,
        actor_id TEXT,
        actor_name TEXT,
        action TEXT NOT NULL,
        target_type TEXT NOT NULL,
        target_id TEXT,
        details TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_audit_created_at ON audit_logs(created_at DESC);
    `);
  }

  private runMigrations(): void {
    const cols = this.db.prepare('PRAGMA table_info(captains)').all() as unknown as { name: string }[];
    const colNames = new Set(cols.map((c) => c.name));
    if (!colNames.has('is_active')) {
      this.db.exec('ALTER TABLE captains ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1');
    }
    if (!colNames.has('availability_status')) {
      this.db.exec("ALTER TABLE captains ADD COLUMN availability_status TEXT NOT NULL DEFAULT 'ON_DUTY'");
    }

    const bCols = this.db.prepare('PRAGMA table_info(bookings)').all() as unknown as { name: string }[];
    const bColNames = new Set(bCols.map((c) => c.name));
    if (!bColNames.has('penalty_inr')) {
      this.db.exec('ALTER TABLE bookings ADD COLUMN penalty_inr INTEGER NOT NULL DEFAULT 0');
    }
    if (!bColNames.has('penalty_reason')) {
      this.db.exec('ALTER TABLE bookings ADD COLUMN penalty_reason TEXT');
    }
    if (!bColNames.has('penalty_status')) {
      this.db.exec("ALTER TABLE bookings ADD COLUMN penalty_status TEXT NOT NULL DEFAULT 'NONE'");
    }
    if (!bColNames.has('overdue_minutes')) {
      this.db.exec('ALTER TABLE bookings ADD COLUMN overdue_minutes INTEGER NOT NULL DEFAULT 0');
    }
    if (!bColNames.has('penalty_applied_at')) {
      this.db.exec('ALTER TABLE bookings ADD COLUMN penalty_applied_at INTEGER');
    }
    if (!bColNames.has('penalty_paid_at')) {
      this.db.exec('ALTER TABLE bookings ADD COLUMN penalty_paid_at INTEGER');
    }
  }

  private seedDefaults(seedLanes: SeedLane[]): void {
    const countRow = this.db.prepare('SELECT COUNT(*) as cnt FROM captains').get() as { cnt: number };
    const now = Date.now();

    if (countRow.cnt === 0) {
      const lane1 = seedLanes.find((l) => l.id === 'variety-square-2') ?? seedLanes[0];
      const lane2 = seedLanes.find((l) => l.id === 'dharampeth-whc-1') ?? seedLanes[1] ?? seedLanes[0];

      const insertCaptain = this.db.prepare(`
        INSERT INTO captains (
          id, full_name, mobile, assigned_lane_id, assigned_lane_name, area,
          badge_id, id_proof_last4, shift, address, emergency_contact, upi_operator,
          is_active, availability_status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'ON_DUTY', ?)
      `);

      insertCaptain.run(
        'cap-seed-1',
        'Rajesh Deshmukh',
        '9822100001',
        lane1.id,
        lane1.name,
        lane1.area,
        'GP-NGP-101',
        '4821',
        'Morning (7am-2pm)',
        'Sitabuldi Main Rd, Nagpur',
        '9822109901',
        'Jio',
        now - 3 * 24 * 60 * 60 * 1000
      );

      insertCaptain.run(
        'cap-seed-2',
        'Suresh Kamble',
        '9822100002',
        lane2.id,
        lane2.name,
        lane2.area,
        'GP-NGP-102',
        '7390',
        'Evening (2pm-9pm)',
        'Dharampeth West, Nagpur',
        '9822109902',
        'Airtel',
        now - 2 * 24 * 60 * 60 * 1000
      );
    }

    const recCount = this.db.prepare('SELECT COUNT(*) as cnt FROM parking_records').get() as { cnt: number };
    if (recCount.cnt === 0) {
      const lane1 = seedLanes.find((l) => l.id === 'variety-square-2') ?? seedLanes[0];
      const lane2 = seedLanes.find((l) => l.id === 'central-bazaar-service') ?? seedLanes[0];
      const lane3 = seedLanes.find((l) => l.id === 'residency-rd-north') ?? seedLanes[0];

      this.insertParkingRecord({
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
      this.insertParkingRecord({
        recordType: 'REPORT',
        laneId: lane2.id,
        laneName: lane2.name,
        area: lane2.area,
        status: 'HALF',
        captainId: 'cap-seed-1',
        captainName: 'Rajesh Deshmukh',
        createdAt: now - 11 * 60 * 1000,
      });
      this.insertParkingRecord({
        recordType: 'CHECKIN',
        laneId: lane3.id,
        laneName: lane3.name,
        area: lane3.area,
        vehicleType: '4W',
        note: 'Driver pass active (60m)',
        createdAt: now - 9 * 60 * 1000,
      });
      this.insertParkingRecord({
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

  public addAuditLog(input: {
    actorRole: AuditActorRole;
    actorId?: string | null;
    actorName?: string | null;
    action: string;
    targetType: 'BOOKING' | 'CAPTAIN' | 'LANE' | 'SYSTEM';
    targetId?: string | null;
    details: string;
  }): AuditLogEntry {
    const id = `aud-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const createdAt = Date.now();
    this.db
      .prepare(`
        INSERT INTO audit_logs (id, actor_role, actor_id, actor_name, action, target_type, target_id, details, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        id,
        input.actorRole,
        input.actorId ?? null,
        input.actorName ?? null,
        input.action,
        input.targetType,
        input.targetId ?? null,
        input.details,
        createdAt
      );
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

  public listAuditLogs(limit: number = 100): AuditLogEntry[] {
    const safeLimit = Math.max(1, Math.min(250, Math.floor(limit)));
    const rows = this.db
      .prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT ?')
      .all(safeLimit) as unknown as RawAuditRow[];
    return rows.map(rowToAudit);
  }

  // -------------------------------------------------------
  // ADMIN AUTH (env ADMIN_PASSCODE overrides claimed hash)
  // -------------------------------------------------------

  public hasClaimedAdminPassword(): boolean {
    const row = this.db.prepare('SELECT id FROM admin_credentials WHERE id = 1').get();
    return Boolean(row);
  }

  public setupAdminPassword(passcode: string): { ok: true; token: string } | { ok: false; error: string } {
    if (process.env.ADMIN_PASSCODE?.trim()) {
      return { ok: false, error: 'Admin passcode is managed via server environment.' };
    }
    if (this.hasClaimedAdminPassword()) {
      return { ok: false, error: 'Admin passcode is already configured.' };
    }
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = hashSecret(passcode, salt);
    this.db
      .prepare('INSERT INTO admin_credentials (id, password_hash, salt, updated_at) VALUES (1, ?, ?, ?)')
      .run(hash, salt, Date.now());
    this.addAuditLog({
      actorRole: 'ADMIN',
      actorName: 'Admin',
      action: 'ADMIN_SETUP',
      targetType: 'SYSTEM',
      details: 'First-run Admin passcode configured',
    });
    const token = this.createAdminSession();
    return { ok: true, token };
  }

  public verifyAdminPasscode(passcode: string): { ok: true; token: string } | { ok: false; error: string } {
    const envPasscode = process.env.ADMIN_PASSCODE?.trim();
    let matched = false;

    if (envPasscode) {
      const a = Buffer.from(passcode, 'utf-8');
      const b = Buffer.from(envPasscode, 'utf-8');
      matched = a.length === b.length && crypto.timingSafeEqual(a, b);
    } else {
      const row = this.db
        .prepare('SELECT password_hash, salt FROM admin_credentials WHERE id = 1')
        .get() as { password_hash: string; salt: string } | undefined;
      if (!row) {
        return { ok: false, error: 'Admin passcode has not been set up yet.' };
      }
      const candidate = hashSecret(passcode, row.salt);
      const a = Buffer.from(candidate, 'hex');
      const b = Buffer.from(row.password_hash, 'hex');
      matched = a.length === b.length && crypto.timingSafeEqual(a, b);
    }

    if (!matched) {
      return { ok: false, error: 'Invalid admin passcode.' };
    }

    return { ok: true, token: this.createAdminSession() };
  }

  private createAdminSession(): string {
    const token = crypto.randomBytes(32).toString('hex');
    const now = Date.now();
    this.db
      .prepare('INSERT INTO admin_sessions (token_hash, created_at, expires_at) VALUES (?, ?, ?)')
      .run(hashToken(token), now, now + SESSION_TTL_MS);
    return token;
  }

  public isAdminSessionValid(token: string): boolean {
    if (!token) return false;
    const row = this.db
      .prepare('SELECT token_hash FROM admin_sessions WHERE token_hash = ? AND expires_at > ?')
      .get(hashToken(token), Date.now());
    return Boolean(row);
  }

  public revokeAdminSession(token: string): void {
    if (!token) return;
    this.db.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').run(hashToken(token));
  }

  // -------------------------------------------------------
  // RETENTION & EXPIRY
  // -------------------------------------------------------

  public purgeExpiredRecords(nowMs: number = Date.now()): number {
    const cutoff = nowMs - PARKING_RETENTION_MS;
    const result = this.db.prepare('DELETE FROM parking_records WHERE created_at < ?').run(cutoff);
    this.db.prepare('DELETE FROM otp_challenges WHERE expires_at < ?').run(nowMs - 60 * 60 * 1000);
    this.db.prepare('DELETE FROM captain_sessions WHERE expires_at < ?').run(nowMs);
    this.db.prepare('DELETE FROM admin_sessions WHERE expires_at < ?').run(nowMs);
    return Number(result.changes ?? 0);
  }

  public expireStaleBookings(nowMs: number = Date.now()): number {
    const graceMs = GRACE_PERIOD_MINUTES * 60 * 1000;
    const stale = this.db
      .prepare(`
        SELECT * FROM bookings
        WHERE status IN ('CONFIRMED', 'AWAITING_VERIFICATION') AND end_time < ?
      `)
      .all(nowMs - graceMs) as unknown as RawBookingRow[];

    for (const row of stale) {
      const { penaltyInr, reason } = calculateExpiryPenalty(row.vehicle_type);
      const overdueMinutes = Math.max(1, Math.ceil((nowMs - row.end_time) / 60000));
      this.db
        .prepare(`
          UPDATE bookings
          SET status = 'EXPIRED',
              penalty_inr = CASE WHEN penalty_status = 'NONE' THEN ? ELSE penalty_inr END,
              penalty_reason = CASE WHEN penalty_status = 'NONE' THEN ? ELSE penalty_reason END,
              penalty_status = CASE WHEN penalty_status = 'NONE' THEN 'UNPAID' ELSE penalty_status END,
              overdue_minutes = ?,
              penalty_applied_at = COALESCE(penalty_applied_at, ?),
              updated_at = ?
          WHERE id = ?
        `)
        .run(penaltyInr, reason, overdueMinutes, nowMs, nowMs, row.id);
      this.addAuditLog({
        actorRole: 'SYSTEM',
        action: 'BOOKING_EXPIRED_PENALTY',
        targetType: 'BOOKING',
        targetId: row.id,
        details: `${row.vehicle_reg} QR expired (${overdueMinutes}m past window) — ₹${penaltyInr} penalty applied`,
      });
    }

    // Auto-complete APPROVED/ACTIVE bookings past end_time + grace with overstay penalty
    const overdueActive = this.db
      .prepare(`
        SELECT * FROM bookings
        WHERE status IN ('APPROVED', 'ACTIVE') AND end_time < ?
      `)
      .all(nowMs - graceMs) as unknown as RawBookingRow[];

    for (const row of overdueActive) {
      const overstay = calculateOverstayPenalty(row.vehicle_type, row.end_time, nowMs);
      this.db
        .prepare(`
          UPDATE bookings
          SET status = 'COMPLETED',
              penalty_inr = ?,
              penalty_reason = ?,
              penalty_status = ?,
              overdue_minutes = ?,
              penalty_applied_at = ?,
              updated_at = ?
          WHERE id = ?
        `)
        .run(
          overstay.penaltyInr,
          overstay.reason,
          overstay.penaltyInr > 0 ? 'UNPAID' : 'NONE',
          overstay.overdueMinutes,
          overstay.penaltyInr > 0 ? nowMs : null,
          nowMs,
          row.id
        );
      this.addAuditLog({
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

    // Move CONFIRMED bookings within 15m of start time to AWAITING_VERIFICATION
    const dueSoon = nowMs + 15 * 60 * 1000;
    this.db
      .prepare(`
        UPDATE bookings SET status = 'AWAITING_VERIFICATION', updated_at = ?
        WHERE status = 'CONFIRMED' AND start_time <= ? AND end_time >= ?
      `)
      .run(nowMs, dueSoon, nowMs);

    return stale.length + overdueActive.length;
  }

  // -------------------------------------------------------
  // CAPTAINS & OTP AUTH
  // -------------------------------------------------------

  public getCaptainByMobile(mobile: string): CaptainProfile | null {
    const row = this.db
      .prepare('SELECT * FROM captains WHERE mobile = ? LIMIT 1')
      .get(mobile) as RawCaptainRow | undefined;
    return row ? rowToCaptainProfile(row) : null;
  }

  public getCaptainById(id: string): CaptainProfile | null {
    const row = this.db
      .prepare('SELECT * FROM captains WHERE id = ? LIMIT 1')
      .get(id) as RawCaptainRow | undefined;
    if (!row) return null;
    const stats = this.db
      .prepare(`
        SELECT
          SUM(CASE WHEN status IN ('APPROVED','ACTIVE','COMPLETED') THEN 1 ELSE 0 END) as approvals,
          SUM(CASE WHEN status = 'REJECTED' THEN 1 ELSE 0 END) as rejections
        FROM bookings WHERE verified_by_captain_id = ?
      `)
      .get(id) as { approvals: number | null; rejections: number | null };
    return rowToCaptainProfile(row, Number(stats?.approvals ?? 0), Number(stats?.rejections ?? 0));
  }

  public listCaptains(): CaptainProfile[] {
    const rows = this.db
      .prepare('SELECT * FROM captains ORDER BY created_at DESC')
      .all() as unknown as RawCaptainRow[];
    const statsRows = this.db
      .prepare(`
        SELECT
          verified_by_captain_id as cid,
          SUM(CASE WHEN status IN ('APPROVED','ACTIVE','COMPLETED') THEN 1 ELSE 0 END) as approvals,
          SUM(CASE WHEN status = 'REJECTED' THEN 1 ELSE 0 END) as rejections
        FROM bookings
        WHERE verified_by_captain_id IS NOT NULL
        GROUP BY verified_by_captain_id
      `)
      .all() as unknown as { cid: string; approvals: number; rejections: number }[];
    const statsMap = new Map(statsRows.map((s) => [s.cid, s]));
    return rows.map((row) => {
      const s = statsMap.get(row.id);
      return rowToCaptainProfile(row, Number(s?.approvals ?? 0), Number(s?.rejections ?? 0));
    });
  }

  public registerCaptain(input: {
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
  }): CaptainProfile {
    const countRow = this.db.prepare('SELECT COUNT(*) as cnt FROM captains').get() as { cnt: number };
    const badgeNum = 101 + countRow.cnt;
    const id = `cap-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const badgeId = `GP-NGP-${badgeNum}`;
    const createdAt = Date.now();

    this.db
      .prepare(`
        INSERT INTO captains (
          id, full_name, mobile, assigned_lane_id, assigned_lane_name, area,
          badge_id, id_proof_last4, shift, address, emergency_contact, upi_operator,
          is_active, availability_status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'ON_DUTY', ?)
      `)
      .run(
        id,
        input.fullName,
        input.mobile,
        input.assignedLaneId,
        input.assignedLaneName,
        input.area,
        badgeId,
        input.idProofLast4,
        input.shift,
        input.address,
        input.emergencyContact,
        input.upiOperator,
        createdAt
      );

    return this.getCaptainById(id)!;
  }

  public updateCaptain(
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
  ): CaptainProfile | null {
    const existing = this.getCaptainById(id);
    if (!existing) return null;

    const nextActive = patch.isActive !== undefined ? patch.isActive : existing.isActive;

    this.db
      .prepare(`
        UPDATE captains
        SET full_name = ?,
            assigned_lane_id = ?,
            assigned_lane_name = ?,
            area = ?,
            shift = ?,
            address = ?,
            emergency_contact = ?,
            upi_operator = ?,
            is_active = ?,
            availability_status = ?
        WHERE id = ?
      `)
      .run(
        patch.fullName ?? existing.fullName,
        patch.assignedLaneId ?? existing.assignedLaneId,
        patch.assignedLaneName ?? existing.assignedLaneName,
        patch.area ?? existing.area,
        patch.shift ?? existing.shift,
        patch.address ?? existing.address,
        patch.emergencyContact ?? existing.emergencyContact,
        patch.upiOperator ?? existing.upiOperator,
        nextActive ? 1 : 0,
        patch.availabilityStatus ?? existing.availabilityStatus,
        id
      );

    // Revoke active sessions immediately when a captain account is deactivated
    if (!nextActive) {
      this.db.prepare('DELETE FROM captain_sessions WHERE captain_id = ?').run(id);
    }

    return this.getCaptainById(id);
  }

  public createOtpChallenge(mobile: string):
    | { ok: true; otp: string; expiresAt: number }
    | { ok: false; error: string; retryAfterSec?: number } {
    const now = Date.now();
    const recent = this.db
      .prepare('SELECT created_at FROM otp_challenges WHERE mobile = ? ORDER BY created_at DESC LIMIT 1')
      .get(mobile) as { created_at: number } | undefined;

    if (recent && now - recent.created_at < OTP_COOLDOWN_MS) {
      const retryAfterSec = Math.ceil((OTP_COOLDOWN_MS - (now - recent.created_at)) / 1000);
      return {
        ok: false,
        error: `Please wait ${retryAfterSec}s before requesting a new OTP.`,
        retryAfterSec,
      };
    }

    this.db
      .prepare('UPDATE otp_challenges SET consumed = 1 WHERE mobile = ? AND consumed = 0')
      .run(mobile);

    const otp = String(crypto.randomInt(100000, 1000000));
    const salt = crypto.randomBytes(16).toString('hex');
    const otpHash = hashSecret(otp, salt);
    const id = `otp-${now}-${crypto.randomBytes(4).toString('hex')}`;
    const expiresAt = now + OTP_TTL_MS;

    this.db
      .prepare(`
        INSERT INTO otp_challenges (id, mobile, otp_hash, salt, attempts, expires_at, consumed, created_at)
        VALUES (?, ?, ?, ?, 0, ?, 0, ?)
      `)
      .run(id, mobile, otpHash, salt, expiresAt, now);

    return { ok: true, otp, expiresAt };
  }

  public verifyOtpAndCreateSession(
    mobile: string,
    otp: string
  ):
    | { ok: true; token: string; captain: CaptainProfile; expiresAt: number }
    | { ok: false; status: number; error: string } {
    const now = Date.now();
    const challenge = this.db
      .prepare(`
        SELECT * FROM otp_challenges
        WHERE mobile = ? AND consumed = 0
        ORDER BY created_at DESC
        LIMIT 1
      `)
      .get(mobile) as RawOtpRow | undefined;

    if (!challenge) {
      return { ok: false, status: 400, error: 'No active OTP found. Request a new OTP.' };
    }
    if (challenge.expires_at <= now) {
      this.db.prepare('UPDATE otp_challenges SET consumed = 1 WHERE id = ?').run(challenge.id);
      return { ok: false, status: 400, error: 'OTP has expired. Please request a new one.' };
    }
    if (challenge.attempts >= OTP_MAX_ATTEMPTS) {
      this.db.prepare('UPDATE otp_challenges SET consumed = 1 WHERE id = ?').run(challenge.id);
      return { ok: false, status: 429, error: 'Too many invalid attempts. Request a new OTP.' };
    }

    const candidateHash = hashSecret(otp, challenge.salt);
    const a = Buffer.from(candidateHash, 'hex');
    const b = Buffer.from(challenge.otp_hash, 'hex');
    const isMatch = a.length === b.length && crypto.timingSafeEqual(a, b);

    if (!isMatch) {
      const nextAttempts = challenge.attempts + 1;
      this.db
        .prepare('UPDATE otp_challenges SET attempts = ?, consumed = ? WHERE id = ?')
        .run(nextAttempts, nextAttempts >= OTP_MAX_ATTEMPTS ? 1 : 0, challenge.id);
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

    const captain = this.getCaptainByMobile(mobile);
    if (!captain) {
      return { ok: false, status: 404, error: 'Captain registration not found.' };
    }
    if (!captain.isActive) {
      return { ok: false, status: 403, error: 'This Captain account has been deactivated by Admin.' };
    }

    this.db.prepare('UPDATE otp_challenges SET consumed = 1 WHERE id = ?').run(challenge.id);
    const { token, expiresAt } = this.createSessionForCaptain(captain);
    return { ok: true, token, captain: this.getCaptainById(captain.id)!, expiresAt };
  }

  public createSessionForCaptain(captain: CaptainProfile): { token: string; expiresAt: number } {
    const now = Date.now();
    this.db.prepare('UPDATE captains SET last_login_at = ? WHERE id = ?').run(now, captain.id);
    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = now + SESSION_TTL_MS;
    this.db
      .prepare(`
        INSERT INTO captain_sessions (token_hash, captain_id, created_at, expires_at)
        VALUES (?, ?, ?, ?)
      `)
      .run(hashToken(token), captain.id, now, expiresAt);
    return { token, expiresAt };
  }

  public getCaptainBySessionToken(token: string): CaptainProfile | null {
    if (!token) return null;
    const now = Date.now();
    const row = this.db
      .prepare(`
        SELECT c.* FROM captain_sessions s
        JOIN captains c ON c.id = s.captain_id
        WHERE s.token_hash = ? AND s.expires_at > ? AND c.is_active = 1
        LIMIT 1
      `)
      .get(hashToken(token), now) as RawCaptainRow | undefined;
    return row ? rowToCaptainProfile(row) : null;
  }

  public revokeSessionToken(token: string): void {
    if (!token) return;
    this.db.prepare('DELETE FROM captain_sessions WHERE token_hash = ?').run(hashToken(token));
  }

  // -------------------------------------------------------
  // TIME-SLOT BOOKINGS & QR VERIFICATION
  // -------------------------------------------------------

  public countOverlappingBookings(
    laneId: string,
    vehicleType: VehicleType,
    startTime: number,
    endTime: number
  ): number {
    this.expireStaleBookings();
    const row = this.db
      .prepare(`
        SELECT COUNT(*) as cnt FROM bookings
        WHERE lane_id = ?
          AND vehicle_type = ?
          AND status IN ('CONFIRMED', 'AWAITING_VERIFICATION', 'APPROVED', 'ACTIVE')
          AND start_time < ?
          AND end_time > ?
      `)
      .get(laneId, vehicleType, endTime, startTime) as { cnt: number };
    return Number(row.cnt ?? 0);
  }

  public hasOverlappingVehicleBooking(
    laneId: string,
    vehicleReg: string,
    startTime: number,
    endTime: number
  ): boolean {
    const canonical = vehicleReg.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!canonical) return false;
    const row = this.db
      .prepare(`
        SELECT COUNT(*) as cnt FROM bookings
        WHERE lane_id = ?
          AND REPLACE(REPLACE(UPPER(vehicle_reg), '-', ''), ' ', '') = ?
          AND status IN ('CONFIRMED', 'AWAITING_VERIFICATION', 'APPROVED', 'ACTIVE')
          AND start_time < ?
          AND end_time > ?
      `)
      .get(laneId, canonical, endTime, startTime) as { cnt: number };
    return Number(row.cnt ?? 0) > 0;
  }

  public createBooking(input: {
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
  }): { booking: BookingSummary; qrToken: string } {
    const now = Date.now();
    const id = `BKG-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const qrToken = `PK-${crypto.randomBytes(20).toString('base64url')}`;
    const qrTokenHash = hashToken(qrToken);
    const qrTokenPreview = qrToken.slice(-6).toUpperCase();
    const initialStatus: BookingStatus =
      input.startTime <= now + 15 * 60 * 1000 ? 'AWAITING_VERIFICATION' : 'CONFIRMED';

    this.db
      .prepare(`
        INSERT INTO bookings (
          id, lane_id, lane_name, area, vehicle_type, vehicle_reg,
          driver_name, driver_mobile, start_time, end_time, duration_minutes,
          amount_inr, payment_status, qr_token_hash, qr_token_preview, status,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PAID', ?, ?, ?, ?, ?)
      `)
      .run(
        id,
        input.laneId,
        input.laneName,
        input.area,
        input.vehicleType,
        input.vehicleReg,
        input.driverName,
        input.driverMobile,
        input.startTime,
        input.endTime,
        input.durationMinutes,
        input.amountInr,
        qrTokenHash,
        qrTokenPreview,
        initialStatus,
        now,
        now
      );

    this.addAuditLog({
      actorRole: 'DRIVER',
      actorName: input.driverName,
      action: 'BOOKING_CREATED',
      targetType: 'BOOKING',
      targetId: id,
      details: `${input.vehicleReg} (${input.vehicleType}) reserved ${input.laneName} for ${input.durationMinutes}m (₹${input.amountInr})`,
    });

    const row = this.db
      .prepare('SELECT * FROM bookings WHERE id = ?')
      .get(id) as unknown as RawBookingRow;
    return { booking: rowToBookingSummary(row), qrToken };
  }

  public getBookingById(id: string): BookingSummary | null {
    this.expireStaleBookings();
    const row = this.db.prepare('SELECT * FROM bookings WHERE id = ?').get(id) as RawBookingRow | undefined;
    return row ? rowToBookingSummary(row) : null;
  }

  public getBookingByQrToken(qrToken: string): BookingSummary | null {
    this.expireStaleBookings();
    if (!qrToken || qrToken.length < 8) return null;
    const row = this.db
      .prepare('SELECT * FROM bookings WHERE qr_token_hash = ? LIMIT 1')
      .get(hashToken(qrToken)) as RawBookingRow | undefined;
    return row ? rowToBookingSummary(row) : null;
  }

  public verifyBookingOwnershipByQr(bookingId: string, qrToken: string): BookingSummary | null {
    this.expireStaleBookings();
    const row = this.db
      .prepare('SELECT * FROM bookings WHERE id = ? AND qr_token_hash = ? LIMIT 1')
      .get(bookingId, hashToken(qrToken)) as RawBookingRow | undefined;
    return row ? rowToBookingSummary(row) : null;
  }

  public updateBookingStatus(
    id: string,
    status: BookingStatus,
    extras?: {
      verifiedByCaptainId?: string | null;
      verifiedByCaptainName?: string | null;
      verifiedAt?: number | null;
      rejectionReason?: string | null;
    }
  ): BookingSummary | null {
    const now = Date.now();
    const row = this.db.prepare('SELECT * FROM bookings WHERE id = ?').get(id) as RawBookingRow | undefined;
    if (!row) return null;

    this.db
      .prepare(`
        UPDATE bookings
        SET status = ?,
            verified_by_captain_id = COALESCE(?, verified_by_captain_id),
            verified_by_captain_name = COALESCE(?, verified_by_captain_name),
            verified_at = COALESCE(?, verified_at),
            rejection_reason = COALESCE(?, rejection_reason),
            updated_at = ?
        WHERE id = ?
      `)
      .run(
        status,
        extras?.verifiedByCaptainId ?? null,
        extras?.verifiedByCaptainName ?? null,
        extras?.verifiedAt ?? null,
        extras?.rejectionReason ?? null,
        now,
        id
      );

    return this.getBookingById(id);
  }

  public getUnpaidPenaltySummary(
    driverMobile: string,
    vehicleReg: string
  ): { totalInr: number; count: number } {
    this.expireStaleBookings();
    const canonical = vehicleReg.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const row = this.db
      .prepare(`
        SELECT COALESCE(SUM(penalty_inr), 0) as total, COUNT(*) as cnt
        FROM bookings
        WHERE penalty_status = 'UNPAID'
          AND (driver_mobile = ? OR REPLACE(REPLACE(UPPER(vehicle_reg), '-', ''), ' ', '') = ?)
      `)
      .get(driverMobile, canonical) as { total: number; cnt: number };
    return {
      totalInr: Number(row.total ?? 0),
      count: Number(row.cnt ?? 0),
    };
  }

  public applyOverstayPenaltyIfDue(id: string, nowMs: number = Date.now()): BookingSummary | null {
    const row = this.db.prepare('SELECT * FROM bookings WHERE id = ?').get(id) as unknown as RawBookingRow | undefined;
    if (!row) return null;
    const overstay = calculateOverstayPenalty(row.vehicle_type, row.end_time, nowMs);
    if (overstay.penaltyInr <= 0) return rowToBookingSummary(row);

    this.db
      .prepare(`
        UPDATE bookings
        SET penalty_inr = ?,
            penalty_reason = ?,
            penalty_status = 'UNPAID',
            overdue_minutes = ?,
            penalty_applied_at = ?,
            updated_at = ?
        WHERE id = ?
      `)
      .run(overstay.penaltyInr, overstay.reason, overstay.overdueMinutes, nowMs, nowMs, id);
    return this.getBookingById(id);
  }

  public payBookingPenalty(id: string): BookingSummary | null {
    const now = Date.now();
    const row = this.db.prepare('SELECT * FROM bookings WHERE id = ?').get(id) as unknown as RawBookingRow | undefined;
    if (!row || row.penalty_status !== 'UNPAID') return null;

    this.db
      .prepare(`
        UPDATE bookings
        SET penalty_status = 'PAID',
            penalty_paid_at = ?,
            updated_at = ?
        WHERE id = ?
      `)
      .run(now, now, id);
    return this.getBookingById(id);
  }

  public waiveBookingPenalty(id: string): BookingSummary | null {
    const now = Date.now();
    const row = this.db.prepare('SELECT * FROM bookings WHERE id = ?').get(id) as unknown as RawBookingRow | undefined;
    if (!row || row.penalty_status !== 'UNPAID') return null;

    this.db
      .prepare(`
        UPDATE bookings
        SET penalty_status = 'WAIVED',
            penalty_paid_at = ?,
            updated_at = ?
        WHERE id = ?
      `)
      .run(now, now, id);
    return this.getBookingById(id);
  }

  public forceExpireBookingForAdmin(id: string, overdueMinutes: number = 18): BookingSummary | null {
    const now = Date.now();
    const row = this.db.prepare('SELECT * FROM bookings WHERE id = ?').get(id) as unknown as RawBookingRow | undefined;
    if (!row) return null;
    const simulatedEnd = now - Math.max(GRACE_PERIOD_MINUTES + 1, overdueMinutes) * 60 * 1000;
    const isActiveOrApproved = row.status === 'APPROVED' || row.status === 'ACTIVE';

    if (isActiveOrApproved) {
      const overstay = calculateOverstayPenalty(row.vehicle_type, simulatedEnd, now);
      this.db
        .prepare(`
          UPDATE bookings
          SET status = 'COMPLETED',
              end_time = ?,
              penalty_inr = ?,
              penalty_reason = ?,
              penalty_status = 'UNPAID',
              overdue_minutes = ?,
              penalty_applied_at = ?,
              updated_at = ?
          WHERE id = ?
        `)
        .run(simulatedEnd, overstay.penaltyInr, overstay.reason, overstay.overdueMinutes, now, now, id);
    } else {
      const exp = calculateExpiryPenalty(row.vehicle_type);
      this.db
        .prepare(`
          UPDATE bookings
          SET status = 'EXPIRED',
              end_time = ?,
              penalty_inr = ?,
              penalty_reason = ?,
              penalty_status = 'UNPAID',
              overdue_minutes = ?,
              penalty_applied_at = ?,
              updated_at = ?
          WHERE id = ?
        `)
        .run(simulatedEnd, exp.penaltyInr, exp.reason, Math.max(GRACE_PERIOD_MINUTES + 1, overdueMinutes), now, now, id);
    }
    return this.getBookingById(id);
  }

  public listBookingsByLane(laneId: string, limit: number = 100): BookingSummary[] {
    this.expireStaleBookings();
    const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
    const rows = this.db
      .prepare('SELECT * FROM bookings WHERE lane_id = ? ORDER BY start_time DESC LIMIT ?')
      .all(laneId, safeLimit) as unknown as RawBookingRow[];
    return rows.map(rowToBookingSummary);
  }

  public listAllBookings(limit: number = 150): BookingSummary[] {
    this.expireStaleBookings();
    const safeLimit = Math.max(1, Math.min(300, Math.floor(limit)));
    const rows = this.db
      .prepare('SELECT * FROM bookings ORDER BY created_at DESC LIMIT ?')
      .all(safeLimit) as unknown as RawBookingRow[];
    return rows.map(rowToBookingSummary);
  }

  // -------------------------------------------------------
  // 7-DAY PARKING RECORDS
  // -------------------------------------------------------

  public insertParkingRecord(input: {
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
  }): ParkingRecord {
    const id = `rec-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const createdAt = input.createdAt ?? Date.now();
    this.purgeExpiredRecords();
    this.db
      .prepare(`
        INSERT INTO parking_records (
          id, record_type, lane_id, lane_name, area, status, vehicle_type,
          captain_id, captain_name, note, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        id,
        input.recordType,
        input.laneId,
        input.laneName,
        input.area,
        input.status ?? null,
        input.vehicleType ?? null,
        input.captainId ?? null,
        input.captainName ?? null,
        input.note ?? null,
        createdAt
      );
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

  public listRecentParkingRecords(limit: number = 100): ParkingRecord[] {
    this.purgeExpiredRecords();
    const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
    const cutoff = Date.now() - PARKING_RETENTION_MS;
    const rows = this.db
      .prepare(`
        SELECT * FROM parking_records
        WHERE created_at >= ?
        ORDER BY created_at DESC
        LIMIT ?
      `)
      .all(cutoff, safeLimit) as unknown as RawParkingRecordRow[];
    return rows.map(rowToParkingRecord);
  }
}
