import dotenv from 'dotenv';
import express from 'express';
import type { Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth as getFirebaseAdminAuth } from 'firebase-admin/auth';
import type {
  ActiveCheckIn,
  CaptainAvailability,
  CaptainReportStatus,
  CaptainShift,
  EventCategory,
  ParityOverride,
  PersistedStore,
  ServerStateSnapshot,
  SystemEvent,
  TelecomOperator,
  VehicleType,
  WhatsAppRequest,
  WhatsAppResponse,
} from '../../shared/types.ts';
import { AREA_CENTERS, CHECKIN_DURATION_MS, PARKING_RETENTION_DAYS } from '../../shared/types.ts';
import {
  computeDashboardKPIs,
  computeLaneState,
  getCalendarParity,
  getEffectiveParity,
  haversineDistanceMeters,
  isRuleLegalOnParity,
  recommendBestLane,
} from '../../shared/occupancy.ts';
import {
  calculateBookingCharge,
  MAX_BOOKING_MINUTES,
  MIN_BOOKING_MINUTES,
  normalizeVehicleReg,
} from '../../shared/bookings.ts';
import { createInitialStore } from '../../shared/seedData.ts';
import { GullyPassDB } from './db.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '../..');
dotenv.config({ path: path.resolve(PROJECT_ROOT, '.env') });
dotenv.config({ path: path.resolve(__dirname, '../.env') });
const PORT = Number(process.env.PORT ?? 3000);
const isProduction = process.env.NODE_ENV === 'production';
const ALLOWED_ORIGINS = new Set(
  (process.env.CLIENT_ORIGIN ?? 'http://localhost:5173,http://127.0.0.1:5173')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)
);

// Initialize Firebase Admin solely for stateless ID token verification (no IAM needed)
let firebaseAdminAuth: ReturnType<typeof getFirebaseAdminAuth> | null = null;
try {
  const fbConfigPath = path.resolve(PROJECT_ROOT, 'firebase-applet-config.json');
  if (fs.existsSync(fbConfigPath)) {
    const fbConfig = JSON.parse(fs.readFileSync(fbConfigPath, 'utf-8')) as { projectId?: string };
    if (fbConfig.projectId && fbConfig.projectId !== 'remixed-project-id') {
      const fbApp = getApps().length
        ? getApp()
        : initializeApp({ projectId: fbConfig.projectId });
      firebaseAdminAuth = getFirebaseAdminAuth(fbApp);
    }
  }
} catch (err) {
  console.warn('[Firebase Admin] Token verifier unavailable:', err instanceof Error ? err.message : String(err));
}

const DATA_DIR = path.resolve(__dirname, '../data');
const STORE_PATH = path.resolve(DATA_DIR, 'gullypass-store.json');

const VALID_REPORT_STATUSES = new Set<CaptainReportStatus>(['EMPTY', 'HALF', 'FULL']);
const VALID_VEHICLES = new Set<VehicleType>(['2W', '4W']);
const VALID_OVERRIDES = new Set<ParityOverride>(['AUTO', 'ODD', 'EVEN']);
const VALID_SHIFTS = new Set<CaptainShift>([
  'Morning (7am-2pm)',
  'Evening (2pm-9pm)',
  'Full Day (8am-8pm)',
]);
const VALID_OPERATORS = new Set<TelecomOperator>(['Jio', 'Airtel', 'Vi', 'BSNL']);
const VALID_AVAILABILITIES = new Set<CaptainAvailability>(['ON_DUTY', 'ON_BREAK', 'OFF_DUTY']);

function sanitizeText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function normalizeMobile(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\D/g, '').slice(-10);
}

function extractBearerToken(req: Request): string {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return '';
  return header.slice(7).trim();
}

function extractQrToken(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  // Support either raw token "PK-..." or JSON payload {"v":1,"token":"PK-..."}
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as { token?: unknown };
      if (typeof parsed.token === 'string') return parsed.token.trim().slice(0, 120);
    } catch {
      return '';
    }
  }
  return trimmed.slice(0, 120);
}

function loadStore(): PersistedStore {
  try {
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<PersistedStore>;
      if (parsed && Array.isArray(parsed.lanes) && parsed.lanes.length > 0) {
        const fallback = createInitialStore();
        return {
          lanes: parsed.lanes,
          checkIns: Array.isArray(parsed.checkIns) ? parsed.checkIns : [],
          events: Array.isArray(parsed.events) ? parsed.events : fallback.events,
          parityOverride: VALID_OVERRIDES.has(parsed.parityOverride as ParityOverride)
            ? (parsed.parityOverride as ParityOverride)
            : 'AUTO',
          weeklyUpdateCount:
            typeof parsed.weeklyUpdateCount === 'number' && parsed.weeklyUpdateCount >= 0
              ? parsed.weeklyUpdateCount
              : fallback.weeklyUpdateCount,
          weeklyTarget:
            typeof parsed.weeklyTarget === 'number' && parsed.weeklyTarget > 0
              ? parsed.weeklyTarget
              : fallback.weeklyTarget,
          rewardAmount:
            typeof parsed.rewardAmount === 'number' && parsed.rewardAmount > 0
              ? parsed.rewardAmount
              : fallback.rewardAmount,
          claims: Array.isArray(parsed.claims) ? parsed.claims : [],
        };
      }
    }
  } catch {
    // Fallback to clean seeded state
  }
  return createInitialStore();
}

let store: PersistedStore = loadStore();
const db = new GullyPassDB(DATA_DIR, store.lanes);

function saveStore(): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tempPath = `${STORE_PATH}.tmp`;
    fs.writeFileSync(tempPath, JSON.stringify(store, null, 2), 'utf-8');
    fs.renameSync(tempPath, STORE_PATH);
  } catch {
    // Keep serving from memory if disk write is unavailable
  }
}

function appendEvent(category: EventCategory, title: string, detail: string, laneId?: string): SystemEvent {
  const event: SystemEvent = {
    id: `evt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    category,
    title,
    detail,
    laneId,
    timestamp: Date.now(),
  };
  store.events = [event, ...store.events].slice(0, 80);
  return event;
}

function expireStaleCheckIns(nowMs: number = Date.now()): number {
  const active: ActiveCheckIn[] = [];
  let expiredCount = 0;

  for (const item of store.checkIns) {
    if (item.expiresAt <= nowMs) {
      expiredCount += 1;
      const lane = store.lanes.find((l) => l.id === item.laneId);
      if (lane) {
        db.insertParkingRecord({
          recordType: 'AUTO_EXPIRE',
          laneId: lane.id,
          laneName: lane.name,
          area: lane.area,
          vehicleType: item.vehicleType,
          note: 'Auto-released after 60m pass expiry',
          createdAt: nowMs,
        });
      }
      appendEvent(
        'AUTO_EXPIRE',
        `Auto-released expired pass at ${item.laneName}`,
        `${item.vehicleType} · 60m timer elapsed`,
        item.laneId
      );
    } else {
      active.push(item);
    }
  }

  if (expiredCount > 0) {
    store.checkIns = active;
    saveStore();
  }
  return expiredCount;
}

function buildSnapshot(nowMs: number = Date.now()): ServerStateSnapshot {
  const calendarParity = getCalendarParity(new Date(nowMs));
  const effectiveParity = getEffectiveParity(store.parityOverride, new Date(nowMs));

  const computedLanes = store.lanes.map((lane) => {
    const laneCheckIns = store.checkIns.filter((c) => c.laneId === lane.id);
    return computeLaneState(lane, laneCheckIns, effectiveParity, nowMs);
  });

  const kpis = computeDashboardKPIs(computedLanes, store.checkIns);

  return {
    serverTime: nowMs,
    calendarParity,
    parityOverride: store.parityOverride,
    effectiveParity,
    lanes: computedLanes,
    checkIns: store.checkIns,
    events: store.events,
    kpis,
    weeklyUpdateCount: store.weeklyUpdateCount,
    weeklyTarget: store.weeklyTarget,
    rewardAmount: store.rewardAmount,
    claims: store.claims,
  };
}

const sseClients = new Set<Response>();

function broadcastState(): void {
  if (sseClients.size === 0) return;
  const payload = JSON.stringify(buildSnapshot());
  for (const client of sseClients) {
    try {
      client.write(`event: state\ndata: ${payload}\n\n`);
    } catch {
      sseClients.delete(client);
    }
  }
}

const sweepInterval = setInterval(() => {
  const expiredCheckIns = expireStaleCheckIns(Date.now());
  const expiredBookings = db.expireStaleBookings(Date.now());
  db.purgeExpiredRecords(Date.now());
  if (expiredCheckIns > 0 || expiredBookings > 0) {
    broadcastState();
  }
}, 30000);
sweepInterval.unref?.();

const pingInterval = setInterval(() => {
  for (const client of sseClients) {
    try {
      client.write(': ping\n\n');
    } catch {
      sseClients.delete(client);
    }
  }
}, 25000);
pingInterval.unref?.();

async function deliverSmsOtp(mobile: string, otp: string): Promise<'sms_gateway' | 'preview'> {
  const webhookUrl = process.env.SMS_WEBHOOK_URL?.trim();
  const apiKey = process.env.SMS_API_KEY?.trim();
  if (!webhookUrl) return 'preview';

  try {
    const parsed = new URL(webhookUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return 'preview';
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    const resp = await fetch(parsed.toString(), {
      method: 'POST',
      headers,
      body: JSON.stringify({
        to: `+91${mobile}`,
        message: `Your GullyPass Captain login OTP is ${otp}. Valid for 5 minutes.`,
      }),
    });
    return resp.ok ? 'sms_gateway' : 'preview';
  } catch {
    return 'preview';
  }
}

function getEffectiveDateParityForSlot(startTimeMs: number): 'ODD' | 'EVEN' {
  const targetDate = new Date(startTimeMs);
  const now = new Date();
  const isToday =
    targetDate.getFullYear() === now.getFullYear() &&
    targetDate.getMonth() === now.getMonth() &&
    targetDate.getDate() === now.getDate();
  return isToday
    ? getEffectiveParity(store.parityOverride, now)
    : getCalendarParity(targetDate);
}

function requireAdmin(req: Request, res: Response): boolean {
  const token = extractBearerToken(req);
  if (!db.isAdminSessionValid(token)) {
    res.status(401).json({ error: 'Admin sign-in required.' });
    return false;
  }
  return true;
}

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));
  app.use((req: Request, res: Response, next) => {
    const origin = req.headers.origin;
    if (origin && ALLOWED_ORIGINS.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/stream', (req: Request, res: Response) => {
    expireStaleCheckIns();
    db.expireStaleBookings();
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    res.write(`event: state\ndata: ${JSON.stringify(buildSnapshot())}\n\n`);
    sseClients.add(res);
    req.on('close', () => sseClients.delete(res));
  });

  app.get('/api/state', (_req: Request, res: Response) => {
    expireStaleCheckIns();
    db.expireStaleBookings();
    res.json(buildSnapshot());
  });

  app.get('/api/lanes', (req: Request, res: Response) => {
    expireStaleCheckIns();
    const areaFilter = sanitizeText(req.query.area, 40);
    const snapshot = buildSnapshot();
    const filtered =
      areaFilter && areaFilter !== 'ALL'
        ? snapshot.lanes.filter((l) => l.area.toLowerCase() === areaFilter.toLowerCase())
        : snapshot.lanes;
    res.json({ effectiveParity: snapshot.effectiveParity, lanes: filtered });
  });

  // -------------------------------------------------------
  // ADMIN AUTH (One-time setup when env ADMIN_PASSCODE unset)
  // -------------------------------------------------------

  app.get('/api/admin/auth/status', (req: Request, res: Response) => {
    const envManaged = Boolean(process.env.ADMIN_PASSCODE?.trim());
    const configured = envManaged || db.hasClaimedAdminPassword();
    const authenticated = db.isAdminSessionValid(extractBearerToken(req));
    res.json({ configured, envManaged, authenticated });
  });

  app.post('/api/admin/auth/setup', (req: Request, res: Response) => {
    const passcode = sanitizeText(req.body?.passcode, 100);
    if (passcode.length < 6) {
      res.status(400).json({ error: 'Choose an admin passcode of at least 6 characters.' });
      return;
    }
    const result = db.setupAdminPassword(passcode);
    if (!result.ok) {
      res.status(409).json({ error: result.error });
      return;
    }
    res.status(201).json({ ok: true, token: result.token });
  });

  app.post('/api/admin/auth/login', (req: Request, res: Response) => {
    const passcode = sanitizeText(req.body?.passcode, 100);
    if (!passcode) {
      res.status(400).json({ error: 'Enter the admin passcode.' });
      return;
    }
    const result = db.verifyAdminPasscode(passcode);
    if (!result.ok) {
      res.status(401).json({ error: result.error });
      return;
    }
    res.json({ ok: true, token: result.token });
  });

  app.post('/api/admin/auth/logout', (req: Request, res: Response) => {
    db.revokeAdminSession(extractBearerToken(req));
    res.json({ ok: true });
  });

  // -------------------------------------------------------
  // DRIVER TIME-SLOT BOOKINGS & UNIQUE QR TOKENS
  // -------------------------------------------------------

  app.get('/api/bookings/availability', (req: Request, res: Response) => {
    const laneId = sanitizeText(req.query.laneId, 80);
    const vehicleType = req.query.vehicleType as VehicleType;
    const startTime = Number(req.query.startTime);
    const endTime = Number(req.query.endTime);

    const lane = store.lanes.find((l) => l.id === laneId);
    if (!lane || !VALID_VEHICLES.has(vehicleType)) {
      res.status(400).json({ error: 'Valid laneId and vehicleType are required.' });
      return;
    }
    if (!Number.isFinite(startTime) || !Number.isFinite(endTime) || endTime <= startTime) {
      res.status(400).json({ error: 'End time must be after start time.' });
      return;
    }

    const durationMinutes = Math.round((endTime - startTime) / 60000);
    const slotParity = getEffectiveDateParityForSlot(startTime);
    const isLegalForDate = isRuleLegalOnParity(lane.rule, slotParity);
    const capacity = vehicleType === '2W' ? lane.capacity2W : lane.capacity4W;
    const overlapping = db.countOverlappingBookings(lane.id, vehicleType, startTime, endTime);
    const freeSlots = isLegalForDate ? Math.max(0, capacity - overlapping) : 0;
    const amountInr = calculateBookingCharge(vehicleType, durationMinutes);

    res.json({
      ok: true,
      available: isLegalForDate && freeSlots > 0,
      isLegalForDate,
      slotParity,
      capacity,
      overlapping,
      freeSlots,
      durationMinutes,
      amountInr,
    });
  });

  app.post('/api/bookings', (req: Request, res: Response) => {
    const laneId = sanitizeText(req.body?.laneId, 80);
    const vehicleType = req.body?.vehicleType as VehicleType;
    const vehicleReg = normalizeVehicleReg(String(req.body?.vehicleReg ?? ''));
    const driverName = sanitizeText(req.body?.driverName, 80);
    const driverMobile = normalizeMobile(req.body?.driverMobile);
    const startTime = Number(req.body?.startTime);
    const endTime = Number(req.body?.endTime);

    const lane = store.lanes.find((l) => l.id === laneId);
    if (!lane) {
      res.status(404).json({ error: 'Selected parking lane was not found.' });
      return;
    }
    if (!VALID_VEHICLES.has(vehicleType)) {
      res.status(400).json({ error: 'Vehicle type must be 2W or 4W.' });
      return;
    }
    if (driverName.length < 2) {
      res.status(400).json({ error: 'Enter the driver full name.' });
      return;
    }
    if (!/^[6-9]\d{9}$/.test(driverMobile)) {
      res.status(400).json({ error: 'Enter a valid 10-digit mobile number.' });
      return;
    }
    if (vehicleReg.length < 5) {
      res.status(400).json({ error: 'Enter a valid vehicle registration number (e.g. MH-31-AB-1234).' });
      return;
    }

    const now = Date.now();
    if (!Number.isFinite(startTime) || !Number.isFinite(endTime) || endTime <= startTime) {
      res.status(400).json({ error: 'End time must be after start time.' });
      return;
    }
    if (startTime < now - 10 * 60 * 1000) {
      res.status(400).json({ error: 'Booking start time cannot be in the past.' });
      return;
    }
    const durationMinutes = Math.round((endTime - startTime) / 60000);
    if (durationMinutes < MIN_BOOKING_MINUTES || durationMinutes > MAX_BOOKING_MINUTES) {
      res.status(400).json({
        error: `Duration must be between ${MIN_BOOKING_MINUTES} minutes and ${MAX_BOOKING_MINUTES / 60} hours.`,
      });
      return;
    }

    const slotParity = getEffectiveDateParityForSlot(startTime);
    if (!isRuleLegalOnParity(lane.rule, slotParity)) {
      res.status(409).json({
        error: `${lane.name} is restricted on ${slotParity} dates under the Odd/Even rule.`,
      });
      return;
    }

    const unpaid = db.getUnpaidPenaltySummary(driverMobile, vehicleReg);
    if (unpaid.totalInr > 0) {
      res.status(402).json({
        error: `Please pay ₹${unpaid.totalInr} in pending expiry/overstay penalties (${unpaid.count} booking${unpaid.count === 1 ? '' : 's'}) before reserving a new slot.`,
        unpaidPenaltyInr: unpaid.totalInr,
      });
      return;
    }

    if (db.hasOverlappingVehicleBooking(lane.id, vehicleReg, startTime, endTime)) {
      res.status(409).json({
        error: `Vehicle ${vehicleReg} already has an overlapping reservation at ${lane.name}.`,
      });
      return;
    }

    const capacity = vehicleType === '2W' ? lane.capacity2W : lane.capacity4W;
    const overlapping = db.countOverlappingBookings(lane.id, vehicleType, startTime, endTime);
    if (overlapping >= capacity) {
      res.status(409).json({
        error: `All ${capacity} ${vehicleType} slots are reserved during this time window.`,
      });
      return;
    }

    const amountInr = calculateBookingCharge(vehicleType, durationMinutes);
    const { booking, qrToken } = db.createBooking({
      laneId: lane.id,
      laneName: lane.name,
      area: lane.area,
      vehicleType,
      vehicleReg,
      driverName,
      driverMobile,
      startTime,
      endTime,
      durationMinutes,
      amountInr,
    });

    appendEvent(
      'CHECKIN',
      `Reservation ${booking.id} confirmed at ${lane.name}`,
      `${vehicleReg} (${vehicleType}) · ${durationMinutes}m · ₹${amountInr}`,
      lane.id
    );
    saveStore();
    broadcastState();

    res.status(201).json({
      ok: true,
      booking,
      qrToken, // Returned once to the creating driver; server stores only SHA-256 hash
    });
  });

  // Safe owner-only status refresh using { id, qrToken } proofs
  app.post('/api/bookings/lookup', (req: Request, res: Response) => {
    const items = Array.isArray(req.body?.items) ? req.body.items.slice(0, 30) : [];
    const results = [];
    for (const item of items) {
      const id = sanitizeText(item?.id, 40);
      const token = extractQrToken(item?.qrToken);
      if (!id || !token) continue;
      const found = db.verifyBookingOwnershipByQr(id, token);
      if (found) results.push(found);
    }
    res.json({ ok: true, bookings: results });
  });

  app.post('/api/bookings/:id/arrive', (req: Request, res: Response) => {
    const id = sanitizeText(req.params.id, 40);
    const token = extractQrToken(req.body?.qrToken);
    const booking = db.verifyBookingOwnershipByQr(id, token);
    if (!booking) {
      res.status(404).json({ error: 'Booking not found or invalid verification token.' });
      return;
    }
    if (booking.status !== 'CONFIRMED') {
      res.status(409).json({ error: `Cannot mark arrival from status ${booking.status}.` });
      return;
    }
    const updated = db.updateBookingStatus(id, 'AWAITING_VERIFICATION');
    db.addAuditLog({
      actorRole: 'DRIVER',
      actorName: booking.driverName,
      action: 'DRIVER_ARRIVED',
      targetType: 'BOOKING',
      targetId: id,
      details: `${booking.vehicleReg} arrived at ${booking.laneName} — awaiting Captain QR scan`,
    });
    broadcastState();
    res.json({ ok: true, booking: updated });
  });

  app.post('/api/bookings/:id/cancel', (req: Request, res: Response) => {
    const id = sanitizeText(req.params.id, 40);
    const token = extractQrToken(req.body?.qrToken);
    const booking = db.verifyBookingOwnershipByQr(id, token);
    if (!booking) {
      res.status(404).json({ error: 'Booking not found or invalid verification token.' });
      return;
    }
    if (booking.status !== 'CONFIRMED' && booking.status !== 'AWAITING_VERIFICATION') {
      res.status(409).json({ error: `Cannot cancel booking in status ${booking.status}.` });
      return;
    }
    const updated = db.updateBookingStatus(id, 'CANCELLED');
    db.addAuditLog({
      actorRole: 'DRIVER',
      actorName: booking.driverName,
      action: 'BOOKING_CANCELLED',
      targetType: 'BOOKING',
      targetId: id,
      details: `${booking.vehicleReg} cancelled reservation at ${booking.laneName}`,
    });
    appendEvent('CHECKOUT', `Booking ${id} cancelled`, `${booking.laneName} slot released`, booking.laneId);
    saveStore();
    broadcastState();
    res.json({ ok: true, booking: updated });
  });

  app.post('/api/bookings/:id/complete', (req: Request, res: Response) => {
    const id = sanitizeText(req.params.id, 40);
    const qrToken = extractQrToken(req.body?.qrToken);
    const bearer = extractBearerToken(req);
    const captain = db.getCaptainBySessionToken(bearer);
    const isAdmin = db.isAdminSessionValid(bearer);

    let booking = qrToken ? db.verifyBookingOwnershipByQr(id, qrToken) : db.getBookingById(id);
    if (!booking) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }
    if (!qrToken && !isAdmin && (!captain || captain.assignedLaneId !== booking.laneId)) {
      res.status(403).json({ error: 'Not authorized to complete this booking.' });
      return;
    }
    if (booking.status !== 'APPROVED' && booking.status !== 'ACTIVE') {
      res.status(409).json({ error: `Booking must be APPROVED or ACTIVE to complete.` });
      return;
    }

    db.updateBookingStatus(id, 'COMPLETED');
    const updated = db.applyOverstayPenaltyIfDue(id);
    const penaltyApplied = Boolean(updated && updated.penaltyStatus === 'UNPAID' && updated.penaltyInr > 0);
    db.addAuditLog({
      actorRole: captain ? 'CAPTAIN' : isAdmin ? 'ADMIN' : 'DRIVER',
      actorId: captain?.id ?? null,
      actorName: captain?.fullName ?? (isAdmin ? 'Admin' : booking.driverName),
      action: penaltyApplied ? 'PARKING_COMPLETED_OVERSTAY' : 'PARKING_COMPLETED',
      targetType: 'BOOKING',
      targetId: id,
      details: penaltyApplied
        ? `${booking.vehicleReg} completed late (${updated!.overdueMinutes}m overdue) — ₹${updated!.penaltyInr} penalty applied`
        : `${booking.vehicleReg} completed parking at ${booking.laneName}`,
    });
    broadcastState();
    res.json({ ok: true, booking: updated, penaltyApplied });
  });

  app.post('/api/bookings/:id/pay-penalty', (req: Request, res: Response) => {
    const id = sanitizeText(req.params.id, 40);
    const qrToken = extractQrToken(req.body?.qrToken);
    const booking = db.verifyBookingOwnershipByQr(id, qrToken);
    if (!booking) {
      res.status(404).json({ error: 'Booking not found or invalid verification token.' });
      return;
    }
    if (booking.penaltyStatus !== 'UNPAID') {
      res.status(409).json({ error: 'No unpaid penalty on this booking.' });
      return;
    }
    const updated = db.payBookingPenalty(id);
    db.addAuditLog({
      actorRole: 'DRIVER',
      actorName: booking.driverName,
      action: 'PENALTY_PAID',
      targetType: 'BOOKING',
      targetId: id,
      details: `${booking.vehicleReg} paid ₹${booking.penaltyInr} expiry/overstay penalty`,
    });
    appendEvent(
      'CHECKOUT',
      `Penalty ₹${booking.penaltyInr} paid (${id})`,
      `${booking.vehicleReg} cleared overdue fee`,
      booking.laneId
    );
    saveStore();
    broadcastState();
    res.json({ ok: true, booking: updated });
  });

  // -------------------------------------------------------
  // CAPTAIN REGISTRATION, OTP AUTH & QR VERIFICATION
  // -------------------------------------------------------

  app.post('/api/captain/register', (req: Request, res: Response) => {
    const fullName = sanitizeText(req.body?.fullName, 80);
    const mobile = normalizeMobile(req.body?.mobile);
    const assignedLaneId = sanitizeText(req.body?.assignedLaneId, 80);
    const shift = req.body?.shift as CaptainShift;
    const idProofLast4 = sanitizeText(req.body?.idProofLast4, 10).replace(/\D/g, '');
    const address = sanitizeText(req.body?.address, 180);
    const emergencyContact = normalizeMobile(req.body?.emergencyContact);
    const upiOperator = req.body?.upiOperator as TelecomOperator;

    if (fullName.length < 3) {
      res.status(400).json({ error: 'Please enter the captain full name (min 3 characters).' });
      return;
    }
    if (!/^[6-9]\d{9}$/.test(mobile)) {
      res.status(400).json({ error: 'Enter a valid 10-digit Indian mobile number.' });
      return;
    }
    if (db.getCaptainByMobile(mobile)) {
      res.status(409).json({ error: 'This mobile number is already registered. Please switch to Login with OTP.' });
      return;
    }
    const lane = store.lanes.find((l) => l.id === assignedLaneId);
    if (!lane) {
      res.status(400).json({ error: 'Please select a valid assigned side lane.' });
      return;
    }
    if (!VALID_SHIFTS.has(shift)) {
      res.status(400).json({ error: 'Please select a valid shift timing.' });
      return;
    }
    if (idProofLast4.length !== 4) {
      res.status(400).json({ error: 'Enter the last 4 digits of ID proof for verification.' });
      return;
    }
    if (address.length < 5) {
      res.status(400).json({ error: 'Please enter a local residential or post address.' });
      return;
    }
    if (!/^[6-9]\d{9}$/.test(emergencyContact)) {
      res.status(400).json({ error: 'Enter a valid 10-digit emergency contact number.' });
      return;
    }
    if (!VALID_OPERATORS.has(upiOperator)) {
      res.status(400).json({ error: 'Please select a valid telecom operator.' });
      return;
    }

    const captain = db.registerCaptain({
      fullName,
      mobile,
      assignedLaneId: lane.id,
      assignedLaneName: lane.name,
      area: lane.area,
      idProofLast4,
      shift,
      address,
      emergencyContact,
      upiOperator,
    });

    db.addAuditLog({
      actorRole: 'CAPTAIN',
      actorId: captain.id,
      actorName: captain.fullName,
      action: 'CAPTAIN_REGISTERED',
      targetType: 'CAPTAIN',
      targetId: captain.id,
      details: `${captain.badgeId} registered for ${lane.name} (${lane.area})`,
    });

    appendEvent('REPORT', `New Lane Captain registered: ${captain.fullName}`, `${captain.badgeId} · ${lane.name}`, lane.id);
    saveStore();
    broadcastState();

    res.status(201).json({
      ok: true,
      captain: { ...captain, mobile: captain.maskedMobile },
      message: 'Registration saved. You can now sign in with your mobile number and OTP.',
    });
  });

  app.post('/api/captain/otp/send', async (req: Request, res: Response) => {
    const mobile = normalizeMobile(req.body?.mobile);
    if (!/^[6-9]\d{9}$/.test(mobile)) {
      res.status(400).json({ error: 'Enter a valid 10-digit Indian mobile number.' });
      return;
    }
    const captain = db.getCaptainByMobile(mobile);
    if (!captain) {
      res.status(404).json({
        error: 'This mobile number is not registered as a Lane Captain. Please register first.',
        notRegistered: true,
      });
      return;
    }
    if (!captain.isActive) {
      res.status(403).json({ error: 'This Captain account has been deactivated by Admin.' });
      return;
    }
    const result = db.createOtpChallenge(mobile);
    if (!result.ok) {
      res.status(429).json({ error: result.error, retryAfterSec: result.retryAfterSec });
      return;
    }
    const deliveryMode = await deliverSmsOtp(mobile, result.otp);
    res.json({
      ok: true,
      maskedMobile: captain.maskedMobile,
      expiresAt: result.expiresAt,
      deliveryMode,
      ...(deliveryMode === 'preview' ? { previewOtp: result.otp } : {}),
    });
  });

  app.post('/api/captain/otp/verify', (req: Request, res: Response) => {
    const mobile = normalizeMobile(req.body?.mobile);
    const otp = sanitizeText(req.body?.otp, 10).replace(/\D/g, '');
    if (!/^[6-9]\d{9}$/.test(mobile)) {
      res.status(400).json({ error: 'Enter a valid 10-digit mobile number.' });
      return;
    }
    if (otp.length !== 6) {
      res.status(400).json({ error: 'Enter the 6-digit OTP code.' });
      return;
    }
    const result = db.verifyOtpAndCreateSession(mobile, otp);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({
      ok: true,
      token: result.token,
      expiresAt: result.expiresAt,
      captain: { ...result.captain, mobile: result.captain.maskedMobile },
    });
  });

  // Pre-check registration status before sending Firebase Phone Auth SMS OTP
  app.get('/api/captain/mobile-check', (req: Request, res: Response) => {
    const mobile = normalizeMobile(req.query.mobile);
    if (!/^[6-9]\d{9}$/.test(mobile)) {
      res.status(400).json({ error: 'Enter a valid 10-digit Indian mobile number.' });
      return;
    }
    const captain = db.getCaptainByMobile(mobile);
    if (!captain) {
      res.json({ ok: true, registered: false, active: false });
      return;
    }
    res.json({ ok: true, registered: true, active: captain.isActive });
  });

  // Exchange verified Firebase Phone Auth ID token for a GullyPass Captain session
  app.post('/api/captain/auth/firebase', async (req: Request, res: Response) => {
    if (!firebaseAdminAuth) {
      res.status(503).json({ error: 'Firebase Auth verifier is not configured on this server.' });
      return;
    }
    const idToken = sanitizeText(req.body?.idToken, 4096);
    if (!idToken) {
      res.status(400).json({ error: 'Missing Firebase ID token.' });
      return;
    }
    try {
      const decoded = await firebaseAdminAuth.verifyIdToken(idToken);
      const phone = decoded.phone_number ?? '';
      const mobile = normalizeMobile(phone);
      if (!/^[6-9]\d{9}$/.test(mobile)) {
        res.status(400).json({ error: 'Firebase account does not contain a valid Indian mobile number.' });
        return;
      }
      const captain = db.getCaptainByMobile(mobile);
      if (!captain) {
        res.status(404).json({
          error: 'This verified mobile number is not registered as a Lane Captain. Please register first.',
          notRegistered: true,
        });
        return;
      }
      if (!captain.isActive) {
        res.status(403).json({ error: 'This Captain account has been deactivated by Admin.' });
        return;
      }
      const { token, expiresAt } = db.createSessionForCaptain(captain);
      db.addAuditLog({
        actorRole: 'CAPTAIN',
        actorId: captain.id,
        actorName: captain.fullName,
        action: 'CAPTAIN_LOGIN_FIREBASE_OTP',
        targetType: 'CAPTAIN',
        targetId: captain.id,
        details: `${captain.badgeId} verified phone via Firebase Auth OTP`,
      });
      res.json({
        ok: true,
        token,
        expiresAt,
        captain: { ...captain, mobile: captain.maskedMobile },
      });
    } catch (err) {
      res.status(401).json({
        error: 'Invalid or expired Firebase Phone Auth token.',
        detail: err instanceof Error ? err.message : undefined,
      });
    }
  });

  app.get('/api/captain/me', (req: Request, res: Response) => {
    const captain = db.getCaptainBySessionToken(extractBearerToken(req));
    if (!captain) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    res.json({ ok: true, captain: { ...captain, mobile: captain.maskedMobile } });
  });

  app.post('/api/captain/logout', (req: Request, res: Response) => {
    db.revokeSessionToken(extractBearerToken(req));
    res.json({ ok: true });
  });

  app.post('/api/captain/availability', (req: Request, res: Response) => {
    const captain = db.getCaptainBySessionToken(extractBearerToken(req));
    if (!captain) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const status = req.body?.availabilityStatus as CaptainAvailability;
    if (!VALID_AVAILABILITIES.has(status)) {
      res.status(400).json({ error: 'Invalid availability status.' });
      return;
    }
    const updated = db.updateCaptain(captain.id, { availabilityStatus: status });
    res.json({ ok: true, captain: updated ? { ...updated, mobile: updated.maskedMobile } : null });
  });

  app.get('/api/captain/bookings', (req: Request, res: Response) => {
    const captain = db.getCaptainBySessionToken(extractBearerToken(req));
    if (!captain) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    // Strictly scoped to the Captain's assigned parking lane
    const bookings = db.listBookingsByLane(captain.assignedLaneId, 100);
    res.json({ ok: true, assignedLaneId: captain.assignedLaneId, bookings });
  });

  // Step 1 of Captain QR scan: verify token safely against backend & lane assignment
  app.post('/api/captain/qr/verify', (req: Request, res: Response) => {
    const captain = db.getCaptainBySessionToken(extractBearerToken(req));
    if (!captain) {
      res.status(401).json({ error: 'Please sign in as a registered Lane Captain.' });
      return;
    }
    const qrToken = extractQrToken(req.body?.qrToken);
    if (!qrToken) {
      res.status(400).json({ error: 'Invalid or empty QR code.', code: 'INVALID_TOKEN' });
      return;
    }

    const booking = db.getBookingByQrToken(qrToken);
    if (!booking) {
      db.addAuditLog({
        actorRole: 'CAPTAIN',
        actorId: captain.id,
        actorName: captain.fullName,
        action: 'QR_INVALID',
        targetType: 'BOOKING',
        details: `Invalid/unrecognized QR token scanned by ${captain.badgeId}`,
      });
      res.status(404).json({ error: 'Invalid booking QR code. No reservation found.', code: 'INVALID_TOKEN' });
      return;
    }

    if (booking.laneId !== captain.assignedLaneId) {
      db.addAuditLog({
        actorRole: 'CAPTAIN',
        actorId: captain.id,
        actorName: captain.fullName,
        action: 'QR_WRONG_LANE',
        targetType: 'BOOKING',
        targetId: booking.id,
        details: `${captain.badgeId} (${captain.assignedLaneName}) scanned QR for ${booking.laneName}`,
      });
      res.status(403).json({
        error: `This booking is assigned to ${booking.laneName}, not your assigned lane (${captain.assignedLaneName}).`,
        code: 'WRONG_LANE',
        booking,
      });
      return;
    }

    const canApprove =
      booking.status === 'CONFIRMED' || booking.status === 'AWAITING_VERIFICATION';
    const warning =
      booking.status === 'APPROVED' || booking.status === 'ACTIVE' || booking.status === 'COMPLETED'
        ? booking.penaltyStatus === 'UNPAID'
          ? `Already used — UNPAID overstay penalty of ₹${booking.penaltyInr} (${booking.overdueMinutes}m late).`
          : 'This QR code has already been approved and cannot be used again.'
        : booking.status === 'EXPIRED'
          ? booking.penaltyStatus === 'UNPAID'
            ? `QR time expired (${booking.overdueMinutes}m late) — ₹${booking.penaltyInr} UNPAID penalty applied to driver.`
            : 'This booking has expired.'
          : booking.status === 'CANCELLED'
            ? 'This booking was cancelled by the driver.'
            : booking.status === 'REJECTED'
              ? 'This booking was already rejected.'
              : null;

    res.json({
      ok: true,
      canApprove,
      warning,
      booking,
    });
  });

  // Step 2: Approve QR booking (replay-safe, lane-restricted)
  app.post('/api/captain/qr/approve', (req: Request, res: Response) => {
    const captain = db.getCaptainBySessionToken(extractBearerToken(req));
    if (!captain) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const bookingId = sanitizeText(req.body?.bookingId, 40);
    const qrToken = extractQrToken(req.body?.qrToken);
    const booking = db.verifyBookingOwnershipByQr(bookingId, qrToken);
    if (!booking) {
      res.status(404).json({ error: 'Booking QR token mismatch or not found.' });
      return;
    }
    if (booking.laneId !== captain.assignedLaneId) {
      res.status(403).json({ error: 'You cannot approve bookings outside your assigned lane.' });
      return;
    }
    if (booking.status !== 'CONFIRMED' && booking.status !== 'AWAITING_VERIFICATION') {
      res.status(409).json({
        error: `Cannot approve booking in status ${booking.status}. Replay/duplicate approval blocked.`,
      });
      return;
    }

    const verifiedAt = Date.now();
    const updated = db.updateBookingStatus(booking.id, 'APPROVED', {
      verifiedByCaptainId: captain.id,
      verifiedByCaptainName: captain.fullName,
      verifiedAt,
    });

    db.insertParkingRecord({
      recordType: 'CHECKIN',
      laneId: booking.laneId,
      laneName: booking.laneName,
      area: booking.area,
      vehicleType: booking.vehicleType,
      captainId: captain.id,
      captainName: captain.fullName,
      note: `QR Approved · ${booking.vehicleReg} (${booking.id})`,
    });

    db.addAuditLog({
      actorRole: 'CAPTAIN',
      actorId: captain.id,
      actorName: captain.fullName,
      action: 'BOOKING_APPROVED',
      targetType: 'BOOKING',
      targetId: booking.id,
      details: `Approved ${booking.vehicleReg} at ${booking.laneName} (${captain.badgeId})`,
    });

    appendEvent(
      'CHECKIN',
      `QR Approved by ${captain.fullName}`,
      `${booking.vehicleReg} · ${booking.laneName} (${booking.id})`,
      booking.laneId
    );
    saveStore();
    broadcastState();
    res.json({ ok: true, booking: updated });
  });

  app.post('/api/captain/qr/start', (req: Request, res: Response) => {
    const captain = db.getCaptainBySessionToken(extractBearerToken(req));
    if (!captain) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const bookingId = sanitizeText(req.body?.bookingId, 40);
    const booking = db.getBookingById(bookingId);
    if (!booking || booking.laneId !== captain.assignedLaneId) {
      res.status(403).json({ error: 'Not authorized for this booking.' });
      return;
    }
    if (booking.status !== 'APPROVED') {
      res.status(409).json({ error: 'Only APPROVED bookings can move to ACTIVE parking.' });
      return;
    }
    const updated = db.updateBookingStatus(bookingId, 'ACTIVE');
    db.addAuditLog({
      actorRole: 'CAPTAIN',
      actorId: captain.id,
      actorName: captain.fullName,
      action: 'PARKING_STARTED',
      targetType: 'BOOKING',
      targetId: bookingId,
      details: `${booking.vehicleReg} parked and active at ${booking.laneName}`,
    });
    broadcastState();
    res.json({ ok: true, booking: updated });
  });

  app.post('/api/captain/qr/reject', (req: Request, res: Response) => {
    const captain = db.getCaptainBySessionToken(extractBearerToken(req));
    if (!captain) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const bookingId = sanitizeText(req.body?.bookingId, 40);
    const qrToken = extractQrToken(req.body?.qrToken);
    const reason = sanitizeText(req.body?.reason, 140) || 'Rejected by Lane Captain during verification';
    const booking = db.verifyBookingOwnershipByQr(bookingId, qrToken);
    if (!booking) {
      res.status(404).json({ error: 'Booking QR token mismatch or not found.' });
      return;
    }
    if (booking.laneId !== captain.assignedLaneId) {
      res.status(403).json({ error: 'You cannot reject bookings outside your assigned lane.' });
      return;
    }
    if (booking.status !== 'CONFIRMED' && booking.status !== 'AWAITING_VERIFICATION') {
      res.status(409).json({ error: `Cannot reject booking in status ${booking.status}.` });
      return;
    }

    const updated = db.updateBookingStatus(booking.id, 'REJECTED', {
      verifiedByCaptainId: captain.id,
      verifiedByCaptainName: captain.fullName,
      verifiedAt: Date.now(),
      rejectionReason: reason,
    });

    db.addAuditLog({
      actorRole: 'CAPTAIN',
      actorId: captain.id,
      actorName: captain.fullName,
      action: 'BOOKING_REJECTED',
      targetType: 'BOOKING',
      targetId: booking.id,
      details: `Rejected ${booking.vehicleReg}: ${reason}`,
    });
    broadcastState();
    res.json({ ok: true, booking: updated });
  });

  // -------------------------------------------------------
  // ADMIN MANAGEMENT (Protected by Admin Bearer RBAC)
  // -------------------------------------------------------

  app.get('/api/admin/captains', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    const captains = db.listCaptains().map((c) => ({
      ...c,
      mobile: c.maskedMobile,
      emergencyContact: `XXXXXX${c.emergencyContact.slice(-4)}`,
    }));
    res.json({ ok: true, captains });
  });

  app.post('/api/admin/captains', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    const fullName = sanitizeText(req.body?.fullName, 80);
    const mobile = normalizeMobile(req.body?.mobile);
    const assignedLaneId = sanitizeText(req.body?.assignedLaneId, 80);
    const shift = req.body?.shift as CaptainShift;
    const idProofLast4 = sanitizeText(req.body?.idProofLast4, 10).replace(/\D/g, '');
    const address = sanitizeText(req.body?.address, 180);
    const emergencyContact = normalizeMobile(req.body?.emergencyContact);
    const upiOperator = req.body?.upiOperator as TelecomOperator;

    if (fullName.length < 3 || !/^[6-9]\d{9}$/.test(mobile) || idProofLast4.length !== 4 || !/^[6-9]\d{9}$/.test(emergencyContact)) {
      res.status(400).json({ error: 'Please complete all required Captain fields accurately.' });
      return;
    }
    if (db.getCaptainByMobile(mobile)) {
      res.status(409).json({ error: 'A Captain with this mobile number already exists.' });
      return;
    }
    const lane = store.lanes.find((l) => l.id === assignedLaneId);
    if (!lane || !VALID_SHIFTS.has(shift) || !VALID_OPERATORS.has(upiOperator)) {
      res.status(400).json({ error: 'Invalid lane, shift, or telecom operator.' });
      return;
    }

    const captain = db.registerCaptain({
      fullName,
      mobile,
      assignedLaneId: lane.id,
      assignedLaneName: lane.name,
      area: lane.area,
      idProofLast4,
      shift,
      address: address || `${lane.area}, Nagpur`,
      emergencyContact,
      upiOperator,
    });
    db.addAuditLog({
      actorRole: 'ADMIN',
      actorName: 'Admin',
      action: 'CAPTAIN_CREATED',
      targetType: 'CAPTAIN',
      targetId: captain.id,
      details: `Added ${captain.fullName} (${captain.badgeId}) assigned to ${lane.name}`,
    });
    broadcastState();
    res.status(201).json({ ok: true, captain: { ...captain, mobile: captain.maskedMobile } });
  });

  app.patch('/api/admin/captains/:id', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    const id = sanitizeText(req.params.id, 60);
    const existing = db.getCaptainById(id);
    if (!existing) {
      res.status(404).json({ error: 'Captain not found.' });
      return;
    }

    const patch: Parameters<typeof db.updateCaptain>[1] = {};
    const changes: string[] = [];

    if (req.body?.fullName !== undefined) {
      const fn = sanitizeText(req.body.fullName, 80);
      if (fn.length >= 3) {
        patch.fullName = fn;
        if (fn !== existing.fullName) changes.push(`name→${fn}`);
      }
    }
    if (req.body?.assignedLaneId !== undefined) {
      const lane = store.lanes.find((l) => l.id === sanitizeText(req.body.assignedLaneId, 80));
      if (lane) {
        patch.assignedLaneId = lane.id;
        patch.assignedLaneName = lane.name;
        patch.area = lane.area;
        if (lane.id !== existing.assignedLaneId) changes.push(`lane→${lane.name}`);
      }
    }
    if (req.body?.shift !== undefined && VALID_SHIFTS.has(req.body.shift)) {
      patch.shift = req.body.shift;
      if (req.body.shift !== existing.shift) changes.push(`shift→${req.body.shift}`);
    }
    if (req.body?.address !== undefined) {
      patch.address = sanitizeText(req.body.address, 180);
    }
    if (req.body?.upiOperator !== undefined && VALID_OPERATORS.has(req.body.upiOperator)) {
      patch.upiOperator = req.body.upiOperator;
    }
    if (req.body?.isActive !== undefined) {
      patch.isActive = Boolean(req.body.isActive);
      if (patch.isActive !== existing.isActive) {
        changes.push(patch.isActive ? 'activated' : 'deactivated');
      }
    }
    if (req.body?.availabilityStatus !== undefined && VALID_AVAILABILITIES.has(req.body.availabilityStatus)) {
      patch.availabilityStatus = req.body.availabilityStatus;
    }

    const updated = db.updateCaptain(id, patch);
    if (updated) {
      db.addAuditLog({
        actorRole: 'ADMIN',
        actorName: 'Admin',
        action:
          patch.isActive === false
            ? 'CAPTAIN_DEACTIVATED'
            : patch.isActive === true && !existing.isActive
              ? 'CAPTAIN_ACTIVATED'
              : patch.assignedLaneId && patch.assignedLaneId !== existing.assignedLaneId
                ? 'CAPTAIN_REASSIGNED'
                : 'CAPTAIN_UPDATED',
        targetType: 'CAPTAIN',
        targetId: id,
        details: `${updated.fullName} (${updated.badgeId}): ${changes.join(', ') || 'profile updated'}`,
      });
    }
    broadcastState();
    res.json({ ok: true, captain: updated ? { ...updated, mobile: updated.maskedMobile } : null });
  });

  app.get('/api/admin/bookings', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    res.json({ ok: true, bookings: db.listAllBookings(150) });
  });

  app.post('/api/admin/bookings/:id/waive-penalty', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    const id = sanitizeText(req.params.id, 40);
    const updated = db.waiveBookingPenalty(id);
    if (!updated) {
      res.status(404).json({ error: 'Booking not found or no unpaid penalty to waive.' });
      return;
    }
    db.addAuditLog({
      actorRole: 'ADMIN',
      actorName: 'Admin',
      action: 'PENALTY_WAIVED',
      targetType: 'BOOKING',
      targetId: id,
      details: `Waived ₹${updated.penaltyInr} penalty on ${updated.vehicleReg}`,
    });
    broadcastState();
    res.json({ ok: true, booking: updated });
  });

  app.post('/api/admin/bookings/:id/simulate-expiry', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    const id = sanitizeText(req.params.id, 40);
    const overdueMinutes = Math.max(6, Math.min(240, Number(req.body?.overdueMinutes) || 18));
    const updated = db.forceExpireBookingForAdmin(id, overdueMinutes);
    if (!updated) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }
    db.addAuditLog({
      actorRole: 'ADMIN',
      actorName: 'Admin',
      action: 'PENALTY_SIMULATED_EXPIRY',
      targetType: 'BOOKING',
      targetId: id,
      details: `Simulated ${updated.overdueMinutes}m overdue expiry on ${updated.vehicleReg} — ₹${updated.penaltyInr} penalty applied`,
    });
    appendEvent(
      'CHECKOUT',
      `QR expired (${id}) · ₹${updated.penaltyInr} penalty`,
      `${updated.vehicleReg} overdue by ${updated.overdueMinutes}m`,
      updated.laneId
    );
    saveStore();
    broadcastState();
    res.json({ ok: true, booking: updated });
  });

  app.get('/api/admin/audit-logs', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    res.json({ ok: true, logs: db.listAuditLogs(150) });
  });

  app.get('/api/parking-records', (req: Request, res: Response) => {
    const bearer = extractBearerToken(req);
    const captain = db.getCaptainBySessionToken(bearer);
    const isAdmin = db.isAdminSessionValid(bearer);
    if (!captain && !isAdmin) {
      res.status(401).json({ error: 'Captain or Admin sign-in required.' });
      return;
    }
    const limitParam = Number(req.query.limit ?? 100);
    const all = db.listRecentParkingRecords(Number.isFinite(limitParam) ? limitParam : 100);
    // Captains only see records from their assigned lane
    const records = isAdmin ? all : all.filter((r) => r.laneId === captain!.assignedLaneId);
    res.json({ ok: true, retentionDays: PARKING_RETENTION_DAYS, records });
  });

  // -------------------------------------------------------
  // CORE LANE OPERATIONS (RBAC Enforced)
  // -------------------------------------------------------

  app.post('/api/report', (req: Request, res: Response) => {
    expireStaleCheckIns();
    const captain = db.getCaptainBySessionToken(extractBearerToken(req));
    if (!captain) {
      res.status(401).json({ error: 'Please sign in as a registered Lane Captain via mobile OTP before reporting.' });
      return;
    }
    const laneId = sanitizeText(req.body?.laneId, 80);
    const status = req.body?.status as CaptainReportStatus;
    const note = sanitizeText(req.body?.note, 140);

    if (!laneId || !VALID_REPORT_STATUSES.has(status)) {
      res.status(400).json({ error: 'Valid laneId and status (EMPTY, HALF, FULL) are required.' });
      return;
    }
    // Enforce assigned lane boundary
    if (laneId !== captain.assignedLaneId) {
      res.status(403).json({
        error: `Access restricted: you can only report status for your assigned lane (${captain.assignedLaneName}).`,
      });
      return;
    }

    const lane = store.lanes.find((l) => l.id === laneId);
    if (!lane) {
      res.status(404).json({ error: 'Lane not found.' });
      return;
    }

    lane.captainStatus = status;
    lane.lastReportedAt = Date.now();
    lane.lastCaptainNote = note || undefined;
    store.weeklyUpdateCount += 1;

    db.insertParkingRecord({
      recordType: 'REPORT',
      laneId: lane.id,
      laneName: lane.name,
      area: lane.area,
      status,
      captainId: captain.id,
      captainName: captain.fullName,
      note: note || null,
    });
    db.addAuditLog({
      actorRole: 'CAPTAIN',
      actorId: captain.id,
      actorName: captain.fullName,
      action: 'LANE_REPORTED',
      targetType: 'LANE',
      targetId: lane.id,
      details: `Marked ${lane.name} as ${status}${note ? ` (${note})` : ''}`,
    });

    appendEvent(
      'REPORT',
      `${captain.fullName} marked ${lane.name} as ${status}`,
      note ? `${lane.area} · ${note}` : `${lane.area} · ${captain.badgeId}`,
      lane.id
    );
    saveStore();
    const snapshot = buildSnapshot();
    broadcastState();
    res.json({ ok: true, state: snapshot });
  });

  app.post('/api/checkin', (req: Request, res: Response) => {
    expireStaleCheckIns();
    const laneId = sanitizeText(req.body?.laneId, 80);
    const vehicleType = req.body?.vehicleType as VehicleType;
    const driverLabel = sanitizeText(req.body?.driverLabel, 40) || `Driver ${vehicleType}`;

    if (!laneId || !VALID_VEHICLES.has(vehicleType)) {
      res.status(400).json({ error: 'Valid laneId and vehicleType (2W or 4W) are required.' });
      return;
    }
    const snapshotBefore = buildSnapshot();
    const computedLane = snapshotBefore.lanes.find((l) => l.id === laneId);
    if (!computedLane) {
      res.status(404).json({ error: 'Lane not found.' });
      return;
    }
    if (!computedLane.isLegalToday) {
      res.status(409).json({
        error: `${computedLane.name} is closed today due to the ${snapshotBefore.effectiveParity} Day rule.`,
      });
      return;
    }
    const availableSpots = vehicleType === '2W' ? computedLane.free2W : computedLane.free4W;
    if (availableSpots <= 0) {
      res.status(409).json({ error: `No free ${vehicleType} spots remaining at ${computedLane.name}.` });
      return;
    }

    const nowMs = Date.now();
    const checkIn: ActiveCheckIn = {
      id: `chk-${nowMs}-${Math.random().toString(36).slice(2, 7)}`,
      laneId: computedLane.id,
      laneName: computedLane.name,
      vehicleType,
      driverLabel,
      createdAt: nowMs,
      expiresAt: nowMs + CHECKIN_DURATION_MS,
    };
    store.checkIns = [checkIn, ...store.checkIns];
    db.insertParkingRecord({
      recordType: 'CHECKIN',
      laneId: computedLane.id,
      laneName: computedLane.name,
      area: computedLane.area,
      vehicleType,
      note: `${driverLabel} · 60m pass`,
      createdAt: nowMs,
    });
    appendEvent(
      'CHECKIN',
      `Driver checked in at ${computedLane.name}`,
      `${vehicleType} · ${computedLane.area} · Auto-expires in 60m`,
      computedLane.id
    );
    saveStore();
    const snapshot = buildSnapshot();
    broadcastState();
    res.json({ ok: true, checkIn, state: snapshot });
  });

  app.post('/api/checkout', (req: Request, res: Response) => {
    expireStaleCheckIns();
    const checkInId = sanitizeText(req.body?.checkInId, 80);
    if (!checkInId) {
      res.status(400).json({ error: 'checkInId is required.' });
      return;
    }
    const existing = store.checkIns.find((c) => c.id === checkInId);
    if (!existing) {
      res.status(404).json({ error: 'Active check-in not found or already expired.' });
      return;
    }
    const lane = store.lanes.find((l) => l.id === existing.laneId);
    store.checkIns = store.checkIns.filter((c) => c.id !== checkInId);
    if (lane) {
      db.insertParkingRecord({
        recordType: 'CHECKOUT',
        laneId: lane.id,
        laneName: lane.name,
        area: lane.area,
        vehicleType: existing.vehicleType,
        note: 'Manual checkout released spot',
      });
    }
    appendEvent(
      'CHECKOUT',
      `Driver checked out from ${existing.laneName}`,
      `${existing.vehicleType} spot released immediately`,
      existing.laneId
    );
    saveStore();
    const snapshot = buildSnapshot();
    broadcastState();
    res.json({ ok: true, state: snapshot });
  });

  app.post('/api/admin/parity', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    expireStaleCheckIns();
    const override = req.body?.override as ParityOverride;
    if (!VALID_OVERRIDES.has(override)) {
      res.status(400).json({ error: 'override must be AUTO, ODD, or EVEN.' });
      return;
    }
    store.parityOverride = override;
    const effective = getEffectiveParity(override);
    db.addAuditLog({
      actorRole: 'ADMIN',
      actorName: 'Admin',
      action: 'PARITY_CHANGED',
      targetType: 'SYSTEM',
      details: `Day rule changed to ${override} (effective ${effective} Day)`,
    });
    appendEvent(
      'PARITY',
      `Traffic control set day rule to ${override === 'AUTO' ? `AUTO (${effective})` : `${override} DAY`}`,
      `All lanes recalculated across Driver, Captain, and Admin views`
    );
    saveStore();
    const snapshot = buildSnapshot();
    broadcastState();
    res.json({ ok: true, state: snapshot });
  });

  app.post('/api/admin/claim', (req: Request, res: Response) => {
    const captain = db.getCaptainBySessionToken(extractBearerToken(req));
    if (!captain) {
      res.status(401).json({ error: 'Please sign in as a registered Lane Captain to claim rewards.' });
      return;
    }
    const rawPhone = normalizeMobile(req.body?.phone);
    const operator = sanitizeText(req.body?.operator, 20) || captain.upiOperator;
    if (rawPhone.length !== 10) {
      res.status(400).json({ error: 'Valid 10-digit mobile number is required.' });
      return;
    }
    const claim = {
      id: `claim-${Date.now()}`,
      phone: rawPhone,
      operator,
      amount: store.rewardAmount,
      claimedAt: Date.now(),
    };
    store.claims = [claim, ...store.claims];
    appendEvent('REPORT', `${captain.fullName} queued reward (${operator})`, `₹${store.rewardAmount} recharge request recorded`);
    saveStore();
    const snapshot = buildSnapshot();
    broadcastState();
    res.json({ ok: true, claim, state: snapshot });
  });

  app.post('/api/admin/reset', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    store = createInitialStore();
    db.addAuditLog({
      actorRole: 'ADMIN',
      actorName: 'Admin',
      action: 'DEMO_RESET',
      targetType: 'SYSTEM',
      details: 'Reset lane baseline state (SQLite captains, bookings, and audit logs preserved)',
    });
    appendEvent('RESET', 'Demo state reset to Nagpur baseline', '8 side lanes refreshed');
    saveStore();
    const snapshot = buildSnapshot();
    broadcastState();
    res.json({ ok: true, state: snapshot });
  });

  app.post('/api/whatsapp', (req: Request, res: Response) => {
    expireStaleCheckIns();
    const body = (req.body ?? {}) as Partial<WhatsAppRequest>;
    const message = sanitizeText(body.message, 200).toUpperCase();
    const vehicleType: VehicleType = VALID_VEHICLES.has(body.vehicleType as VehicleType)
      ? (body.vehicleType as VehicleType)
      : message.includes('4W') || message.includes('CAR')
        ? '4W'
        : '2W';
    const defaultCenter = AREA_CENTERS.Sitabuldi.center;
    const lat = typeof body.lat === 'number' && Number.isFinite(body.lat) ? body.lat : defaultCenter[0];
    const lng = typeof body.lng === 'number' && Number.isFinite(body.lng) ? body.lng : defaultCenter[1];
    const snapshot = buildSnapshot();

    if (!message || (!message.includes('PARK') && !message.includes('HELP') && !message.includes('SPOT'))) {
      const helpResp: WhatsAppResponse = {
        ok: true,
        reply: 'GullyPass Nagpur: Reply "PARK 2W" or "PARK 4W" (optionally share location) to get the nearest legal side lane right now.',
        effectiveParity: snapshot.effectiveParity,
        vehicleType,
        lane: null,
      };
      res.json(helpResp);
      return;
    }

    const best = recommendBestLane(snapshot.lanes, vehicleType, 'ALL', lat, lng);
    if (!best) {
      res.json({
        ok: true,
        reply: `No open legal ${vehicleType} lanes found right now on ${snapshot.effectiveParity} Day.`,
        effectiveParity: snapshot.effectiveParity,
        vehicleType,
        lane: null,
      });
      return;
    }
    const freeSpots = vehicleType === '2W' ? best.free2W : best.free4W;
    const distanceMeters = haversineDistanceMeters(lat, lng, best.center[0], best.center[1]);
    const reply = [
      `GullyPass · ${snapshot.effectiveParity} Day Legal`,
      `Nearest ${vehicleType} lane: ${best.name} (${best.area})`,
      `Open spots: ${freeSpots} FREE · Walk: ${best.walkMinutes} min (${distanceMeters}m)`,
      `Status: ${best.status} · Confidence: ${best.confidence}%`,
      `Directions: ${best.googleMapsUrl}`,
    ].join('\n');

    appendEvent('WHATSAPP', `WhatsApp lookup matched ${best.name}`, `${vehicleType} · ${distanceMeters}m away · ${freeSpots} free`, best.id);
    saveStore();
    broadcastState();

    res.json({
      ok: true,
      reply,
      effectiveParity: snapshot.effectiveParity,
      vehicleType,
      lane: {
        id: best.id,
        name: best.name,
        area: best.area,
        freeSpots,
        walkMinutes: best.walkMinutes,
        distanceMeters,
        status: best.status,
        confidence: best.confidence,
        googleMapsUrl: best.googleMapsUrl,
      },
    });
  });

  if (isProduction) {
    const distPath = path.resolve(PROJECT_ROOT, 'client/dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get(/.*/, (_req: Request, res: Response) => {
        res.sendFile(path.resolve(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`GullyPass API server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start GullyPass server:', err);
  process.exit(1);
});
