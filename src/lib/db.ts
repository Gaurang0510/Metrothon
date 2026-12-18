import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AreaId,
  CaptainProfile,
  CaptainReportStatus,
  CaptainShift,
  ParkingRecord,
  SeedLane,
  TelecomOperator,
  VehicleType,
} from '../types.ts';
import { PARKING_RETENTION_MS } from '../types.ts';

const OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes
const OTP_MAX_ATTEMPTS = 5;
const OTP_COOLDOWN_MS = 30 * 1000; // 30 seconds between resends
const SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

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

function maskMobile(mobile: string): string {
  if (mobile.length < 4) return 'XXXX';
  return `XXXXXX${mobile.slice(-4)}`;
}

function rowToCaptainProfile(row: RawCaptainRow): CaptainProfile {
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

function hashOtp(otp: string, salt: string): string {
  return crypto.scryptSync(otp, salt, 32).toString('hex');
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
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
    this.seedDefaults(seedLanes);
    this.purgeExpiredRecords();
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
    `);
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
          badge_id, id_proof_last4, shift, address, emergency_contact, upi_operator, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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

  /**
   * Enforces the 1-week (7-day) retention policy for parking records and cleans expired OTPs/sessions.
   */
  public purgeExpiredRecords(nowMs: number = Date.now()): number {
    const cutoff = nowMs - PARKING_RETENTION_MS;
    const result = this.db
      .prepare('DELETE FROM parking_records WHERE created_at < ?')
      .run(cutoff);

    this.db.prepare('DELETE FROM otp_challenges WHERE expires_at < ?').run(nowMs - 60 * 60 * 1000);
    this.db.prepare('DELETE FROM captain_sessions WHERE expires_at < ?').run(nowMs);

    return Number(result.changes ?? 0);
  }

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
    return row ? rowToCaptainProfile(row) : null;
  }

  public listCaptains(): CaptainProfile[] {
    const rows = this.db
      .prepare('SELECT * FROM captains ORDER BY created_at DESC')
      .all() as unknown as RawCaptainRow[];
    return rows.map(rowToCaptainProfile);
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
          badge_id, id_proof_last4, shift, address, emergency_contact, upi_operator, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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

    // Invalidate any previous unconsumed OTPs for this mobile number
    this.db
      .prepare('UPDATE otp_challenges SET consumed = 1 WHERE mobile = ? AND consumed = 0')
      .run(mobile);

    const otp = String(crypto.randomInt(100000, 1000000));
    const salt = crypto.randomBytes(16).toString('hex');
    const otpHash = hashOtp(otp, salt);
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

    const candidateHash = hashOtp(otp, challenge.salt);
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

    this.db.prepare('UPDATE otp_challenges SET consumed = 1 WHERE id = ?').run(challenge.id);
    this.db.prepare('UPDATE captains SET last_login_at = ? WHERE id = ?').run(now, captain.id);

    const token = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashToken(token);
    const expiresAt = now + SESSION_TTL_MS;

    this.db
      .prepare(`
        INSERT INTO captain_sessions (token_hash, captain_id, created_at, expires_at)
        VALUES (?, ?, ?, ?)
      `)
      .run(tokenHash, captain.id, now, expiresAt);

    return {
      ok: true,
      token,
      captain: this.getCaptainById(captain.id)!,
      expiresAt,
    };
  }

  public getCaptainBySessionToken(token: string): CaptainProfile | null {
    if (!token) return null;
    const now = Date.now();
    const tokenHash = hashToken(token);
    const row = this.db
      .prepare(`
        SELECT c.* FROM captain_sessions s
        JOIN captains c ON c.id = s.captain_id
        WHERE s.token_hash = ? AND s.expires_at > ?
        LIMIT 1
      `)
      .get(tokenHash, now) as RawCaptainRow | undefined;
    return row ? rowToCaptainProfile(row) : null;
  }

  public revokeSessionToken(token: string): void {
    if (!token) return;
    const tokenHash = hashToken(token);
    this.db.prepare('DELETE FROM captain_sessions WHERE token_hash = ?').run(tokenHash);
  }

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
