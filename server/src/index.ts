import crypto from 'node:crypto';
import dotenv from 'dotenv';
import express from 'express';
import type { Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  ActiveCheckIn,
  AreaId,
  CaptainAvailability,
  CaptainProfile,
  CaptainReportStatus,
  CaptainShift,
  ComputedLane,
  IntentSource,
  EventCategory,
  FeeType,
  ParityOverride,
  ParityDay,
  ParkingRule,
  PersistedStore,
  SeedLane,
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
  nearbyAlternatives,
  vehicleDemand,
} from '../../shared/occupancy.ts';
import {
  calculateBookingCharge,
  MAX_BOOKING_MINUTES,
  MIN_BOOKING_MINUTES,
  normalizeVehicleReg,
} from '../../shared/bookings.ts';
import { createInitialStore } from '../../shared/seedData.ts';
import {
  buildGeminiVoiceTrainingPrompt,
  parseWebsiteVoiceCommand,
  pickBestVoiceTranscript,
  type VoiceLocaleTarget,
} from '../../shared/voiceCommands.ts';
import { GullyPassDB, ParkingConflict } from './db.ts';
import { adminPasscode, captainOtpMode, demoAdminPasscode, requestDeviceId, requestIp, requiresEnvPasscode } from './auth.ts';
import { parseMultipartPhoto } from './multipart.ts';
import { getSupabaseEnv, isSupabaseConfigured } from './supabase.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '../..');
dotenv.config({ quiet: true, path: path.resolve(PROJECT_ROOT, '.env') });
dotenv.config({ quiet: true, path: path.resolve(__dirname, '../.env') });
const PORT = Number(process.env.PORT ?? 3000);
const isProduction = process.env.NODE_ENV === 'production';
const ALLOWED_ORIGINS = new Set(
  (process.env.CLIENT_ORIGIN ?? 'http://localhost:5173,http://127.0.0.1:5173')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)
);

let cachedFirebaseProjectId: string | null = null;
try {
  const fbConfigPath = path.resolve(PROJECT_ROOT, 'firebase-applet-config.json');
  if (fs.existsSync(fbConfigPath)) {
    const fbConfig = JSON.parse(fs.readFileSync(fbConfigPath, 'utf-8')) as { projectId?: string };
    if (fbConfig.projectId && fbConfig.projectId !== 'remixed-project-id') {
      cachedFirebaseProjectId = fbConfig.projectId;
    }
  }
} catch (err) {
  console.warn('[Firebase] Config unavailable:', err instanceof Error ? err.message : String(err));
}

async function verifyFirebaseIdToken(idToken: string): Promise<{ phone_number?: string }> {
  if (!cachedFirebaseProjectId) {
    throw new Error('Firebase Auth verifier is not configured on this server.');
  }
  try {
    const { getApp, getApps, initializeApp } = await import('firebase-admin/app');
    const { getAuth } = await import('firebase-admin/auth');
    const fbApp = getApps().length ? getApp() : initializeApp({ projectId: cachedFirebaseProjectId });
    const decoded = await getAuth(fbApp).verifyIdToken(idToken);
    return { phone_number: decoded.phone_number };
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code !== 'ERR_REQUIRE_ESM') {
      throw err;
    }
    const { createRemoteJWKSet, jwtVerify } = await import('jose');
    const jwks = createRemoteJWKSet(
      new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com')
    );
    const { payload } = await jwtVerify(idToken, jwks, {
      issuer: `https://securetoken.google.com/${cachedFirebaseProjectId}`,
      audience: cachedFirebaseProjectId,
    });
    return {
      phone_number: typeof payload.phone_number === 'string' ? payload.phone_number : undefined,
    };
  }
}

// Persisted live state & operational records live in Supabase Postgres (via GullyPassDB).
let store: PersistedStore = createInitialStore();
let db: GullyPassDB;
let lastStoreSyncMs = 0;
const isVercel = Boolean(process.env.VERCEL);
const checkoutCookieOptions = {
  path: '/api/checkout',
  httpOnly: true,
  sameSite: 'strict',
  secure: isProduction || isVercel,
} as const;

async function refreshStoreIfNeeded(force: boolean = false): Promise<void> {
  if (!db) return;
  const now = Date.now();
  if (force || isVercel || now - lastStoreSyncMs > 5000) {
    store = await db.loadPersistedStore();
    lastStoreSyncMs = now;
  }
}

type AsyncRouteHandler = (req: Request, res: Response) => Promise<void>;
function asyncRoute(handler: AsyncRouteHandler) {
  return (req: Request, res: Response, next: express.NextFunction): void => {
    Promise.resolve(handler(req, res)).catch(next);
  };
}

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
const VALID_FEE_TYPES = new Set<FeeType>(['free', 'paid', 'reservable']);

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

async function appendEvent(
  category: EventCategory,
  title: string,
  detail: string,
  laneId?: string
): Promise<SystemEvent> {
  const event: SystemEvent = {
    id: `evt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    category,
    title,
    detail,
    laneId,
    timestamp: Date.now(),
  };
  await db.insertSystemEvent(event);
  store.events = [event, ...store.events].slice(0, 80);
  return event;
}

async function expireStaleCheckIns(nowMs: number = Date.now()): Promise<number> {
  const active: ActiveCheckIn[] = [];
  const expiredIds: string[] = [];

  for (const item of store.checkIns) {
    if (item.expiresAt <= nowMs) {
      expiredIds.push(item.id);
      const lane = store.lanes.find((l) => l.id === item.laneId);
      if (lane) {
        await db.insertParkingRecord({
          recordType: 'AUTO_EXPIRE',
          laneId: lane.id,
          laneName: lane.name,
          area: lane.area,
          vehicleType: item.vehicleType,
          note: 'Auto-released after 60m pass expiry',
          createdAt: nowMs,
        });
      }
      await appendEvent(
        'AUTO_EXPIRE',
        `Auto-released expired pass at ${item.laneName}`,
        `${item.vehicleType} · 60m timer elapsed`,
        item.laneId
      );
    } else {
      active.push(item);
    }
  }

  if (expiredIds.length > 0) {
    await db.deleteCheckInsByIds(expiredIds);
    store.checkIns = active;
  }
  return expiredIds.length;
}

function publicClaim({ id, operator, amount, claimedAt }: PersistedStore['claims'][number]) {
  // Older claims accepted arbitrary operator text.
  return { id, operator: VALID_OPERATORS.has(operator as TelecomOperator) ? operator : '', amount, claimedAt };
}

async function buildSnapshot(nowMs: number = Date.now()): Promise<ServerStateSnapshot> {
  const calendarParity = getCalendarParity(new Date(nowMs));
  const effectiveParity = getEffectiveParity(store.parityOverride, new Date(nowMs));
  const [bookings, demand] = await Promise.all([db.listActiveBookings(nowMs), db.laneDemand()]);

  const computedLanes = store.lanes.map((lane) => {
    const laneCheckIns = store.checkIns.filter((c) => c.laneId === lane.id && c.expiresAt > nowMs);
    const laneBookings = bookings.filter((b) => b.laneId === lane.id);
    return computeLaneState(lane, laneCheckIns, effectiveParity, nowMs, laneBookings, demand.get(lane.id));
  });

  const kpis = computeDashboardKPIs(computedLanes, store.checkIns);

  return {
    serverTime: nowMs,
    captainOtpMode: captainOtpMode(),
    calendarParity,
    parityOverride: store.parityOverride,
    effectiveParity,
    lanes: computedLanes,
    checkIns: store.checkIns.map(({ id, laneId, laneName, vehicleType, createdAt, expiresAt }) => ({
      id, laneId, laneName, vehicleType, createdAt, expiresAt,
    })),
    events: store.events,
    kpis,
    weeklyUpdateCount: store.weeklyUpdateCount,
    weeklyTarget: store.weeklyTarget,
    rewardAmount: store.rewardAmount,
    claims: store.claims.map(publicClaim),
  };
}

const sseClients = new Set<Response>();

async function broadcastState(): Promise<void> {
  if (sseClients.size === 0) return;
  const payload = JSON.stringify(await buildSnapshot());
  for (const client of sseClients) {
    try {
      client.write(`event: state\ndata: ${payload}\n\n`);
    } catch {
      sseClients.delete(client);
    }
  }
}

const sweepInterval = !isVercel
  ? setInterval(() => {
      if (!db) return;
      void (async () => {
        try {
          const expiredCheckIns = await expireStaleCheckIns(Date.now());
          const expiredBookings = await db.expireStaleBookings(Date.now());
          const expiredIntents = await db.expireIntents();
          await db.purgeExpiredRecords(Date.now());
          if (expiredCheckIns > 0 || expiredBookings > 0 || expiredIntents > 0) {
            await broadcastState();
          }
        } catch (err) {
          console.error('[Sweep] Failed:', err instanceof Error ? err.message : String(err));
        }
      })();
    }, 30000)
  : null;
sweepInterval?.unref?.();

const pingInterval = !isVercel
  ? setInterval(() => {
      for (const client of sseClients) {
        try {
          client.write(': ping\n\n');
        } catch {
          sseClients.delete(client);
        }
      }
    }, 25000)
  : null;
pingInterval?.unref?.();

async function deliverSmsOtp(mobile: string, otp: string): Promise<boolean> {
  try {
    const url = new URL(process.env.SMS_WEBHOOK_URL?.trim() ?? '');
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
    const apiKey = process.env.SMS_API_KEY?.trim();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    const resp = await fetch(url, {
      method: 'POST',
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify({
        to: `+91${mobile}`,
        message: `Your GullyPass Captain login OTP is ${otp}. Valid for 5 minutes.`,
      }),
    });
    if (!resp.ok) return false;
    if (resp.headers.get('content-type')?.includes('application/json') && resp.status !== 204) {
      const result = await resp.json() as { success?: boolean; ok?: boolean; error?: unknown } | null;
      if (result?.success === false || result?.ok === false || result?.error) return false;
    }
    return true;
  } catch {
    return false;
  }
}

function tooManyAttempts(res: Response, retryAfterSec: number): void {
  res.set('Retry-After', String(retryAfterSec)).status(429).json({
    code: 'RATE_LIMITED',
    error: `Too many attempts. Try again in ${retryAfterSec} seconds.`,
    retryAfterSec,
  });
}

async function allowAuthAttempt(
  req: Request, res: Response, action: 'admin' | 'otp-send' | 'otp-verify' | 'firebase', mobile?: string
): Promise<boolean> {
  const ipLimit = { admin: 5, 'otp-send': 15, 'otp-verify': 30, firebase: 30 }[action];
  let wait = await db.consumeAuthAttempt(`${action}:ip:${requestIp(req)}`, ipLimit);
  const deviceId = requestDeviceId(req);
  if (!wait && deviceId && (action === 'otp-send' || action === 'firebase')) {
    wait = await db.consumeAuthAttempt(`${action}:device:${deviceId}`, 10);
  }
  if (!wait && mobile && /^[6-9]\d{9}$/.test(mobile)) {
    wait = await db.consumeAuthAttempt(`${action}:mobile:${mobile}`, action === 'otp-send' ? 5 : 10);
  }
  if (wait) tooManyAttempts(res, wait);
  return !wait;
}

async function allowPublicPost(
  req: Request,
  res: Response,
  action: 'checkin' | 'bookings' | 'whatsapp' | 'intent'
): Promise<boolean> {
  const ipLimit = { checkin: 20, bookings: 15, whatsapp: 30, intent: 120 }[action];
  const deviceLimit = { checkin: 15, bookings: 10, whatsapp: 20, intent: 30 }[action];
  let wait = await db.consumeAuthAttempt(`pub:${action}:ip:${requestIp(req)}`, ipLimit);
  const deviceId = requestDeviceId(req);
  if (!wait && deviceId) {
    wait = await db.consumeAuthAttempt(`pub:${action}:device:${deviceId}`, deviceLimit);
  }
  if (wait) tooManyAttempts(res, wait);
  return !wait;
}

// Older clients without X-Device-Id receive an anonymous session cookie.
// A shared network address is never a driver identity.
function intentDevice(req: Request, res: Response): string {
  let device = requestDeviceId(req);
  if (!device || device === 'browser-session') {
    const cookie = req.get('cookie')?.match(/(?:^|;\s*)gp_intent=([a-f0-9]{32})(?:;|$)/)?.[1];
    device = cookie ?? crypto.randomBytes(16).toString('hex');
    if (!cookie && req.path !== '/api/checkin') res.cookie('gp_intent', device, { ...checkoutCookieOptions, path: '/api' });
  }
  return crypto.createHash('sha256').update('lane-intent:' + device).digest('hex');
}

function chooseRoute(
  lanes: ComputedLane[], vehicle: VehicleType, key: string, area: string,
  lat?: number, lng?: number, paidOnly = false
) {
  const eligible = lanes.filter(lane => (area === 'ALL' || lane.area === area)
    && lane.isLegalToday && lane.status !== 'RED' && !vehicleDemand(lane, vehicle).saturated);
  const pick = (free: boolean) => recommendBestLane(
    eligible.filter(lane => (lane.feeType === 'free') === free), vehicle, area, lat, lng, key
  );
  return (!paidOnly && pick(true)) || pick(false);
}

async function capacityConflict(res: Response, lane: SeedLane, vehicle: VehicleType, error: string) {
  await refreshStoreIfNeeded(true);
  const { lanes } = await buildSnapshot();
  res.status(409).json({ error, alternatives: nearbyAlternatives(lanes, lane, vehicle) });
}

function isWithinBookingWindow(startTimeMs: number, nowMs: number = Date.now()): { ok: boolean; isToday: boolean; error?: string } {
  const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
  const nowIst = new Date(nowMs + IST_OFFSET_MS);
  const startOfTodayMs =
    Date.UTC(nowIst.getUTCFullYear(), nowIst.getUTCMonth(), nowIst.getUTCDate()) - IST_OFFSET_MS;
  const endOfTodayMs = startOfTodayMs + 24 * 60 * 60 * 1000;
  const endOfTomorrowMs = startOfTodayMs + 48 * 60 * 60 * 1000;

  if (startTimeMs < nowMs - 10 * 60 * 1000) {
    return { ok: false, isToday: true, error: 'Booking start time cannot be in the past.' };
  }
  if (startTimeMs >= endOfTomorrowMs) {
    return {
      ok: false,
      isToday: false,
      error: 'Reservations are only allowed for Today and Tomorrow.',
    };
  }
  return { ok: true, isToday: startTimeMs < endOfTodayMs };
}

// Keep unregistered occupancy in the estimate. SQL counts tracked passes
// under the lane lock, so don't subtract them a second time here.
function claimLimit(lane: SeedLane, vehicle: VehicleType, parity: ParityDay) {
  const estimate = computeLaneState(lane, [], parity);
  return vehicle === '2W' ? estimate.free2W : estimate.free4W;
}

function bookingWindow(lane: SeedLane, vehicle: VehicleType, startTime: number, endTime: number) {
  const windowCheck = isWithinBookingWindow(startTime, Date.now());
  const slotParity = getEffectiveDateParityForSlot(startTime);
  const durationMinutes = Math.round((endTime - startTime) / 60000);
  const capacity = vehicle === '2W' ? lane.capacity2W : lane.capacity4W;
  return {
    capacity,
    slotParity,
    durationMinutes,
    amountInr: calculateBookingCharge(vehicle, durationMinutes),
    isLegalForDate: isRuleLegalOnParity(lane.rule, slotParity),
    windowError: windowCheck.error,
    limit: windowCheck.isToday ? claimLimit(lane, vehicle, slotParity) : capacity,
  };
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

function requireApprovedCaptain(captain: CaptainProfile, res: Response): boolean {
  if (captain.isActive && !captain.approvalPending) return true;
  res.status(403).json({
    approvalPending: captain.approvalPending,
    error: captain.approvalPending ? 'Waiting for admin approval.' : 'This Captain account has been deactivated by Admin.',
  });
  return false;
}

async function requireAdmin(req: Request, res: Response): Promise<boolean> {
  const token = extractBearerToken(req);
  if (await db.isAdminSessionValid(token)) return true;
  if (!adminPasscode() && demoAdminPasscode() && (await db.isDemoAdminSessionValid(token))) {
    return true;
  }
  res.status(401).json({ error: 'Admin sign-in required.' });
  return false;
}

let appPromise: Promise<express.Express> | null = null;

export async function getExpressApp(): Promise<express.Express> {
  if (appPromise) return appPromise;
  // A temporary database failure must not poison every request on a warm instance.
  appPromise = startApp().catch((error) => {
    appPromise = null;
    throw error;
  });
  return appPromise;
}

async function startApp(): Promise<express.Express> {
  if (!isSupabaseConfigured()) {
    const env = getSupabaseEnv();
    const message = [
      '[Supabase] Server cannot start: missing required environment variables.',
      `  SUPABASE_URL:        ${env.url ? 'set' : 'MISSING'}`,
      `  SUPABASE_SECRET_KEY: ${env.secretKey ? 'set' : 'MISSING'}`,
      'Add SUPABASE_SECRET_KEY from https://supabase.com/dashboard/project/amwiroofowqszornbhmf/settings/api-keys',
    ].join('\n');
    if (isVercel) {
      throw new Error(message);
    }
    console.error(`\n${message}\n`);
    process.exit(1);
  }

  return createApp(new GullyPassDB());
}

export async function createApp(database: GullyPassDB): Promise<express.Express> {
  db = database;
  store = await db.init();
  lastStoreSyncMs = Date.now();

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));
  app.use((req: Request, res: Response, next) => {
    if (req.path.startsWith('/api/')) res.set('Cache-Control', 'no-store');
    const origin = req.headers.origin;
    if (origin && ALLOWED_ORIGINS.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Device-Id');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      database: 'supabase',
      lanes: store.lanes.length,
      activeCheckIns: store.checkIns.length,
    });
  });

  app.get(
    '/api/stream',
    asyncRoute(async (req: Request, res: Response) => {
      await refreshStoreIfNeeded(isVercel);
      await expireStaleCheckIns();
      await db.expireStaleBookings();
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();
      res.write(`event: state\ndata: ${JSON.stringify(await buildSnapshot())}\n\n`);
      if (isVercel) {
        res.end();
        return;
      }
      sseClients.add(res);
      req.on('close', () => sseClients.delete(res));
    })
  );

  app.get(
    '/api/state',
    asyncRoute(async (req: Request, res: Response) => {
      if (isVercel) await db.expireIntents();
      await refreshStoreIfNeeded(isVercel);
      await expireStaleCheckIns();
      await db.expireStaleBookings();
      const snapshot = await buildSnapshot();
      const feeFilter = sanitizeText(req.query.fee, 20).toLowerCase() as FeeType;
      if (feeFilter && VALID_FEE_TYPES.has(feeFilter)) {
        res.json({
          ...snapshot,
          lanes: snapshot.lanes.filter((l) => l.feeType === feeFilter),
        });
        return;
      }
      res.json(snapshot);
    })
  );

  app.post('/api/lanes/:id/intent', asyncRoute(async (req, res) => {
    if (!(await allowPublicPost(req, res, 'intent'))) return;
    const vehicle = req.body?.vehicleType as VehicleType;
    const source = (req.body?.source ?? 'WEB') as IntentSource;
    if (!VALID_VEHICLES.has(vehicle) || !['WEB', 'VOICE', 'WHATSAPP'].includes(source)) {
      res.status(400).json({ error: 'Valid vehicle type and intent source required.' });
      return;
    }
    await refreshStoreIfNeeded(true);
    const target = store.lanes.find(lane => lane.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Lane not found.' });
      return;
    }
    const expiresAt = await db.registerIntent(target.id, vehicle, intentDevice(req, res), source);
    const { lanes } = await buildSnapshot();
    const lane = lanes.find(item => item.id === target.id)!;
    const { incoming, physical } = vehicleDemand(lane, vehicle);
    const alternatives = incoming > physical ? nearbyAlternatives(lanes, lane, vehicle) : [];
    res.json({ ok: true, expiresAt, lane, alternatives });
    await broadcastState();
  }));

  app.delete('/api/lanes/:id/intent', asyncRoute(async (req, res) => {
    if (!(await allowPublicPost(req, res, 'intent'))) return;
    await db.cancelIntent(String(req.params.id), intentDevice(req, res));
    res.json({ ok: true });
    await broadcastState();
  }));

  app.get(
    '/api/lanes',
    asyncRoute(async (req: Request, res: Response) => {
      await refreshStoreIfNeeded(isVercel);
      await expireStaleCheckIns();
      const areaFilter = sanitizeText(req.query.area, 40);
      const feeFilter = sanitizeText(req.query.fee, 20).toLowerCase();
      const vehicleFilter = sanitizeText(req.query.vehicle, 10).toUpperCase() as VehicleType;
      const availableOnly = sanitizeText(req.query.available, 10).toLowerCase() === 'true';

      const snapshot = await buildSnapshot();
      let filtered =
        areaFilter && areaFilter !== 'ALL'
          ? snapshot.lanes.filter((l) => l.area.toLowerCase() === areaFilter.toLowerCase())
          : snapshot.lanes;

      if (feeFilter === 'free') {
        filtered = filtered.filter((l) => l.feeType === 'free');
      } else if (feeFilter === 'paid') {
        filtered = filtered.filter((l) => l.feeType === 'paid' || l.feeType === 'reservable');
      } else if (feeFilter && VALID_FEE_TYPES.has(feeFilter as FeeType)) {
        filtered = filtered.filter((l) => l.feeType === feeFilter);
      }

      if (availableOnly) {
        filtered = filtered.filter((l) => {
          if (!l.isLegalToday || l.status === 'RED') return false;
          if (vehicleFilter === '2W') return l.free2W > 0;
          if (vehicleFilter === '4W') return l.free4W > 0;
          return l.totalFree > 0;
        });
      }

      const message =
        filtered.length === 0 && feeFilter === 'free'
          ? 'No free parking lanes available in this area. Please search for Paid parking.'
          : null;

      res.json({
        effectiveParity: snapshot.effectiveParity,
        lanes: filtered,
        ...(message ? { message } : {}),
      });
    })
  );

  // -------------------------------------------------------
  // ADMIN AUTH (first-run setup is restricted to local development)
  // -------------------------------------------------------

  app.get(
    '/api/admin/auth/status',
    asyncRoute(async (req: Request, res: Response) => {
      const envManaged = requiresEnvPasscode() || Boolean(adminPasscode());
      const configured = envManaged ? Boolean(adminPasscode()) : await db.hasClaimedAdminPassword();
      const authenticated = await db.isAdminSessionValid(extractBearerToken(req));
      res.json({ configured, envManaged, authenticated });
    })
  );

  app.post(
    '/api/admin/auth/setup',
    asyncRoute(async (req: Request, res: Response) => {
      if (requiresEnvPasscode() || adminPasscode()) {
        res.status(403).json({ error: 'Admin setup is disabled on this server.' });
        return;
      }
      const passcode = sanitizeText(req.body?.passcode, 100);
      if (passcode.length < 6) {
        res.status(400).json({ error: 'Choose an admin passcode of at least 6 characters.' });
        return;
      }
      const result = await db.setupAdminPassword(passcode);
      if (!result.ok) {
        res.status(409).json({ error: result.error });
        return;
      }
      res.status(201).json({ ok: true, token: result.token });
    })
  );

  app.post(
    '/api/admin/auth/login',
    asyncRoute(async (req: Request, res: Response) => {
      if (requiresEnvPasscode() && !adminPasscode()) {
        res.status(503).json({ error: 'Admin sign-in is unavailable. Contact the server administrator.' });
        return;
      }
      if (!(await allowAuthAttempt(req, res, 'admin'))) return;
      const passcode = sanitizeText(req.body?.passcode, 100);
      if (!passcode) {
        res.status(400).json({ error: 'Enter the admin passcode.' });
        return;
      }
      const result = await db.verifyAdminPasscode(passcode);
      if (!result.ok) {
        res.status(401).json({ error: result.error });
        return;
      }
      res.json({ ok: true, token: result.token });
    })
  );

  app.post(
    '/api/admin/auth/logout',
    asyncRoute(async (req: Request, res: Response) => {
      await db.revokeAdminSession(extractBearerToken(req));
      res.json({ ok: true });
    })
  );

  // Demo-only endpoints (/demo page) — never weaken real /admin or /captain
  app.get('/api/demo/config', (_req: Request, res: Response) => {
    const hasRealAdmin = Boolean(adminPasscode());
    const demoCode = !hasRealAdmin ? demoAdminPasscode() : undefined;
    const demoCaptainAvailable =
      process.env.ALLOW_PREVIEW_OTP === 'true' && process.env.VERCEL_ENV !== 'production';
    res.json({
      demoAdminAvailable: Boolean(demoCode),
      demoAdminPasscode: demoCode ?? null,
      demoCaptainAvailable,
    });
  });

  app.post(
    '/api/demo/admin/login',
    asyncRoute(async (req: Request, res: Response) => {
      if (adminPasscode()) {
        res.status(403).json({ error: 'Real admin sign-in is configured on this server.' });
        return;
      }
      const expected = demoAdminPasscode();
      if (!expected) {
        res.status(503).json({ error: 'DEMO_ADMIN_PASSCODE is not configured.' });
        return;
      }
      if (!(await allowAuthAttempt(req, res, 'admin'))) return;
      const passcode = sanitizeText(req.body?.passcode, 100);
      const a = Buffer.from(passcode, 'utf-8');
      const b = Buffer.from(expected, 'utf-8');
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        res.status(401).json({ error: 'Invalid demo passcode.' });
        return;
      }
      const token = await db.createDemoAdminSession();
      res.json({ ok: true, token });
    })
  );

  app.post(
    '/api/demo/captain/login',
    asyncRoute(async (_req: Request, res: Response) => {
      const allowed =
        process.env.ALLOW_PREVIEW_OTP === 'true' && process.env.VERCEL_ENV !== 'production';
      if (!allowed) {
        res.status(403).json({ error: 'Demo captain login requires ALLOW_PREVIEW_OTP=true outside production.' });
        return;
      }
      const captain = await db.getCaptainByMobile('9822100001');
      if (!captain || !captain.isActive || captain.approvalPending) {
        res.status(404).json({ error: 'Seeded demo captain is not available.' });
        return;
      }
      const { token, expiresAt } = await db.createSessionForCaptain(captain);
      res.json({
        ok: true,
        token,
        expiresAt,
        captain: { ...captain, mobile: captain.maskedMobile },
      });
    })
  );

  // -------------------------------------------------------
  // DRIVER TIME-SLOT BOOKINGS & UNIQUE QR TOKENS
  // -------------------------------------------------------

  app.get(
    '/api/bookings/availability',
    asyncRoute(async (req: Request, res: Response) => {
      await refreshStoreIfNeeded(true);
      const laneId = sanitizeText(req.query.laneId, 80);
      const vehicleType = req.query.vehicleType as VehicleType;
      const startTime = Number(req.query.startTime);
      const endTime = Number(req.query.endTime);

      const lane = store.lanes.find((l) => l.id === laneId);
      if (!lane || !VALID_VEHICLES.has(vehicleType)) {
        res.status(400).json({ error: 'Valid laneId and vehicleType are required.' });
        return;
      }
      if (lane.feeType === 'free') {
        res.status(400).json({
          code: 'FREE_LANE_NO_BOOKING',
          error: 'This is a free public lane. No booking or payment is needed.',
        });
        return;
      }
      if (!Number.isFinite(startTime) || !Number.isFinite(endTime) || endTime <= startTime) {
        res.status(400).json({ error: 'End time must be after start time.' });
        return;
      }

      const avail = bookingWindow(lane, vehicleType, startTime, endTime);
      if (avail.windowError) {
        res.status(400).json({ error: avail.windowError });
        return;
      }

      const [overlapping, peak] = await Promise.all([
        db.countOverlappingBookings(lane.id, vehicleType, startTime, endTime),
        db.peakClaims(lane.id, vehicleType, startTime, endTime),
      ]);
      const freeSlots = avail.isLegalForDate ? Math.max(0, avail.limit - peak) : 0;
      res.json({
        ok: true,
        available: freeSlots > 0,
        isLegalForDate: avail.isLegalForDate,
        slotParity: avail.slotParity,
        capacity: avail.capacity,
        overlapping,
        freeSlots,
        durationMinutes: avail.durationMinutes,
        amountInr: avail.amountInr,
      });
    })
  );

  app.post(
    '/api/bookings',
    asyncRoute(async (req: Request, res: Response) => {
      if (!(await allowPublicPost(req, res, 'bookings'))) return;
      await refreshStoreIfNeeded(true);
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
      if (lane.feeType === 'free') {
        res.status(400).json({
          code: 'FREE_LANE_NO_BOOKING',
          error: 'This is a free public lane. No booking or payment is needed.',
        });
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

      if (!Number.isFinite(startTime) || !Number.isFinite(endTime) || endTime <= startTime) {
        res.status(400).json({ error: 'End time must be after start time.' });
        return;
      }
      const durationMinutes = Math.round((endTime - startTime) / 60000);
      if (durationMinutes < MIN_BOOKING_MINUTES || durationMinutes > MAX_BOOKING_MINUTES) {
        res.status(400).json({
          error: `Duration must be between ${MIN_BOOKING_MINUTES} minutes and ${MAX_BOOKING_MINUTES / 60} hours.`,
        });
        return;
      }

      const avail = bookingWindow(lane, vehicleType, startTime, endTime);
      if (avail.windowError) {
        res.status(400).json({ error: avail.windowError });
        return;
      }
      if (!avail.isLegalForDate) {
        res.status(409).json({
          error: `${lane.name} is restricted on ${avail.slotParity} dates under the Odd/Even rule.`,
        });
        return;
      }

      const unpaid = await db.getUnpaidPenaltySummary(driverMobile, vehicleReg);
      if (unpaid.totalInr > 0) {
        res.status(402).json({
          error: `Please pay ₹${unpaid.totalInr} in pending expiry/overstay penalties (${unpaid.count} booking${unpaid.count === 1 ? '' : 's'}) before reserving a new slot.`,
          unpaidPenaltyInr: unpaid.totalInr,
        });
        return;
      }

      let result;
      try {
        result = await db.createBooking({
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
          amountInr: avail.amountInr,
        }, avail.limit);
      } catch (error) {
        if (!(error instanceof ParkingConflict)) throw error;
        if (error.message === 'VEHICLE_OVERLAP') {
          res.status(409).json({ error: `Vehicle ${vehicleReg} already has an overlapping reservation at ${lane.name}.` });
          return;
        }
        return capacityConflict(res, lane, vehicleType, `No ${vehicleType} spots remain available during this time window.`);
      }
      const { booking, qrToken } = result;

      await appendEvent(
        'CHECKIN',
        `Reservation confirmed at ${lane.name}`,
        `${vehicleType} · ${durationMinutes}m · ₹${avail.amountInr}`,
        lane.id
      );
      const snapshot = await buildSnapshot();
      await broadcastState();

      res.status(201).json({
        ok: true,
        booking,
        qrToken, // Returned once to the creating driver; server stores only SHA-256 hash
        state: snapshot,
      });
    })
  );

  // Safe owner-only status refresh using { id, qrToken } proofs
  app.post(
    '/api/bookings/lookup',
    asyncRoute(async (req: Request, res: Response) => {
      const items = Array.isArray(req.body?.items) ? req.body.items.slice(0, 30) : [];
      const results = [];
      for (const item of items) {
        const id = sanitizeText(item?.id, 40);
        const token = extractQrToken(item?.qrToken);
        if (!id || !token) continue;
        const found = await db.verifyBookingOwnershipByQr(id, token);
        if (found) results.push(found);
      }
      res.json({ ok: true, bookings: results });
    })
  );

  app.post(
    '/api/bookings/:id/arrive',
    asyncRoute(async (req: Request, res: Response) => {
      const id = sanitizeText(req.params.id, 40);
      const token = extractQrToken(req.body?.qrToken);
      const booking = await db.verifyBookingOwnershipByQr(id, token);
      if (!booking) {
        res.status(404).json({ error: 'Booking not found or invalid verification token.' });
        return;
      }
      if (booking.status !== 'CONFIRMED') {
        res.status(409).json({ error: `Cannot mark arrival from status ${booking.status}.` });
        return;
      }
      const updated = await db.updateBookingStatus(id, 'AWAITING_VERIFICATION');
      await db.addAuditLog({
        actorRole: 'DRIVER',
        actorName: booking.driverName,
        action: 'DRIVER_ARRIVED',
        targetType: 'BOOKING',
        targetId: id,
        details: `${booking.vehicleReg} arrived at ${booking.laneName} — awaiting Captain QR scan`,
      });
      broadcastState();
      res.json({ ok: true, booking: updated });
    })
  );

  app.post(
    '/api/bookings/:id/cancel',
    asyncRoute(async (req: Request, res: Response) => {
      const id = sanitizeText(req.params.id, 40);
      const token = extractQrToken(req.body?.qrToken);
      const booking = await db.verifyBookingOwnershipByQr(id, token);
      if (!booking) {
        res.status(404).json({ error: 'Booking not found or invalid verification token.' });
        return;
      }
      if (booking.status !== 'CONFIRMED' && booking.status !== 'AWAITING_VERIFICATION') {
        res.status(409).json({ error: `Cannot cancel booking in status ${booking.status}.` });
        return;
      }
      const updated = await db.updateBookingStatus(id, 'CANCELLED');
      await db.addAuditLog({
        actorRole: 'DRIVER',
        actorName: booking.driverName,
        action: 'BOOKING_CANCELLED',
        targetType: 'BOOKING',
        targetId: id,
        details: `${booking.vehicleReg} cancelled reservation at ${booking.laneName}`,
      });
      await appendEvent('CHECKOUT', 'Booking cancelled', `${booking.laneName} slot released`, booking.laneId);
      const snapshot = await buildSnapshot();
      await broadcastState();
      res.json({ ok: true, booking: updated, state: snapshot });
    })
  );

  app.post(
    '/api/bookings/:id/complete',
    asyncRoute(async (req: Request, res: Response) => {
      const id = sanitizeText(req.params.id, 40);
      const qrToken = extractQrToken(req.body?.qrToken);
      const bearer = extractBearerToken(req);
      const captain = await db.getCaptainBySessionToken(bearer);
      const isAdmin = await db.isAdminSessionValid(bearer);

      const booking = qrToken
        ? await db.verifyBookingOwnershipByQr(id, qrToken)
        : await db.getBookingById(id);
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

      await db.updateBookingStatus(id, 'COMPLETED');
      const updated = await db.applyOverstayPenaltyIfDue(id);
      const penaltyApplied = Boolean(updated && updated.penaltyStatus === 'UNPAID' && updated.penaltyInr > 0);
      await db.addAuditLog({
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
      const snapshot = await buildSnapshot();
      await broadcastState();
      res.json({ ok: true, booking: updated, penaltyApplied, state: snapshot });
    })
  );

  app.post(
    '/api/bookings/:id/pay-penalty',
    asyncRoute(async (req: Request, res: Response) => {
      const id = sanitizeText(req.params.id, 40);
      const qrToken = extractQrToken(req.body?.qrToken);
      const booking = await db.verifyBookingOwnershipByQr(id, qrToken);
      if (!booking) {
        res.status(404).json({ error: 'Booking not found or invalid verification token.' });
        return;
      }
      if (booking.penaltyStatus !== 'UNPAID') {
        res.status(409).json({ error: 'No unpaid penalty on this booking.' });
        return;
      }
      const updated = await db.payBookingPenalty(id);
      await db.addAuditLog({
        actorRole: 'DRIVER',
        actorName: booking.driverName,
        action: 'PENALTY_PAID',
        targetType: 'BOOKING',
        targetId: id,
        details: `${booking.vehicleReg} paid ₹${booking.penaltyInr} expiry/overstay penalty`,
      });
      await appendEvent(
        'CHECKOUT',
        `Penalty ₹${booking.penaltyInr} paid`,
        `Overdue fee cleared at ${booking.laneName}`,
        booking.laneId
      );
      broadcastState();
      res.json({ ok: true, booking: updated });
    })
  );

  // -------------------------------------------------------
  // CAPTAIN REGISTRATION, OTP AUTH & QR VERIFICATION
  // -------------------------------------------------------

  app.post(
    '/api/captain/register',
    asyncRoute(async (req: Request, res: Response) => {
      const fullName = sanitizeText(req.body?.fullName, 80);
      const mobile = normalizeMobile(req.body?.mobile);
      const assignedLaneId = sanitizeText(req.body?.assignedLaneId, 80);
      const shift = req.body?.shift as CaptainShift;
      const idProofLast4 = sanitizeText(req.body?.idProofLast4, 10).replace(/\D/g, '');
      const address = sanitizeText(req.body?.address, 180);
      const emergencyContact = normalizeMobile(req.body?.emergencyContact);
      const upiOperator: TelecomOperator = VALID_OPERATORS.has(req.body?.upiOperator)
        ? (req.body.upiOperator as TelecomOperator)
        : 'Jio';

      if (fullName.length < 3) {
        res.status(400).json({ error: 'Please enter the captain full name (min 3 characters).' });
        return;
      }
      if (!/^[6-9]\d{9}$/.test(mobile)) {
        res.status(400).json({ error: 'Enter a valid 10-digit Indian mobile number.' });
        return;
      }
      if (await db.getCaptainByMobile(mobile)) {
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

      const captain = await db.registerCaptain({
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

      await db.addAuditLog({
        actorRole: 'CAPTAIN',
        actorId: captain.id,
        actorName: captain.fullName,
        action: 'CAPTAIN_REGISTERED',
        targetType: 'CAPTAIN',
        targetId: captain.id,
        details: `${captain.badgeId} registered for ${lane.name} (${lane.area})`,
      });

      await appendEvent('REPORT', 'Captain application received', lane.name, lane.id);
      broadcastState();

      res.status(201).json({
        ok: true,
        captain: { ...captain, mobile: captain.maskedMobile },
        message: 'Registration saved. An admin must approve your account before you can sign in.',
      });
    })
  );

  app.post(
    '/api/captain/otp/send',
    asyncRoute(async (req: Request, res: Response) => {
      const mobile = normalizeMobile(req.body?.mobile);
      if (!(await allowAuthAttempt(req, res, 'otp-send', mobile))) return;
      if (!/^[6-9]\d{9}$/.test(mobile)) {
        res.status(400).json({ error: 'Enter a valid 10-digit Indian mobile number.' });
        return;
      }
      const captain = await db.getCaptainByMobile(mobile);
      if (!captain) {
        res.status(404).json({
          error: 'This mobile number is not registered as a Lane Captain. Please register first.',
          notRegistered: true,
        });
        return;
      }
      if (!requireApprovedCaptain(captain, res)) return;
      const deliveryMode = captainOtpMode();
      if (!deliveryMode) {
        res.status(503).json({ code: 'SMS_UNAVAILABLE', error: 'SMS delivery is unavailable. Please try again later.' });
        return;
      }
      const result = await db.createOtpChallenge(mobile);
      if (!result.ok) {
        tooManyAttempts(res, result.retryAfterSec ?? 30);
        return;
      }
      if (deliveryMode === 'sms_gateway' && !(await deliverSmsOtp(mobile, result.otp))) {
        await db.invalidateOtpChallenge(result.id);
        res.status(502).json({ code: 'SMS_UNAVAILABLE', error: 'SMS delivery failed. Please request a new OTP later.' });
        return;
      }
      res.json({
        ok: true,
        maskedMobile: captain.maskedMobile,
        expiresAt: result.expiresAt,
        deliveryMode,
        ...(deliveryMode === 'preview' ? { previewOtp: result.otp } : {}),
      });
    })
  );

  app.post(
    '/api/captain/otp/verify',
    asyncRoute(async (req: Request, res: Response) => {
      const mobile = normalizeMobile(req.body?.mobile);
      if (!(await allowAuthAttempt(req, res, 'otp-verify', mobile))) return;
      const otp = sanitizeText(req.body?.otp, 10).replace(/\D/g, '');
      if (!/^[6-9]\d{9}$/.test(mobile)) {
        res.status(400).json({ error: 'Enter a valid 10-digit mobile number.' });
        return;
      }
      if (otp.length !== 6) {
        res.status(400).json({ error: 'Enter the 6-digit OTP code.' });
        return;
      }
      const result = await db.verifyOtpAndCreateSession(mobile, otp);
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
    })
  );

  // Pre-check registration status before sending Firebase Phone Auth SMS OTP
  app.get(
    '/api/captain/mobile-check',
    asyncRoute(async (req: Request, res: Response) => {
      const mobile = normalizeMobile(req.query.mobile);
      if (!(await allowAuthAttempt(req, res, 'otp-send', mobile))) return;
      if (!/^[6-9]\d{9}$/.test(mobile)) {
        res.status(400).json({ error: 'Enter a valid 10-digit Indian mobile number.' });
        return;
      }
      const captain = await db.getCaptainByMobile(mobile);
      if (!captain) {
        res.json({ ok: true, registered: false, active: false });
        return;
      }
      res.json({ ok: true, registered: true, active: captain.isActive && !captain.approvalPending, approvalPending: captain.approvalPending });
    })
  );

  // Exchange verified Firebase Phone Auth ID token for a GullyPass Captain session
  app.post(
    '/api/captain/auth/firebase',
    asyncRoute(async (req: Request, res: Response) => {
      if (!(await allowAuthAttempt(req, res, 'firebase'))) return;
      if (!cachedFirebaseProjectId) {
        res.status(503).json({ error: 'Firebase Auth verifier is not configured on this server.' });
        return;
      }
      const idToken = sanitizeText(req.body?.idToken, 4096);
      if (!idToken) {
        res.status(400).json({ error: 'Missing Firebase ID token.' });
        return;
      }
      try {
        const decoded = await verifyFirebaseIdToken(idToken);
        const phone = decoded.phone_number ?? '';
        const mobile = normalizeMobile(phone);
        if (!/^[6-9]\d{9}$/.test(mobile)) {
          res.status(400).json({ error: 'Firebase account does not contain a valid Indian mobile number.' });
          return;
        }
        const captain = await db.getCaptainByMobile(mobile);
        if (!captain) {
          res.status(404).json({
            error: 'This verified mobile number is not registered as a Lane Captain. Please register first.',
            notRegistered: true,
          });
          return;
        }
        if (!requireApprovedCaptain(captain, res)) return;
        const { token, expiresAt } = await db.createSessionForCaptain(captain);
        await db.addAuditLog({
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
    })
  );

  app.get(
    '/api/captain/me',
    asyncRoute(async (req: Request, res: Response) => {
      const captain = await db.getCaptainBySessionToken(extractBearerToken(req));
      if (!captain) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      res.json({ ok: true, captain: { ...captain, mobile: captain.maskedMobile } });
    })
  );

  app.post(
    '/api/captain/logout',
    asyncRoute(async (req: Request, res: Response) => {
      await db.revokeSessionToken(extractBearerToken(req));
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/captain/availability',
    asyncRoute(async (req: Request, res: Response) => {
      const captain = await db.getCaptainBySessionToken(extractBearerToken(req));
      if (!captain) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const status = req.body?.availabilityStatus as CaptainAvailability;
      if (!VALID_AVAILABILITIES.has(status)) {
        res.status(400).json({ error: 'Invalid availability status.' });
        return;
      }
      const updated = await db.updateCaptain(captain.id, { availabilityStatus: status });
      res.json({ ok: true, captain: updated ? { ...updated, mobile: updated.maskedMobile } : null });
    })
  );

  app.get(
    '/api/captain/bookings',
    asyncRoute(async (req: Request, res: Response) => {
      const captain = await db.getCaptainBySessionToken(extractBearerToken(req));
      if (!captain) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      // Strictly scoped to the Captain's assigned parking lane
      const bookings = await db.listBookingsByLane(captain.assignedLaneId, 100);
      res.json({ ok: true, assignedLaneId: captain.assignedLaneId, bookings });
    })
  );

  // Step 1 of Captain QR scan: verify token safely against backend & lane assignment
  app.post(
    '/api/captain/qr/verify',
    asyncRoute(async (req: Request, res: Response) => {
      const captain = await db.getCaptainBySessionToken(extractBearerToken(req));
      if (!captain) {
        res.status(401).json({ error: 'Please sign in as a registered Lane Captain.' });
        return;
      }
      const qrToken = extractQrToken(req.body?.qrToken);
      if (!qrToken) {
        res.status(400).json({ error: 'Invalid or empty QR code.', code: 'INVALID_TOKEN' });
        return;
      }

      const booking = await db.getBookingByQrToken(qrToken);
      if (!booking) {
        await db.addAuditLog({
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
        await db.addAuditLog({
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
        booking.status === 'COMPLETED'
          ? booking.penaltyStatus === 'UNPAID'
            ? `Already scanned & used (parking completed) — UNPAID overstay penalty of ₹${booking.penaltyInr} (${booking.overdueMinutes}m late).`
            : 'Already scanned & used — parking for this booking is already completed.'
          : booking.status === 'APPROVED' || booking.status === 'ACTIVE'
            ? booking.penaltyStatus === 'UNPAID'
              ? `Already scanned / used — UNPAID overstay penalty of ₹${booking.penaltyInr} (${booking.overdueMinutes}m late).`
              : 'Already scanned / used — this QR code has already been verified and cannot be used again.'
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
    })
  );

  // Step 2: Approve QR booking (replay-safe, lane-restricted)
  app.post(
    '/api/captain/qr/approve',
    asyncRoute(async (req: Request, res: Response) => {
      const captain = await db.getCaptainBySessionToken(extractBearerToken(req));
      if (!captain) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const bookingId = sanitizeText(req.body?.bookingId, 40);
      const qrToken = extractQrToken(req.body?.qrToken);
      const booking = await db.verifyBookingOwnershipByQr(bookingId, qrToken);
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
      const updated = await db.updateBookingStatus(booking.id, 'APPROVED', {
        verifiedByCaptainId: captain.id,
        verifiedByCaptainName: captain.fullName,
        verifiedAt,
      });

      await db.insertParkingRecord({
        recordType: 'CHECKIN',
        laneId: booking.laneId,
        laneName: booking.laneName,
        area: booking.area,
        vehicleType: booking.vehicleType,
        captainId: captain.id,
        captainName: captain.fullName,
        note: `QR Approved · ${booking.vehicleReg} (${booking.id})`,
      });

      await db.addAuditLog({
        actorRole: 'CAPTAIN',
        actorId: captain.id,
        actorName: captain.fullName,
        action: 'BOOKING_APPROVED',
        targetType: 'BOOKING',
        targetId: booking.id,
        details: `Approved ${booking.vehicleReg} at ${booking.laneName} (${captain.badgeId})`,
      });

      await appendEvent(
        'CHECKIN',
        'QR approved by Lane Captain',
        `${booking.vehicleType} · ${booking.laneName}`,
        booking.laneId
      );
      broadcastState();
      res.json({ ok: true, booking: updated });
    })
  );

  app.post(
    '/api/captain/qr/start',
    asyncRoute(async (req: Request, res: Response) => {
      const captain = await db.getCaptainBySessionToken(extractBearerToken(req));
      if (!captain) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const bookingId = sanitizeText(req.body?.bookingId, 40);
      const booking = await db.getBookingById(bookingId);
      if (!booking || booking.laneId !== captain.assignedLaneId) {
        res.status(403).json({ error: 'Not authorized for this booking.' });
        return;
      }
      if (booking.status !== 'APPROVED') {
        res.status(409).json({ error: 'Only APPROVED bookings can move to ACTIVE parking.' });
        return;
      }
      const updated = await db.updateBookingStatus(bookingId, 'ACTIVE');
      await db.addAuditLog({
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
    })
  );

  app.post(
    '/api/captain/qr/reject',
    asyncRoute(async (req: Request, res: Response) => {
      const captain = await db.getCaptainBySessionToken(extractBearerToken(req));
      if (!captain) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const bookingId = sanitizeText(req.body?.bookingId, 40);
      const qrToken = extractQrToken(req.body?.qrToken);
      const reason = sanitizeText(req.body?.reason, 140) || 'Rejected by Lane Captain during verification';
      const booking = await db.verifyBookingOwnershipByQr(bookingId, qrToken);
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

      const updated = await db.updateBookingStatus(booking.id, 'REJECTED', {
        verifiedByCaptainId: captain.id,
        verifiedByCaptainName: captain.fullName,
        verifiedAt: Date.now(),
        rejectionReason: reason,
      });

      await db.addAuditLog({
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
    })
  );

  // -------------------------------------------------------
  // ADMIN MANAGEMENT (Protected by Admin Bearer RBAC)
  // -------------------------------------------------------

  app.get(
    '/api/admin/captains',
    asyncRoute(async (req: Request, res: Response) => {
      if (!(await requireAdmin(req, res))) return;
      const captains = (await db.listCaptains()).map((c) => ({
        ...c,
        mobile: c.maskedMobile,
        emergencyContact: `XXXXXX${c.emergencyContact.slice(-4)}`,
      }));
      res.json({ ok: true, captains });
    })
  );

  app.post(
    '/api/admin/captains',
    asyncRoute(async (req: Request, res: Response) => {
      if (!(await requireAdmin(req, res))) return;
      const fullName = sanitizeText(req.body?.fullName, 80);
      const mobile = normalizeMobile(req.body?.mobile);
      const assignedLaneId = sanitizeText(req.body?.assignedLaneId, 80);
      const shift = req.body?.shift as CaptainShift;
      const idProofLast4 = sanitizeText(req.body?.idProofLast4, 10).replace(/\D/g, '');
      const address = sanitizeText(req.body?.address, 180);
      const emergencyContact = normalizeMobile(req.body?.emergencyContact);
      const upiOperator: TelecomOperator = VALID_OPERATORS.has(req.body?.upiOperator)
        ? (req.body.upiOperator as TelecomOperator)
        : 'Jio';

      if (fullName.length < 3 || !/^[6-9]\d{9}$/.test(mobile) || idProofLast4.length !== 4 || !/^[6-9]\d{9}$/.test(emergencyContact)) {
        res.status(400).json({ error: 'Please complete all required Captain fields accurately.' });
        return;
      }
      if (await db.getCaptainByMobile(mobile)) {
        res.status(409).json({ error: 'A Captain with this mobile number already exists.' });
        return;
      }
      const lane = store.lanes.find((l) => l.id === assignedLaneId);
      if (!lane || !VALID_SHIFTS.has(shift) || !VALID_OPERATORS.has(upiOperator)) {
        res.status(400).json({ error: 'Invalid lane, shift, or telecom operator.' });
        return;
      }

      const captain = await db.registerCaptain({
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
      }, true);
      await db.addAuditLog({
        actorRole: 'ADMIN',
        actorName: 'Admin',
        action: 'CAPTAIN_CREATED',
        targetType: 'CAPTAIN',
        targetId: captain.id,
        details: `Added ${captain.fullName} (${captain.badgeId}) assigned to ${lane.name}`,
      });
      broadcastState();
      res.status(201).json({ ok: true, captain: { ...captain, mobile: captain.maskedMobile } });
    })
  );

  app.patch(
    '/api/admin/captains/:id',
    asyncRoute(async (req: Request, res: Response) => {
      if (!(await requireAdmin(req, res))) return;
      const id = sanitizeText(req.params.id, 60);
      const existing = await db.getCaptainById(id);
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
      if (typeof req.body?.isActive === 'boolean') {
        patch.isActive = req.body.isActive;
        if (patch.isActive !== existing.isActive) {
          changes.push(patch.isActive ? 'activated' : 'deactivated');
        }
      }
      if (req.body?.availabilityStatus !== undefined && VALID_AVAILABILITIES.has(req.body.availabilityStatus)) {
        patch.availabilityStatus = req.body.availabilityStatus;
      }

      const updated = await db.updateCaptain(id, patch);
      if (updated) {
        await db.addAuditLog({
          actorRole: 'ADMIN',
          actorName: 'Admin',
          action:
            patch.isActive === false
              ? 'CAPTAIN_DEACTIVATED'
              : patch.isActive === true && !existing.isActive
                ? existing.approvalPending ? 'CAPTAIN_APPROVED' : 'CAPTAIN_ACTIVATED'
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
    })
  );

  app.get(
    '/api/admin/bookings',
    asyncRoute(async (req: Request, res: Response) => {
      if (!(await requireAdmin(req, res))) return;
      res.json({ ok: true, bookings: await db.listAllBookings(150) });
    })
  );

  app.post(
    '/api/admin/bookings/:id/waive-penalty',
    asyncRoute(async (req: Request, res: Response) => {
      if (!(await requireAdmin(req, res))) return;
      const id = sanitizeText(req.params.id, 40);
      const updated = await db.waiveBookingPenalty(id);
      if (!updated) {
        res.status(404).json({ error: 'Booking not found or no unpaid penalty to waive.' });
        return;
      }
      await db.addAuditLog({
        actorRole: 'ADMIN',
        actorName: 'Admin',
        action: 'PENALTY_WAIVED',
        targetType: 'BOOKING',
        targetId: id,
        details: `Waived ₹${updated.penaltyInr} penalty on ${updated.vehicleReg}`,
      });
      broadcastState();
      res.json({ ok: true, booking: updated });
    })
  );

  app.post(
    '/api/admin/bookings/:id/simulate-expiry',
    asyncRoute(async (req: Request, res: Response) => {
      if (!(await requireAdmin(req, res))) return;
      const id = sanitizeText(req.params.id, 40);
      const overdueMinutes = Math.max(6, Math.min(240, Number(req.body?.overdueMinutes) || 18));
      const updated = await db.forceExpireBookingForAdmin(id, overdueMinutes);
      if (!updated) {
        res.status(404).json({ error: 'Booking not found.' });
        return;
      }
      await db.addAuditLog({
        actorRole: 'ADMIN',
        actorName: 'Admin',
        action: 'PENALTY_SIMULATED_EXPIRY',
        targetType: 'BOOKING',
        targetId: id,
        details: `Simulated ${updated.overdueMinutes}m overdue expiry on ${updated.vehicleReg} — ₹${updated.penaltyInr} penalty applied`,
      });
      await appendEvent(
        'CHECKOUT',
        `QR expired · ₹${updated.penaltyInr} penalty`,
        `${updated.laneName} · ${updated.overdueMinutes}m overdue`,
        updated.laneId
      );
      broadcastState();
      res.json({ ok: true, booking: updated });
    })
  );

  app.get(
    '/api/admin/audit-logs',
    asyncRoute(async (req: Request, res: Response) => {
      if (!(await requireAdmin(req, res))) return;
      res.json({ ok: true, logs: await db.listAuditLogs(150) });
    })
  );

  app.get(
    '/api/parking-records',
    asyncRoute(async (req: Request, res: Response) => {
      const bearer = extractBearerToken(req);
      const captain = await db.getCaptainBySessionToken(bearer);
      const isAdmin = await db.isAdminSessionValid(bearer);
      if (!captain && !isAdmin) {
        res.status(401).json({ error: 'Captain or Admin sign-in required.' });
        return;
      }
      const limitParam = Number(req.query.limit ?? 100);
      const all = await db.listRecentParkingRecords(Number.isFinite(limitParam) ? limitParam : 100);
      // Captains only see records from their assigned lane
      const records = isAdmin ? all : all.filter((r) => r.laneId === captain!.assignedLaneId);
      res.json({ ok: true, retentionDays: PARKING_RETENTION_DAYS, records });
    })
  );

  // -------------------------------------------------------
  // CORE LANE OPERATIONS (RBAC Enforced)
  // -------------------------------------------------------

  app.post(
    '/api/report',
    asyncRoute(async (req: Request, res: Response) => {
      await expireStaleCheckIns();
      const captain = await db.getCaptainBySessionToken(extractBearerToken(req));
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

      const reportedAt = Date.now();
      await db.updateLaneReport(lane.id, status, reportedAt, note || null);
      lane.captainStatus = status;
      lane.lastReportedAt = reportedAt;
      lane.lastCaptainNote = note || undefined;
      store.weeklyUpdateCount += 1;
      await db.updateAppSettings({ weeklyUpdateCount: store.weeklyUpdateCount });

      await db.insertParkingRecord({
        recordType: 'REPORT',
        laneId: lane.id,
        laneName: lane.name,
        area: lane.area,
        status,
        captainId: captain.id,
        captainName: captain.fullName,
        note: note || null,
      });
      await db.addAuditLog({
        actorRole: 'CAPTAIN',
        actorId: captain.id,
        actorName: captain.fullName,
        action: 'LANE_REPORTED',
        targetType: 'LANE',
        targetId: lane.id,
        details: `Marked ${lane.name} as ${status}${note ? ` (${note})` : ''}`,
      });

      await appendEvent(
        'REPORT',
        `Lane Captain marked ${lane.name} as ${status}`,
        lane.area,
        lane.id
      );
      const snapshot = await buildSnapshot();
      await broadcastState();
      res.json({ ok: true, state: snapshot });
    })
  );

  app.post(
    '/api/checkin',
    asyncRoute(async (req: Request, res: Response) => {
      if (!(await allowPublicPost(req, res, 'checkin'))) return;
      await refreshStoreIfNeeded(true);
      await expireStaleCheckIns();
      const laneId = sanitizeText(req.body?.laneId, 80);
      const vehicleType = req.body?.vehicleType as VehicleType;
      const driverLabel = sanitizeText(req.body?.driverLabel, 40) || `Driver ${vehicleType}`;

      if (!laneId || !VALID_VEHICLES.has(vehicleType)) {
        res.status(400).json({ error: 'Valid laneId and vehicleType (2W or 4W) are required.' });
        return;
      }
      const parity = getEffectiveParity(store.parityOverride);
      const lane = store.lanes.find((l) => l.id === laneId);
      if (!lane) {
        res.status(404).json({ error: 'Lane not found.' });
        return;
      }
      if (lane.feeType !== 'free') {
        res.status(403).json({
          error: 'This is a paid parking lane. Please use Reserve Slot instead of free check-in.',
        });
        return;
      }
      if (!isRuleLegalOnParity(lane.rule, parity)) {
        res.status(409).json({
          error: `${lane.name} is closed today due to the ${parity} Day rule.`,
        });
        return;
      }
      const nowMs = Date.now();
      const checkIn: ActiveCheckIn = {
        id: `chk-${nowMs}-${Math.random().toString(36).slice(2, 7)}`,
        laneId: lane.id,
        laneName: lane.name,
        vehicleType,
        driverLabel,
        createdAt: nowMs,
        expiresAt: nowMs + CHECKIN_DURATION_MS,
      };
      let checkoutToken;
      try {
        checkoutToken = await db.insertCheckIn(checkIn, intentDevice(req, res), claimLimit(lane, vehicleType, parity));
      } catch (error) {
        if (!(error instanceof ParkingConflict)) throw error;
        return capacityConflict(res, lane, vehicleType, `No free ${vehicleType} spots remaining at ${lane.name}.`);
      }
      await refreshStoreIfNeeded(true);
      await db.insertParkingRecord({
        recordType: 'CHECKIN',
        laneId: lane.id,
        laneName: lane.name,
        area: lane.area,
        vehicleType,
        note: `${driverLabel} · 60m pass`,
        createdAt: nowMs,
      });
      await appendEvent(
        'CHECKIN',
        `Driver checked in at ${lane.name}`,
        `${vehicleType} · ${lane.area} · Auto-expires in 60m`,
        lane.id
      );
      const snapshot = await buildSnapshot();
      await broadcastState();
      res.cookie(`gp_checkout_${checkIn.id}`, checkoutToken, {
        ...checkoutCookieOptions,
        maxAge: CHECKIN_DURATION_MS,
      });
      res.json({ ok: true, checkIn, state: snapshot });
    })
  );

  app.post(
    '/api/checkout',
    asyncRoute(async (req: Request, res: Response) => {
      await expireStaleCheckIns();
      const checkInId = req.body?.checkInId;
      if (typeof checkInId !== 'string' || !/^chk-[a-z0-9-]{1,76}$/.test(checkInId)) {
        res.status(400).json({ error: 'A valid checkInId is required.' });
        return;
      }
      const cookieName = `gp_checkout_${checkInId}`;
      const cookie = req.get('cookie')?.split(';')
        .map((c) => c.trim())
        .find((c) => c.startsWith(`${cookieName}=`));
      const token = cookie?.slice(cookieName.length + 1);
      const existing = token && /^[a-f0-9]{64}$/.test(token) ? await db.checkout(checkInId, token) : null;
      if (!existing) {
        res.status(403).json({ error: 'Check out on the device you used to check in, before the pass expires.' });
        return;
      }
      res.clearCookie(cookieName, checkoutCookieOptions);
      const lane = store.lanes.find((l) => l.id === existing.laneId);
      store.checkIns = store.checkIns.filter((c) => c.id !== checkInId);
      if (lane) {
        await db.insertParkingRecord({
          recordType: 'CHECKOUT',
          laneId: lane.id,
          laneName: lane.name,
          area: lane.area,
          vehicleType: existing.vehicleType,
          note: 'Manual checkout released spot',
        });
      }
      await appendEvent(
        'CHECKOUT',
        `Driver checked out from ${existing.laneName}`,
        `${existing.vehicleType} spot released immediately`,
        existing.laneId
      );
      const snapshot = await buildSnapshot();
      await broadcastState();
      res.json({ ok: true, state: snapshot });
    })
  );

  app.post(
    '/api/admin/lanes',
    asyncRoute(async (req: Request, res: Response) => {
      if (!(await requireAdmin(req, res))) return;

      const name = sanitizeText(req.body?.name, 80);
      if (name.length < 3) {
        res.status(400).json({ error: 'Lane name must be at least 3 characters.' });
        return;
      }

      const localName = sanitizeText(req.body?.localName, 100) || name;
      const area = sanitizeText(req.body?.area, 20) as AreaId;
      if (!Object.prototype.hasOwnProperty.call(AREA_CENTERS, area)) {
        res.status(400).json({ error: 'Area must be Sitabuldi, Dharampeth, or Sadar.' });
        return;
      }

      const landmark = sanitizeText(req.body?.landmark, 120);
      if (landmark.length < 3) {
        res.status(400).json({ error: 'Landmark must be at least 3 characters.' });
        return;
      }

      const rule = sanitizeText(req.body?.rule, 20) as ParkingRule;
      if (rule !== 'all_days' && rule !== 'even_only' && rule !== 'odd_only') {
        res.status(400).json({ error: 'Rule must be all_days, even_only, or odd_only.' });
        return;
      }

      const feeType = sanitizeText(req.body?.feeType, 20).toLowerCase() as FeeType;
      if (!VALID_FEE_TYPES.has(feeType)) {
        res.status(400).json({ error: 'feeType must be free, paid, or reservable.' });
        return;
      }

      const feeNote = sanitizeText(req.body?.feeNote, 160) || undefined;
      const feeVerified = Boolean(req.body?.feeVerified);

      const capacity2W = Math.floor(Number(req.body?.capacity2W));
      const capacity4W = Math.floor(Number(req.body?.capacity4W));
      if (!Number.isFinite(capacity2W) || capacity2W < 0 || capacity2W > 500) {
        res.status(400).json({ error: '2W capacity must be a number between 0 and 500.' });
        return;
      }
      if (!Number.isFinite(capacity4W) || capacity4W < 0 || capacity4W > 500) {
        res.status(400).json({ error: '4W capacity must be a number between 0 and 500.' });
        return;
      }
      if (capacity2W + capacity4W <= 0) {
        res.status(400).json({ error: 'Total lane capacity (2W + 4W) must be at least 1.' });
        return;
      }

      const walkMinutes = Math.floor(Number(req.body?.walkMinutes));
      if (!Number.isFinite(walkMinutes) || walkMinutes < 0 || walkMinutes > 60) {
        res.status(400).json({ error: 'Walk minutes must be a number between 0 and 60.' });
        return;
      }

      const rawCenter = req.body?.center;
      const lat = Array.isArray(rawCenter) ? Number(rawCenter[0]) : NaN;
      const lng = Array.isArray(rawCenter) ? Number(rawCenter[1]) : NaN;
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < 20.8 || lat > 21.5 || lng < 78.7 || lng > 79.5) {
        res.status(400).json({ error: 'Location coordinates must be valid points inside Nagpur.' });
        return;
      }
      const center: [number, number] = [Number(lat.toFixed(6)), Number(lng.toFixed(6))];

      let coordinates: [number, number][];
      if (
        Array.isArray(req.body?.coordinates) &&
        req.body.coordinates.length >= 2 &&
        req.body.coordinates.every(
          (pt: unknown) =>
            Array.isArray(pt) &&
            pt.length === 2 &&
            Number.isFinite(Number(pt[0])) &&
            Number.isFinite(Number(pt[1]))
        )
      ) {
        coordinates = req.body.coordinates.slice(0, 12).map((pt: [number, number]) => [
          Number(Number(pt[0]).toFixed(6)),
          Number(Number(pt[1]).toFixed(6)),
        ]);
      } else {
        // Default ~45m horizontal street segment centered on pin
        const dLng = 0.00038;
        coordinates = [
          [center[0], Number((center[1] - dLng).toFixed(6))],
          center,
          [center[0], Number((center[1] + dLng).toFixed(6))],
        ];
      }

      const rawStreetView = sanitizeText(req.body?.streetViewUrl, 400);
      let streetViewUrl: string | undefined;
      if (rawStreetView) {
        try {
          const parsed = new URL(rawStreetView);
          if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
            res.status(400).json({ error: 'Street View URL must start with https://.' });
            return;
          }
          streetViewUrl = parsed.toString();
        } catch {
          res.status(400).json({ error: 'Street View URL is not valid.' });
          return;
        }
      }

      const rawStatus = sanitizeText(req.body?.captainStatus, 10).toUpperCase() as CaptainReportStatus;
      const captainStatus: CaptainReportStatus =
        rawStatus === 'HALF' || rawStatus === 'FULL' ? rawStatus : 'EMPTY';
      const useTimePrior = Boolean(req.body?.useTimePrior);

      const ruleTextMap: Record<
        ParkingRule,
        { even: string; odd: string; evenMr: string; oddMr: string }
      > = {
        all_days: {
          even: feeType === 'free' ? 'Free parking on all days' : 'Open parking on all days',
          odd: feeType === 'free' ? 'Free parking on all days' : 'Open parking on all days',
          evenMr: feeType === 'free' ? 'सर्व दिवस मोफत पार्किंग' : 'सर्व दिवस पार्किंग सुरू',
          oddMr: feeType === 'free' ? 'सर्व दिवस मोफत पार्किंग' : 'सर्व दिवस पार्किंग सुरू',
        },
        even_only: {
          even: 'Open on EVEN dates',
          odd: 'Closed on ODD dates (No parking zone)',
          evenMr: 'सम तारखेला सुरू',
          oddMr: 'विषम तारखेला बंद',
        },
        odd_only: {
          even: 'Closed on EVEN dates (No parking zone)',
          odd: 'Open on ODD dates',
          evenMr: 'सम तारखेला बंद',
          oddMr: 'विषम तारखेला सुरू',
        },
      };

      const slugBase = `${area}-${name}`
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 48);
      let id = slugBase || `lane-${Date.now()}`;
      if (store.lanes.some((l) => l.id === id)) {
        id = `${id.slice(0, 42)}-${crypto.randomBytes(2).toString('hex')}`;
      }

      const texts = ruleTextMap[rule];
      const newLane: SeedLane = {
        id,
        name,
        localName,
        area,
        landmark,
        coordinates,
        center,
        capacity2W,
        capacity4W,
        walkMinutes,
        rule,
        evenRuleText: texts.even,
        oddRuleText: texts.odd,
        evenRuleMr: texts.evenMr,
        oddRuleMr: texts.oddMr,
        captainStatus,
        lastReportedAt: useTimePrior ? 0 : Date.now(),
        feeType,
        feeNote,
        feeVerified,
        photoUrls: [],
        photoCaptions: {},
        streetViewUrl,
      };

      const sortOrder = store.lanes.length + 1;
      await db.insertLane(newLane, sortOrder);
      store.lanes.push(newLane);

      await db.addAuditLog({
        actorRole: 'ADMIN',
        actorId: 'admin',
        action: 'CREATE_LANE',
        targetType: 'LANE',
        targetId: id,
        details: `${name} (${area}) · 2W=${capacity2W}, 4W=${capacity4W}, rule=${rule}, fee=${feeType}`,
      });
      await appendEvent(
        'REPORT',
        `New lane added: ${name}`,
        `${area} · ${capacity2W} 2W / ${capacity4W} 4W`,
        id
      );

      const snapshot = await buildSnapshot();
      await broadcastState();
      res.status(201).json({
        ok: true,
        lane: snapshot.lanes.find((l) => l.id === id),
        state: snapshot,
      });
    })
  );

  app.patch(
    '/api/admin/lanes/:id/fee',
    asyncRoute(async (req: Request, res: Response) => {
      if (!(await requireAdmin(req, res))) return;
      const laneId = sanitizeText(req.params.id, 80);
      const lane = store.lanes.find((l) => l.id === laneId);
      if (!lane) {
        res.status(404).json({ error: 'Lane not found.' });
        return;
      }
      const feeType = sanitizeText(req.body?.feeType, 20).toLowerCase() as FeeType;
      if (!VALID_FEE_TYPES.has(feeType)) {
        res.status(400).json({ error: 'feeType must be free, paid, or reservable.' });
        return;
      }
      const feeNote = sanitizeText(req.body?.feeNote, 160) || null;
      const feeVerified = Boolean(req.body?.feeVerified);

      await db.updateLaneFee(laneId, { feeType, feeNote, feeVerified });
      lane.feeType = feeType;
      lane.feeNote = feeNote ?? undefined;
      lane.feeVerified = feeVerified;

      await db.addAuditLog({
        actorRole: 'ADMIN',
        actorId: 'admin',
        action: 'UPDATE_LANE_FEE',
        targetType: 'LANE',
        targetId: laneId,
        details: `feeType=${feeType}, verified=${feeVerified}${feeNote ? `, note=${feeNote}` : ''}`,
      });
      const snapshot = await buildSnapshot();
      await broadcastState();
      res.json({ ok: true, lane: snapshot.lanes.find((l) => l.id === laneId), state: snapshot });
    })
  );

  app.post(
    '/api/admin/lanes/:id/photos',
    express.raw({ type: 'multipart/form-data', limit: '6mb' }),
    asyncRoute(async (req: Request, res: Response) => {
      if (!(await requireAdmin(req, res))) return;
      const laneId = sanitizeText(req.params.id, 80);
      const lane = store.lanes.find((l) => l.id === laneId);
      if (!lane) {
        res.status(404).json({ error: 'Lane not found.' });
        return;
      }
      const currentUrls = lane.photoUrls ?? [];
      if (currentUrls.length >= 5) {
        res.status(400).json({ error: 'Maximum 5 photos per lane.' });
        return;
      }
      const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const parsed = parseMultipartPhoto(rawBody, req.headers['content-type']);
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error });
        return;
      }
      const photoUrl = await db.uploadLanePhoto(
        laneId,
        parsed.data.buffer,
        parsed.data.contentType,
        parsed.data.ext
      );
      const nextUrls = [...currentUrls, photoUrl];
      const nextCaptions = { ...(lane.photoCaptions ?? {}), [photoUrl]: parsed.data.caption };
      await db.updateLanePhotos(laneId, nextUrls, nextCaptions);
      lane.photoUrls = nextUrls;
      lane.photoCaptions = nextCaptions;
      await db.addAuditLog({
        actorRole: 'ADMIN',
        actorId: 'admin',
        action: 'UPLOAD_LANE_PHOTO',
        targetType: 'LANE',
        targetId: laneId,
        details: `Added photo (${parsed.data.contentType})`,
      });
      const snapshot = await buildSnapshot();
      await broadcastState();
      res.status(201).json({ ok: true, photoUrl, lane: snapshot.lanes.find((l) => l.id === laneId), state: snapshot });
    })
  );

  app.delete(
    '/api/admin/lanes/:id/photos',
    asyncRoute(async (req: Request, res: Response) => {
      if (!(await requireAdmin(req, res))) return;
      const laneId = sanitizeText(req.params.id, 80);
      const lane = store.lanes.find((l) => l.id === laneId);
      if (!lane) {
        res.status(404).json({ error: 'Lane not found.' });
        return;
      }
      const photoUrl = sanitizeText(req.body?.photoUrl, 500);
      const currentUrls = lane.photoUrls ?? [];
      if (!photoUrl || !currentUrls.includes(photoUrl)) {
        res.status(404).json({ error: 'Photo not found on this lane.' });
        return;
      }
      const nextUrls = currentUrls.filter((u) => u !== photoUrl);
      const nextCaptions = { ...(lane.photoCaptions ?? {}) };
      delete nextCaptions[photoUrl];
      await db.updateLanePhotos(laneId, nextUrls, nextCaptions);
      await db.removeStoragePhotoByUrl(photoUrl);
      lane.photoUrls = nextUrls;
      lane.photoCaptions = nextCaptions;
      await db.addAuditLog({
        actorRole: 'ADMIN',
        actorId: 'admin',
        action: 'DELETE_LANE_PHOTO',
        targetType: 'LANE',
        targetId: laneId,
        details: `Removed photo`,
      });
      const snapshot = await buildSnapshot();
      await broadcastState();
      res.json({ ok: true, lane: snapshot.lanes.find((l) => l.id === laneId), state: snapshot });
    })
  );

  app.post(
    '/api/admin/parity',
    asyncRoute(async (req: Request, res: Response) => {
      if (!(await requireAdmin(req, res))) return;
      await expireStaleCheckIns();
      const override = req.body?.override as ParityOverride;
      if (!VALID_OVERRIDES.has(override)) {
        res.status(400).json({ error: 'override must be AUTO, ODD, or EVEN.' });
        return;
      }
      await db.updateAppSettings({ parityOverride: override });
      store.parityOverride = override;
      const effective = getEffectiveParity(override);
      await db.addAuditLog({
        actorRole: 'ADMIN',
        actorName: 'Admin',
        action: 'PARITY_CHANGED',
        targetType: 'SYSTEM',
        details: `Day rule changed to ${override} (effective ${effective} Day)`,
      });
      await appendEvent(
        'PARITY',
        `Traffic control set day rule to ${override === 'AUTO' ? `AUTO (${effective})` : `${override} DAY`}`,
        `All lanes recalculated across Driver, Captain, and Admin views`
      );
      const snapshot = await buildSnapshot();
      await broadcastState();
      res.json({ ok: true, state: snapshot });
    })
  );

  app.post(
    '/api/admin/claim',
    asyncRoute(async (req: Request, res: Response) => {
      const captain = await db.getCaptainBySessionToken(extractBearerToken(req));
      if (!captain) {
        res.status(401).json({ error: 'Please sign in as a registered Lane Captain to claim rewards.' });
        return;
      }
      const rawPhone = normalizeMobile(req.body?.phone);
      const operator = VALID_OPERATORS.has(req.body?.operator) ? req.body.operator : captain.upiOperator;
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
      await db.insertRewardClaim(claim);
      store.claims = [claim, ...store.claims];
      await appendEvent('REPORT', `Lane Captain queued reward (${operator})`, `₹${store.rewardAmount} recharge request recorded`);
      const snapshot = await buildSnapshot();
      await broadcastState();
      res.json({ ok: true, claim: publicClaim(claim), state: snapshot });
    })
  );

  app.post(
    '/api/admin/reset',
    asyncRoute(async (req: Request, res: Response) => {
      if (!(await requireAdmin(req, res))) return;
      const fresh = createInitialStore();
      await db.replacePersistedStore(fresh);
      store = fresh;
      await db.addAuditLog({
        actorRole: 'ADMIN',
        actorName: 'Admin',
        action: 'DEMO_RESET',
        targetType: 'SYSTEM',
        details: 'Reset lane baseline state in Supabase (captains, bookings, and audit logs preserved)',
      });
      await appendEvent('RESET', 'Demo state reset to Nagpur baseline', '8 side lanes refreshed');
      const snapshot = await buildSnapshot();
      await broadcastState();
      res.json({ ok: true, state: snapshot });
    })
  );

  app.post(
    '/api/ai/assist',
    asyncRoute(async (req: Request, res: Response) => {
      if (!(await allowPublicPost(req, res, 'whatsapp'))) return;
      await refreshStoreIfNeeded(true);
      const rawTranscript = sanitizeText(req.body?.transcript, 300);
      const rawAlts = Array.isArray(req.body?.alternatives)
        ? req.body.alternatives
            .slice(0, 5)
            .map((item: unknown) => sanitizeText(item, 300))
            .filter(Boolean)
        : [];
      const localeRaw = sanitizeText(req.body?.locale, 10) || 'en';
      const locale: VoiceLocaleTarget = localeRaw === 'hi' || localeRaw === 'mr' ? localeRaw : 'en';
      const lat = typeof req.body?.lat === 'number' && Number.isFinite(req.body.lat) ? req.body.lat : undefined;
      const lng = typeof req.body?.lng === 'number' && Number.isFinite(req.body.lng) ? req.body.lng : undefined;

      if (!rawTranscript && rawAlts.length === 0) {
        res.status(400).json({ error: 'transcript is required.' });
        return;
      }

      const snapshot = await buildSnapshot();
      const candidateList = [rawTranscript, ...rawAlts].filter(Boolean);
      const bestTranscript = pickBestVoiceTranscript(candidateList, snapshot.lanes);
      const device = intentDevice(req, res);
      const replyWithRoute = async (command: {
        action: string; area: string; vehicleType: VehicleType; fee: string | null;
        laneId: string | null; searchQuery: string | null; spokenReply?: string;
        [key: string]: unknown;
      }) => {
        if (!['SEARCH', 'FIND_NEAREST', 'DIRECTIONS', 'RESERVE'].includes(command.action)) {
          res.json(command);
          return;
        }
        const vehicle = command.vehicleType;
        const paidOnly = command.fee === 'paid' || command.action === 'RESERVE';
        const named = command.searchQuery && snapshot.lanes.find(lane => lane.id === command.laneId);
        const chosen = named && named.isLegalToday && named.status !== 'RED'
          && !vehicleDemand(named, vehicle).saturated && (!paidOnly || named.feeType !== 'free')
          ? named : chooseRoute(snapshot.lanes, vehicle, device, command.area, lat, lng, paidOnly);
        if (!chosen) {
          const unavailable = {
            en: 'No nearby parking is available right now.',
            hi: 'अभी आस-पास पार्किंग उपलब्ध नहीं है।',
            mr: 'सध्या जवळपास पार्किंग उपलब्ध नाही.',
          };
          res.json({ ...command, action: 'ANSWER', laneId: null, spokenReply: unavailable[locale] });
          return;
        }
        const fee = chosen.feeType === 'free' ? 'free' : 'paid';
        const isAlternative = !paidOnly && fee === 'paid';
        const name = locale === 'en' ? chosen.name : chosen.localName || chosen.name;
        const suggestion = {
          en: isAlternative ? `Free lanes are busy. Paid option: ${name}.` : `Try ${name} for ${vehicle} parking.`,
          hi: isAlternative ? `मुफ़्त लेन व्यस्त हैं। सशुल्क विकल्प: ${name}।` : `${vehicle} के लिए ${name} देखें।`,
          mr: isAlternative ? `मोफत लेन व्यस्त आहेत. सशुल्क पर्याय: ${name}.` : `${vehicle} साठी ${name} पहा.`,
        };
        const expiresAt = await db.registerIntent(chosen.id, vehicle, device, 'VOICE');
        res.json({
          ...command, laneId: chosen.id, fee,
          intent: { laneId: chosen.id, vehicleType: vehicle, expiresAt },
          searchQuery: chosen.id === command.laneId ? command.searchQuery : null,
          spokenReply: !isAlternative && chosen.id === command.laneId && command.spokenReply
            ? command.spokenReply : suggestion[locale],
        });
        await broadcastState();
      };
      const apiKey = process.env.GEMINI_API_KEY?.trim();

      const extractModelText = (payload: Record<string, unknown>): string => {
        if (Array.isArray(payload.outputs)) {
          for (const out of [...payload.outputs].reverse()) {
            const obj = out as Record<string, unknown>;
            if (typeof obj?.text === 'string' && obj.text.trim()) return obj.text.trim();
            const tc = obj?.textContent as Record<string, unknown> | undefined;
            if (typeof tc?.text === 'string' && tc.text.trim()) return tc.text.trim();
          }
        }
        if (Array.isArray(payload.steps)) {
          for (const step of [...payload.steps].reverse()) {
            const st = step as {
              type?: string;
              content?: Array<{ type?: string; text?: string; textContent?: { text?: string } }>;
              modelOutputStep?: { content?: Array<{ text?: string; textContent?: { text?: string } }> };
            };
            const blocks = st.modelOutputStep?.content ?? (st.type === 'model_output' ? st.content : st.content);
            if (Array.isArray(blocks)) {
              for (const block of blocks) {
                const txt = block?.textContent?.text ?? block?.text;
                if (typeof txt === 'string' && txt.trim()) return txt.trim();
              }
            }
          }
        }
        if (Array.isArray(payload.candidates)) {
          const first = payload.candidates[0] as { content?: { parts?: Array<{ text?: string }> } };
          const txt = first?.content?.parts?.find((p) => typeof p.text === 'string')?.text;
          if (txt?.trim()) return txt.trim();
        }
        return '';
      };

      const validActions = new Set([
        'SEARCH',
        'FIND_NEAREST',
        'RESERVE',
        'CHECK_IN',
        'CHECK_OUT',
        'DIRECTIONS',
        'DETAILS',
        'SHARE_WHATSAPP',
        'FILTER_OPEN',
        'SORT',
        'SHOW_BOOKINGS',
        'RESET',
        'NAVIGATE_PAGE',
        'SET_THEME',
        'SET_LOCALE',
        'OPEN_HELP',
        'VIEW_MODE',
        'ANSWER',
      ]);
      const validAreas = new Set(['ALL', 'Sitabuldi', 'Dharampeth', 'Sadar']);
      const validSorts = new Set(['RECOMMENDED', 'NEAREST', 'MOST_FREE', 'CONFIDENCE']);
      const validPages = new Set(['/', '/captain', '/admin', '/demo']);
      const validThemes = new Set(['light', 'dark']);
      const validLocales = new Set(['en', 'hi', 'mr']);
      const validViews = new Set(['MAP', 'LIST']);
      const validHelp = new Set(['help', 'driver', 'captain', 'admin']);

      if (apiKey && apiKey !== 'MY_GEMINI_API_KEY') {
        const prompt = buildGeminiVoiceTrainingPrompt(bestTranscript, candidateList, locale, snapshot.lanes);

        const preferredModels = [
          process.env.GEMINI_MODEL?.trim() || 'gemini-4-hydrogen',
          'gemini-3.5-flash-lite',
        ];

        for (const model of preferredModels) {
          try {
            const aiRes = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'x-goog-api-key': apiKey,
              },
              body: JSON.stringify({ model, input: prompt }),
            });
            if (!aiRes.ok) continue;

            const payload = (await aiRes.json()) as Record<string, unknown>;
            const rawText = extractModelText(payload);
            if (!rawText) continue;

            const jsonText = rawText
              .replace(/^```json\s*/i, '')
              .replace(/^```\s*/i, '')
              .replace(/\s*```$/i, '')
              .trim();
            const parsed = JSON.parse(jsonText) as Record<string, unknown>;

            const action = validActions.has(String(parsed.action)) ? String(parsed.action) : 'SEARCH';
            const area = validAreas.has(String(parsed.area)) ? String(parsed.area) : 'ALL';
            const vehicleType: VehicleType = parsed.vehicleType === '4W' ? '4W' : '2W';
            const fee = parsed.fee === 'free' ? 'free' : parsed.fee === 'paid' ? 'paid' : null;
            const nearMe = Boolean(parsed.nearMe) || action === 'FIND_NEAREST';
            const laneObj =
              typeof parsed.laneId === 'string'
                ? snapshot.lanes.find((l) => l.id === parsed.laneId) ?? null
                : null;
            const searchQuery =
              typeof parsed.searchQuery === 'string' && parsed.searchQuery.trim()
                ? sanitizeText(parsed.searchQuery, 120)
                : null;
            const sortBy = validSorts.has(String(parsed.sortBy)) ? String(parsed.sortBy) : null;
            const openOnly = Boolean(parsed.openOnly);
            const targetPage = validPages.has(String(parsed.targetPage)) ? String(parsed.targetPage) : null;
            const targetTheme = validThemes.has(String(parsed.targetTheme)) ? String(parsed.targetTheme) : null;
            const targetLocale = validLocales.has(String(parsed.targetLocale)) ? String(parsed.targetLocale) : null;
            const targetView = validViews.has(String(parsed.targetView)) ? String(parsed.targetView) : null;
            const helpTour = validHelp.has(String(parsed.helpTour)) ? String(parsed.helpTour) : null;
            const spokenReply = sanitizeText(parsed.spokenReply, 280);

            return replyWithRoute({
              ok: true,
              mode: 'gemini',
              model,
              normalizedTranscript: bestTranscript,
              action,
              area,
              vehicleType,
              fee,
              nearMe,
              laneId: laneObj?.id ?? null,
              searchQuery,
              sortBy,
              openOnly,
              targetPage,
              targetTheme,
              targetLocale,
              targetView,
              helpTour,
              spokenReply: spokenReply || undefined,
            });
          } catch {
            // Try fallback model
          }
        }
      }

      // Deterministic website-trained fallback if GEMINI_API_KEY is unset or models are unavailable
      const parsedFallback = parseWebsiteVoiceCommand(bestTranscript, snapshot.lanes, locale, lat, lng, device);

      return replyWithRoute({
        ok: true,
        mode: 'fallback',
        normalizedTranscript: parsedFallback.normalizedTranscript,
        action: parsedFallback.action,
        area: parsedFallback.area,
        vehicleType: parsedFallback.vehicleType,
        fee: parsedFallback.fee,
        nearMe: parsedFallback.nearMe,
        laneId: parsedFallback.laneId,
        searchQuery: parsedFallback.searchQuery,
        sortBy: parsedFallback.sortBy,
        openOnly: parsedFallback.openOnly,
        targetPage: parsedFallback.targetPage,
        targetTheme: parsedFallback.targetTheme,
        targetLocale: parsedFallback.targetLocale,
        targetView: parsedFallback.targetView,
        helpTour: parsedFallback.helpTour,
        spokenReply: parsedFallback.spokenReply,
      });
    })
  );

  app.post(
    '/api/whatsapp',
    asyncRoute(async (req: Request, res: Response) => {
      if (!(await allowPublicPost(req, res, 'whatsapp'))) return;
      await refreshStoreIfNeeded(true);
      await expireStaleCheckIns();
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
      const snapshot = await buildSnapshot();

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

      const device = intentDevice(req, res);
      const best = chooseRoute(snapshot.lanes, vehicleType, device, 'ALL', lat, lng);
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
      const expiresAt = await db.registerIntent(best.id, vehicleType, device, 'WHATSAPP');
      const freeSpots = vehicleDemand(best, vehicleType).effective;
      const distanceMeters = haversineDistanceMeters(lat, lng, best.center[0], best.center[1]);
      const feeLabel = best.feeType === 'free' ? 'Free public parking' : best.feeType === 'paid' ? 'Paid' : 'Reservable';
      const reply = [
        `GullyPass · ${snapshot.effectiveParity} Day Legal`,
        ...(best.feeType === 'free' ? [] : ['Free lanes are busy. Paid alternative available.']),
        `Suggested ${vehicleType} lane: ${best.name} (${best.area}) · ${feeLabel}`,
        `Estimated spots: ${freeSpots} · Walk: ${best.walkMinutes} min (${distanceMeters}m)`,
        `Status: ${best.status} · Confidence: ${best.confidence}%`,
        `Directions: ${best.googleMapsUrl}`,
      ].join('\n');

      await appendEvent('WHATSAPP', `WhatsApp lookup matched ${best.name}`, `${vehicleType} · ${distanceMeters}m away · ${freeSpots} free`, best.id);
      await broadcastState();

      res.json({
        ok: true,
        reply,
        intent: { laneId: best.id, vehicleType, expiresAt },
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
    })
  );

  // Express JSON error handler for rejected async route handlers
  app.use((err: unknown, _req: Request, res: Response, _next: express.NextFunction) => {
    console.error('[API Error]', err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Database or server error occurred.' });
    }
  });

  if (isProduction && !isVercel) {
    const distPath = path.resolve(PROJECT_ROOT, 'client/dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get(/.*/, (_req: Request, res: Response) => {
        res.sendFile(path.resolve(distPath, 'index.html'));
      });
    }
  }

  return app;
}

if (!isVercel && process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  getExpressApp()
    .then((app) => {
      app.listen(PORT, '0.0.0.0', () => {
        console.log(`GullyPass API server running on http://localhost:${PORT}`);
      });
    })
    .catch((err) => {
      console.error('Failed to start GullyPass server:', err);
      process.exit(1);
    });
}
