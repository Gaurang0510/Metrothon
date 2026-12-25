import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { createClient } from '@supabase/supabase-js';
import { GullyPassDB } from '../src/db.ts';

// Never use configured credentials, SMS providers or the configured database in tests.
const testEnv = {
  NODE_ENV: 'production', VERCEL: '1', VERCEL_ENV: 'production',
  ADMIN_PASSCODE: '', DEMO_MODE: '', ALLOW_PREVIEW_OTP: '', SMS_WEBHOOK_URL: '', SMS_API_KEY: '', GEMINI_API_KEY: '',
};
Object.assign(process.env, testEnv);
const { createApp } = await import('../src/index.ts');

const mobile = '9000000111';
const laneId = 'test-lane';
const registration = {
  mobile, fullName: 'Test Captain', assignedLaneId: laneId, shift: 'Morning (7am-2pm)',
  idProofLast4: '1234', address: 'Test address', emergencyContact: '9000000222', upiOperator: 'Jio',
};
const hash = (value) => createHash('sha256').update(value).digest('hex');

// Run the Express routes and real Supabase query builders against local rows.
// Only the PostgREST transport and unrelated scheduled jobs are replaced.
function fixture() {
  const rows = {
    lanes: [{
      id: laneId, name: 'Test Lane', landmark: 'Library', walk_minutes: 3, area: 'Sadar', center: [21.16, 79.08], rule: 'all_days',
      capacity_2w: 10, capacity_4w: 10, captain_status: 'EMPTY', last_reported_at: Date.now(), fee_type: 'reservable',
    }],
    system_events: [{ id: 'old', is_public: false, title: 'BKG-OLD', detail: 'MH31OLD' }],
    reward_claims: [{ id: 'claim-1', operator: 'Jio', phone: mobile, amount: 50, claimed_at: Date.now() }],
    app_settings: [], check_ins: [], captains: [], captain_sessions: [], admin_sessions: [], admin_credentials: [],
    otp_challenges: [], bookings: [], lane_intents: [], parking_records: [], audit_logs: [],
  };
  const attempts = new Map();
  const client = createClient('https://test.invalid', 'fake', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      async fetch(input, init) {
        const url = new URL(input);
        const table = url.pathname.split('/').at(-1);
        const body = init.body && JSON.parse(init.body);
        if (table === 'consume_auth_attempt') {
          const count = (attempts.get(body.p_bucket) ?? 0) + 1;
          attempts.set(body.p_bucket, count);
          return Response.json(count > body.p_limit ? 60 : 0);
        }
        if (table === 'lane_peak_claims') return Response.json(0);
        if (table === 'lane_demand') {
          return Response.json(rows.lanes.map(lane => {
            const active = rows.lane_intents.filter(i => i.lane_id === lane.id && i.status === 'ACTIVE' && i.expires_at > Date.now());
            return { lane_id: lane.id, en_route_2w: active.filter(i => i.vehicle_type === '2W').length,
              en_route_4w: active.filter(i => i.vehicle_type === '4W').length };
          }));
        }
        if (table === 'register_lane_intent') {
          const expires_at = Date.now() + 600000;
          for (const row of rows.lane_intents) {
            if (row.device_hash === body.p_device_hash && row.status === 'ACTIVE') row.status = 'CANCELLED';
          }
          rows.lane_intents.push({ lane_id: body.p_lane_id, device_hash: body.p_device_hash, source: body.p_source,
            vehicle_type: body.p_vehicle_type, status: 'ACTIVE', expires_at });
          return Response.json(expires_at);
        }
        if (table === 'create_checkin_atomic' || table === 'create_booking_atomic') {
          const row = body.p_checkin ?? body.p_booking;
          const records = body.p_checkin ? rows.check_ins : rows.bookings;
          const taken = records.filter(item => item.lane_id === row.lane_id && item.vehicle_type === row.vehicle_type);
          if (taken.length >= body.p_limit) {
            return Response.json({ code: 'PT409', message: 'LANE_FULL' }, { status: 409 });
          }
          records.push(row);
          return Response.json(body.p_checkin ? row.id : row);
        }
        const matches = rows[table].filter(row => {
          for (const [key, filter] of url.searchParams) {
            if (filter.startsWith('eq.') && String(row[key]) !== filter.slice(3)) return false;
            if (filter.startsWith('lte.') && !(row[key] <= Number(filter.slice(4)))) return false;
            if (filter.startsWith('gt.') && !(row[key] > Number(filter.slice(3)))) return false;
          }
          return true;
        });
        if (init.method === 'HEAD') {
          return new Response(null, { headers: { 'Content-Range': `*/${matches.length}` } });
        }
        if (init.method === 'POST') {
          rows[table].push(body);
          return Response.json(body);
        }
        if (init.method === 'PATCH') matches.forEach(row => Object.assign(row, body));
        if (init.method === 'DELETE') rows[table] = rows[table].filter(row => !matches.includes(row));
        return Response.json(matches);
      },
    },
  });
  const db = new GullyPassDB(client);
  db.init = () => db.loadPersistedStore();
  db.expireStaleBookings = db.purgeExpiredRecords = async () => 0;
  return { db, rows };
}

async function listen(t, server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  return `http://127.0.0.1:${server.address().port}`;
}

async function setup(t) {
  Object.assign(process.env, testEnv);
  const { db, rows } = fixture();
  const base = await listen(t, createServer(await createApp(db)));
  async function api(path, body, headers = {}, method = body ? 'POST' : 'GET') {
    const response = await fetch(base + '/api/' + path, {
      method, headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
    });
    const text = await response.text();
    const data = JSON.parse(path === 'stream' ? text.split('data: ')[1] : text);
    return { status: response.status, headers: response.headers, data };
  }
  return { db, rows, api };
}

test('public state, SSE and nested snapshots omit claim phones and old and new booking identifiers', async t => {
  const { api, rows } = await setup(t);
  const startTime = Date.now() + 60000;
  const result = await api('bookings', {
    laneId, vehicleType: '2W', vehicleReg: 'MH31XY1234', driverName: 'Test Driver',
    driverMobile: mobile, startTime, endTime: startTime + 3600000,
  });
  assert.equal(result.status, 201);
  const { booking, qrToken, state } = result.data;
  const cancel = await api(`bookings/${booking.id}/cancel`, { qrToken });
  assert.equal(cancel.status, 200);
  assert.ok(rows.audit_logs.some(row => row.target_id === booking.id));
  for (const snapshot of [state, cancel.data.state, (await api('state')).data, (await api('stream')).data]) {
    assert.equal('phone' in snapshot.claims[0], false);
    assert.ok(snapshot.events.length > 0);
    for (const value of [mobile, booking.id, booking.vehicleReg, qrToken, 'MH31OLD', 'BKG-OLD']) {
      assert.equal(JSON.stringify(snapshot).includes(value), false);
    }
  }
});

test('checkout requires the matching browser cookie and cannot be replayed', async t => {
  const { api, rows } = await setup(t);
  rows.lanes[0].fee_type = 'free';
  const checkIn = () => api('checkin', { laneId, vehicleType: '2W', driverLabel: 'private-label' });
  const first = await checkIn();
  const second = await checkIn();
  assert.equal(first.status, 200);
  const checkInId = first.data.checkIn.id;
  const header = first.headers.get('set-cookie');
  for (const attribute of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/api/checkout', 'Max-Age=3600']) {
    assert.ok(header.includes(attribute));
  }
  const cookie = header.split(';')[0];
  const [name, token] = cookie.split('=');
  assert.equal(rows.check_ins[0].checkout_token_hash, hash(token));
  assert.equal(JSON.stringify(first.data).includes(token), false);
  assert.doesNotMatch(JSON.stringify((await api('state')).data), /private-label|checkout_token_hash/);
  const otherToken = second.headers.get('set-cookie').split(';')[0].split('=')[1];
  assert.equal((await api('checkout', { checkInId })).status, 403);
  assert.equal((await api('checkout', { checkInId }, { cookie: name + '=' + otherToken })).status, 403);
  assert.equal(rows.check_ins.length, 2);
  const success = await api('checkout', { checkInId }, { cookie });
  assert.equal(success.status, 200);
  assert.match(success.headers.get('set-cookie'), /Expires=Thu, 01 Jan 1970/);
  assert.equal((await api('checkout', { checkInId }, { cookie })).status, 403);
  assert.deepEqual(rows.check_ins.map(row => row.id), [second.data.checkIn.id]);
});

test('production blocks setup and database passcodes, and binds sessions to the environment passcode', async t => {
  const { db, api } = await setup(t);
  const passcode = randomBytes(24).toString('hex');
  assert.deepEqual((await api('admin/auth/status')).data, { configured: false, envManaged: true, authenticated: false });
  assert.equal((await api('admin/auth/setup', { passcode })).status, 403);
  assert.equal((await api('admin/auth/login', { passcode })).status, 503);
  assert.equal((await db.verifyAdminPasscode(passcode)).ok, false);
  process.env.ADMIN_PASSCODE = passcode;
  assert.equal((await api('admin/auth/setup', { passcode })).status, 403);
  const login = await api('admin/auth/login', { passcode });
  assert.equal(login.status, 200);
  assert.ok(await db.isAdminSessionValid(login.data.token));
  process.env.ADMIN_PASSCODE = randomBytes(24).toString('hex');
  assert.equal(await db.isAdminSessionValid(login.data.token), false);
  process.env.ADMIN_PASSCODE = '';
  assert.equal(await db.isAdminSessionValid(login.data.token), false);
});

test('self-registered Captains need admin approval for OTP, reporting and QR routes', async t => {
  const { api, rows } = await setup(t);
  Object.assign(process.env, { NODE_ENV: 'development', VERCEL: '', VERCEL_ENV: '', ALLOW_PREVIEW_OTP: 'true' });
  const result = await api('captain/register', { ...registration, isActive: true, approvalPending: false });
  assert.equal(result.status, 201);
  const { id, isActive, approvalPending } = result.data.captain;
  assert.equal(isActive, false);
  assert.equal(approvalPending, true);
  assert.equal((await api('captain/otp/send', { mobile })).status, 403);
  assert.equal((await api('captain/mobile-check?mobile=' + mobile)).data.active, false);
  rows.captain_sessions.push({ captain_id: id, token_hash: hash('stale'), expires_at: Date.now() + 30000 });
  const headers = { authorization: 'Bearer stale' };
  for (const path of ['report', 'captain/qr/verify', 'captain/qr/approve', 'captain/qr/start', 'captain/qr/reject']) {
    assert.equal((await api(path, {}, headers)).status, 401);
  }
  const path = 'admin/captains/' + id;
  assert.equal((await api(path, { isActive: true }, headers, 'PATCH')).status, 401);
  const passcode = process.env.ADMIN_PASSCODE = randomBytes(24).toString('hex');
  const admin = await api('admin/auth/login', { passcode });
  const adminHeaders = { authorization: 'Bearer ' + admin.data.token };
  const approved = await api(path, { isActive: true }, adminHeaders, 'PATCH');
  assert.equal(approved.data.captain.approvalPending, false);
  const code = await api('captain/otp/send', { mobile });
  assert.match(code.data.previewOtp, /^\d{6}$/);
  const verify = () => api('captain/otp/verify', { mobile, otp: code.data.previewOtp });
  const login = await verify();
  assert.equal(login.status, 200);
  assert.equal((await verify()).status, 400);
  const captain = { authorization: 'Bearer ' + login.data.token };
  assert.equal((await api('report', { laneId, status: 'EMPTY' }, captain)).status, 200);
  assert.equal((await api('captain/qr/verify', { qrToken: 'missing' }, captain)).status, 404);
  await api(path, { isActive: false }, adminHeaders, 'PATCH');
  assert.equal((await api('report', { laneId, status: 'EMPTY' }, captain)).status, 401);
});

test('missing or failed SMS never reveals an OTP, even if ALLOW_PREVIEW_OTP and a broken gateway coexist', async t => {
  const { api, rows } = await setup(t);
  rows.captains.push({ mobile, is_active: true, approval_pending: false });
  const send = () => api('captain/otp/send', { mobile });
  for (const mode of ['', 'TRUE', 'true']) {
    process.env.ALLOW_PREVIEW_OTP = mode;
    const missing = await send();
    assert.equal(missing.status, 503);
    assert.equal('previewOtp' in missing.data, false);
  }
  Object.assign(process.env, { NODE_ENV: 'development', VERCEL: '', VERCEL_ENV: '', ALLOW_PREVIEW_OTP: 'true' });
  let status = 503;
  process.env.SMS_WEBHOOK_URL = await listen(t, createServer((_req, res) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: false }));
  }));
  for (status of [503, 200]) {
    const failed = await send();
    assert.equal(failed.status, 502);
    assert.equal('previewOtp' in failed.data, false);
    assert.ok(rows.otp_challenges.at(-1).consumed);
    rows.otp_challenges.at(-1).created_at -= 31000;
  }
});

test('admin login and both OTP send paths enforce limits with Retry-After', async t => {
  const { api } = await setup(t);
  process.env.ADMIN_PASSCODE = randomBytes(24).toString('hex');
  const login = () => api('admin/auth/login', { passcode: 'wrong' });
  for (let i = 0; i < 5; i++) {
    assert.equal((await login()).status, 401);
    assert.equal((await api('captain/mobile-check?mobile=' + mobile)).status, 200);
  }
  for (const result of [await login(), await api('captain/otp/send', { mobile })]) {
    assert.equal(result.status, 429);
    assert.equal(result.headers.get('retry-after'), String(result.data.retryAfterSec));
    assert.ok(result.data.retryAfterSec > 0);
  }
});

test('admin-created Captains can use a working SMS gateway without a preview', async t => {
  const { api, rows } = await setup(t);
  const passcode = process.env.ADMIN_PASSCODE = randomBytes(24).toString('hex');
  const admin = await api('admin/auth/login', { passcode });
  const headers = { authorization: 'Bearer ' + admin.data.token };
  const created = await api('admin/captains', registration, headers);
  assert.equal(created.status, 201);
  assert.equal(created.data.captain.isActive, true);
  assert.equal(created.data.captain.approvalPending, false);

  process.env.SMS_WEBHOOK_URL = await listen(t, createServer((_req, res) => {
    res.writeHead(204);
    res.end();
  }));
  const sent = await api('captain/otp/send', { mobile });
  assert.equal(sent.status, 200);
  assert.equal(sent.data.deliveryMode, 'sms_gateway');
  assert.equal('previewOtp' in sent.data, false);
  assert.equal(rows.otp_challenges[0].consumed, false);
  const cooldown = await api('captain/otp/send', { mobile });
  assert.equal(cooldown.status, 429);
  assert.ok(cooldown.data.retryAfterSec > 0);
});

test('production ignores an existing local setup and its session', async t => {
  const { api, rows } = await setup(t);
  rows.lanes[0].fee_type = 'free';
  Object.assign(process.env, { NODE_ENV: 'development', VERCEL: '', VERCEL_ENV: '' });
  const passcode = randomBytes(24).toString('hex');
  const local = await api('admin/auth/setup', { passcode });
  assert.equal(local.status, 201);
  const headers = { authorization: 'Bearer ' + local.data.token };
  assert.equal((await api('admin/auth/status', undefined, headers)).data.authenticated, true);
  process.env.NODE_ENV = 'production';
  assert.equal((await api('admin/auth/login', { passcode })).status, 503);
  assert.equal((await api('admin/auth/status', undefined, headers)).data.authenticated, false);
  process.env.ADMIN_PASSCODE = randomBytes(24).toString('hex');
  assert.equal((await api('admin/auth/login', { passcode })).status, 401);
  assert.equal((await api('admin/auth/status', undefined, headers)).data.authenticated, false);
});

test('public POST endpoints enforce rate limits per device id and IP, and ADMIN_PASSCODE blocks setup in dev', async t => {
  const { api, rows } = await setup(t);
  rows.lanes[0].fee_type = 'free';
  Object.assign(process.env, { NODE_ENV: 'development', VERCEL: '', VERCEL_ENV: '', ADMIN_PASSCODE: 'dev-secret-123' });
  assert.equal((await api('admin/auth/setup', { passcode: 'another-passcode' })).status, 403);

  const deviceHeaders = { 'x-device-id': 'device-test-123456' };
  for (let i = 0; i < 15; i++) {
    const res = await api('checkin', { laneId, vehicleType: '2W' }, deviceHeaders);
    assert.ok(res.status === 200 || res.status === 409);
  }
  const blockedCheckin = await api('checkin', { laneId, vehicleType: '2W' }, deviceHeaders);
  assert.equal(blockedCheckin.status, 429);
  assert.equal(blockedCheckin.data.code, 'RATE_LIMITED');
  assert.ok(Number(blockedCheckin.headers.get('retry-after')) > 0);
});

test('free lanes reject bookings and availability checks, and ?fee=free filters lanes', async t => {
  const { api, rows } = await setup(t);
  rows.lanes[0].fee_type = 'free';
  rows.lanes.push({
    id: 'paid-lane', name: 'Paid Lane', area: 'Sadar', center: [21.16, 79.08], rule: 'all_days',
    capacity_2w: 10, capacity_4w: 10, captain_status: 'EMPTY', last_reported_at: Date.now(), fee_type: 'reservable',
  });
  const freeList = await api('lanes?fee=free');
  assert.equal(freeList.status, 200);
  assert.deepEqual(freeList.data.lanes.map(l => l.id), [laneId]);

  const startTime = Date.now() + 60000;
  const avail = await api(`bookings/availability?laneId=${laneId}&vehicleType=2W&startTime=${startTime}&endTime=${startTime + 3600000}`);
  assert.equal(avail.status, 400);
  assert.equal(avail.data.code, 'FREE_LANE_NO_BOOKING');

  const book = await api('bookings', {
    laneId, vehicleType: '2W', vehicleReg: 'MH31XY1234', driverName: 'Test Driver',
    driverMobile: mobile, startTime, endTime: startTime + 3600000,
  });
  assert.equal(book.status, 400);
  assert.equal(book.data.code, 'FREE_LANE_NO_BOOKING');
});

test('demo endpoints never weaken real admin or allow demo captain in production', async t => {
  const { api } = await setup(t);
  process.env.DEMO_ADMIN_PASSCODE = 'demo-only-pass';
  process.env.ALLOW_PREVIEW_OTP = 'true';
  assert.equal((await api('demo/captain/login', {})).status, 403);
  process.env.ADMIN_PASSCODE = 'real-admin-pass';
  assert.equal((await api('demo/admin/login', { passcode: 'demo-only-pass' })).status, 403);
});

test('intent API limits each device to one lane, returns alternatives and keeps device hashes private', async t => {
  const { api, rows } = await setup(t);
  const lane = rows.lanes[0];
  lane.fee_type = 'free';
  lane.capacity_4w = 1;
  rows.lanes.push({ ...lane, id: 'near', center: [21.161, 79.08] }, { ...lane, id: 'far', center: [21.165, 79.08] });
  const first = { 'x-device-id': 'driver-test-01' };
  const second = { 'x-device-id': 'driver-test-02' };
  const path = 'lanes/' + laneId + '/intent';
  const intent = { vehicleType: '4W' };
  assert.equal((await api(path, { ...intent, source: 'INVALID' }, first)).status, 400);
  assert.equal((await api(path, intent, first)).data.lane.enRoute4W, 1);
  const busy = await api(path, intent, second);
  assert.equal(busy.data.lane.enRoute4W, 2);
  assert.equal(busy.data.lane.demandLevel, 'HIGH_CONTENTION');
  assert.deepEqual(busy.data.alternatives.map(item => item.id), ['near', 'far']);
  await api('lanes/near/intent', intent, first);
  await api(path, undefined, first, 'DELETE');
  const state = (await api('state')).data;
  assert.deepEqual(state.lanes.map(item => item.enRoute4W), [1, 1, 0]);
  for (const row of rows.lane_intents) {
    assert.match(row.device_hash, /^[a-f0-9]{64}$/);
    assert.ok(!JSON.stringify(state).includes(row.device_hash));
  }
  await api(path, undefined, second, 'DELETE');
  assert.equal((await api('state')).data.lanes[0].enRoute4W, 0);
  for (let i = 0; i < 28; i++) await api(path, intent, second);
  assert.equal((await api(path, intent, second)).status, 429);
});

test('full check-ins and bookings both return two alternatives on RPC conflict', async t => {
  const { api, rows } = await setup(t);
  const lane = rows.lanes[0];
  rows.lanes.push({ ...lane, id: 'near' }, { ...lane, id: 'other' });
  lane.capacity_2w = 0;
  const startTime = Date.now() + 60000;
  const booking = await api('bookings', {
    laneId, vehicleType: '2W', vehicleReg: 'MH31XY1234', driverName: 'Test Driver',
    driverMobile: mobile, startTime, endTime: startTime + 3600000,
  });
  lane.fee_type = 'free';
  const checkin = await api('checkin', { laneId, vehicleType: '2W' });
  for (const result of [booking, checkin]) {
    assert.equal(result.status, 409);
    assert.deepEqual(result.data.alternatives.map(item => item.id), ['near', 'other']);
  }
});

test('WhatsApp and voice suggest a paid option when free lanes are saturated', async t => {
  const { api, rows } = await setup(t);
  const lane = rows.lanes[0];
  rows.lanes.push({ ...lane, id: 'paid', name: 'Paid Lane' });
  lane.fee_type = 'free';
  lane.capacity_4w = 1;
  await api('lanes/' + laneId + '/intent', { vehicleType: '4W' }, { 'x-device-id': 'driver-test-01' });
  const message = await api('whatsapp', { message: 'PARK 4W' }, { 'x-device-id': 'driver-test-02' });
  assert.equal(message.data.lane.id, 'paid');
  assert.match(message.data.reply, /paid/i);
  const voice = await api('ai/assist', { transcript: 'find free car parking in Sadar' }, { 'x-device-id': 'driver-test-03' });
  assert.equal(voice.data.laneId, 'paid');
  assert.match(voice.data.spokenReply, /paid/i);
  assert.deepEqual(rows.lane_intents.map(item => item.source), ['WEB', 'WHATSAPP', 'VOICE']);
});
