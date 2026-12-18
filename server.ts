import express from 'express';
import type { Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  ActiveCheckIn,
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
} from './src/types.ts';
import { AREA_CENTERS, CHECKIN_DURATION_MS, PARKING_RETENTION_DAYS } from './src/types.ts';
import {
  computeDashboardKPIs,
  computeLaneState,
  getCalendarParity,
  getEffectiveParity,
  haversineDistanceMeters,
  recommendBestLane,
} from './src/lib/occupancy.ts';
import { createInitialStore } from './src/lib/seedData.ts';
import { GullyPassDB } from './src/lib/db.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT ?? 3000);
const isProduction = process.env.NODE_ENV === 'production';

const DATA_DIR = path.resolve(__dirname, 'data');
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
    // Fallback to clean seeded state if file is unreadable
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

/**
 * Passive auto-checkout: automatically releases spots for check-ins older than 60 mins.
 */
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

// Server-Sent Events (SSE) connected client pool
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

// Periodic auto-checkout & 7-day SQLite retention sweep every 30 seconds
const sweepInterval = setInterval(() => {
  const expired = expireStaleCheckIns(Date.now());
  db.purgeExpiredRecords(Date.now());
  if (expired > 0) {
    broadcastState();
  }
}, 30000);
sweepInterval.unref?.();

// Periodic SSE heartbeat every 25 seconds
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

  if (!webhookUrl) {
    return 'preview';
  }

  try {
    const parsed = new URL(webhookUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return 'preview';
    }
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

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  // Live SSE stream for instant sync across /, /captain, /admin, and /demo
  app.get('/api/stream', (req: Request, res: Response) => {
    expireStaleCheckIns();
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const snapshot = JSON.stringify(buildSnapshot());
    res.write(`event: state\ndata: ${snapshot}\n\n`);
    sseClients.add(res);

    req.on('close', () => {
      sseClients.delete(res);
    });
  });

  // Get full computed state snapshot
  app.get('/api/state', (_req: Request, res: Response) => {
    expireStaleCheckIns();
    res.json(buildSnapshot());
  });

  // Convenience endpoint to list lanes
  app.get('/api/lanes', (req: Request, res: Response) => {
    expireStaleCheckIns();
    const areaFilter = sanitizeText(req.query.area, 40);
    const snapshot = buildSnapshot();
    const filtered =
      areaFilter && areaFilter !== 'ALL'
        ? snapshot.lanes.filter((l) => l.area.toLowerCase() === areaFilter.toLowerCase())
        : snapshot.lanes;
    res.json({
      effectiveParity: snapshot.effectiveParity,
      lanes: filtered,
    });
  });

  // -------------------------------------------------------
  // CAPTAIN REGISTRATION & MOBILE OTP AUTH (SQLite-backed)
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
      res.status(409).json({
        error: 'This mobile number is already registered. Please switch to Login with OTP.',
      });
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

    appendEvent(
      'REPORT',
      `New Lane Captain registered: ${captain.fullName}`,
      `${captain.badgeId} · ${lane.name} (${lane.area})`,
      lane.id
    );
    saveStore();
    broadcastState();

    res.status(201).json({
      ok: true,
      captain: {
        ...captain,
        mobile: captain.maskedMobile,
      },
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
      captain: {
        ...result.captain,
        mobile: result.captain.maskedMobile,
      },
    });
  });

  app.get('/api/captain/me', (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    const captain = db.getCaptainBySessionToken(token);
    if (!captain) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    res.json({
      ok: true,
      captain: {
        ...captain,
        mobile: captain.maskedMobile,
      },
    });
  });

  app.post('/api/captain/logout', (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    db.revokeSessionToken(token);
    res.json({ ok: true });
  });

  // Registered captains list & 7-day parking records from SQLite
  app.get('/api/admin/captains', (_req: Request, res: Response) => {
    const captains = db.listCaptains().map((c) => ({
      ...c,
      mobile: c.maskedMobile,
      emergencyContact: `XXXXXX${c.emergencyContact.slice(-4)}`,
    }));
    res.json({ ok: true, captains });
  });

  app.get('/api/parking-records', (req: Request, res: Response) => {
    const limitParam = Number(req.query.limit ?? 100);
    const records = db.listRecentParkingRecords(Number.isFinite(limitParam) ? limitParam : 100);
    res.json({
      ok: true,
      retentionDays: PARKING_RETENTION_DAYS,
      records,
    });
  });

  // -------------------------------------------------------
  // CORE LANE OPERATIONS
  // -------------------------------------------------------

  // Lane Captain 1-Tap report (Requires valid Captain Bearer session!)
  app.post('/api/report', (req: Request, res: Response) => {
    expireStaleCheckIns();
    const token = extractBearerToken(req);
    const captain = db.getCaptainBySessionToken(token);
    if (!captain) {
      res.status(401).json({
        error: 'Please sign in as a registered Lane Captain via mobile OTP before reporting.',
      });
      return;
    }

    const laneId = sanitizeText(req.body?.laneId, 80);
    const status = req.body?.status as CaptainReportStatus;
    const note = sanitizeText(req.body?.note, 140);

    if (!laneId || !VALID_REPORT_STATUSES.has(status)) {
      res.status(400).json({ error: 'Valid laneId and status (EMPTY, HALF, FULL) are required.' });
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

  // Driver "I Parked Here" check-in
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
      res.status(409).json({
        error: `No free ${vehicleType} spots remaining at ${computedLane.name}.`,
      });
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

  // Driver check-out releasing spot immediately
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

  // Traffic Police / Admin global Odd/Even override
  app.post('/api/admin/parity', (req: Request, res: Response) => {
    expireStaleCheckIns();
    const override = req.body?.override as ParityOverride;
    if (!VALID_OVERRIDES.has(override)) {
      res.status(400).json({ error: 'override must be AUTO, ODD, or EVEN.' });
      return;
    }

    store.parityOverride = override;
    const effective = getEffectiveParity(override);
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

  // Save Lane Captain reward recharge claim (Requires authenticated Captain)
  app.post('/api/admin/claim', (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    const captain = db.getCaptainBySessionToken(token);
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
    appendEvent(
      'REPORT',
      `${captain.fullName} queued reward (${operator})`,
      `₹${store.rewardAmount} recharge request recorded`
    );
    saveStore();
    const snapshot = buildSnapshot();
    broadcastState();
    res.json({ ok: true, claim, state: snapshot });
  });

  // Reset seeded state for hackathon demos (preserves registered captains & SQLite DB)
  app.post('/api/admin/reset', (_req: Request, res: Response) => {
    store = createInitialStore();
    appendEvent('RESET', 'Demo state reset to Nagpur baseline', '8 side lanes refreshed');
    saveStore();
    const snapshot = buildSnapshot();
    broadcastState();
    res.json({ ok: true, state: snapshot });
  });

  // Mocked WhatsApp webhook endpoint (ready for Twilio / Meta Cloud API)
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
        reply:
          'GullyPass Nagpur: Reply "PARK 2W" or "PARK 4W" (optionally share location) to get the nearest legal side lane right now.',
        effectiveParity: snapshot.effectiveParity,
        vehicleType,
        lane: null,
      };
      res.json(helpResp);
      return;
    }

    const best = recommendBestLane(snapshot.lanes, vehicleType, 'ALL', lat, lng);
    if (!best) {
      const noneResp: WhatsAppResponse = {
        ok: true,
        reply: `No open legal ${vehicleType} lanes found right now on ${snapshot.effectiveParity} Day. Try again shortly.`,
        effectiveParity: snapshot.effectiveParity,
        vehicleType,
        lane: null,
      };
      res.json(noneResp);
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

    appendEvent(
      'WHATSAPP',
      `WhatsApp lookup matched ${best.name}`,
      `${vehicleType} · ${distanceMeters}m away · ${freeSpots} free`,
      best.id
    );
    saveStore();
    broadcastState();

    const response: WhatsAppResponse = {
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
    };
    res.json(response);
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get(/.*/, (_req: Request, res: Response) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`GullyPass server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start GullyPass server:', err);
  process.exit(1);
});
