import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeLaneState, recommendBestLane } from '../../shared/occupancy.ts';
import { createSeedLanes } from '../../shared/seedData.ts';

const drivers = Array.from({ length: 40 }, (_, i) => 'driver-' + i);
test('40 drivers disperse consistently, discount incoming demand and avoid contention by vehicle', () => {
  const now = Date.now();
  const seed = { ...createSeedLanes(now)[0], capacity4W: 8, captainStatus: 'EMPTY', lastReportedAt: now };
  const lane = (id, enRoute4W = 0) => computeLaneState({ ...seed, id }, [], 'EVEN', now, [], { enRoute2W: 0, enRoute4W });
  const pick = (list, key) => recommendBestLane(list, '4W', 'ALL', ...seed.center, key).id;
  const choices = [lane('a'), lane('b'), lane('c')];
  const routes = drivers.map(key => pick(choices, key));
  assert.equal(new Set(routes).size, 3);
  assert.deepEqual(drivers.map(key => pick([...choices].reverse(), key)), routes);
  const busy = lane('a', 6);
  assert.equal(busy.free4W, 6);
  assert.equal(busy.effectiveFree4W, 2);
  assert.equal(busy.effectiveFree2W, busy.free2W);
  assert.equal(busy.demandLevel, 'HIGH_CONTENTION');
  assert.equal(lane('a', 40).effectiveFree4W, 0);
  assert.ok(drivers.every(key => pick([busy, ...choices.slice(1)], key) !== 'a'));
});

// Exercise real row locks in a fresh, socket-only cluster. Never connect to the app database.
test('40 concurrent claims, intent replacement, expiry and arrival in PostgreSQL', async t => {
  for (const command of ['initdb', 'pg_ctl', 'psql']) {
    try { execFileSync(command, ['--version']); }
    catch { return t.skip('Install PostgreSQL tools to run the database race test'); }
  }
  if (process.getuid?.() === 0) return t.skip('initdb requires a non-root user');
  const dir = mkdtempSync(join(tmpdir(), 'gp-test-'));
  const cluster = join(dir, 'db');
  const run = promisify(execFile);
  const args = ['-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-h', dir, '-U', 'postgres', '-d', 'postgres'];
  const sql = async query => (await run('psql', [...args, '-c', query])).stdout.trim();
  await run('initdb', ['-U', 'postgres', '-D', cluster, '--auth=trust', '--no-locale', '--encoding=UTF8']);
  await run('pg_ctl', ['-D', cluster, '-l', join(dir, 'log'), '-o', "-k " + dir + " -c listen_addresses=''", 'start']);
  t.after(async () => {
    await run('pg_ctl', ['-D', cluster, 'stop']);
    rmSync(dir, { recursive: true, force: true });
  });
  await sql('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS');
  for (const migration of [
    '20261219061627_init_gullypass_schema', '20261224090000_phase1_security',
    '20261224120000_free_parking_fee_types', '20261224140000_pilot_parking_lanes',
    '20261225090000_lane_intents_atomic_capacity',
  ]) {
    const path = fileURLToPath(new URL('../../supabase/migrations/' + migration + '.sql', import.meta.url));
    await run('psql', [...args, '-f', path]);
  }
  await sql('UPDATE lanes SET capacity_4w = 6');
  // Supabase grants its backend role access to the original application tables.
  await sql('GRANT SELECT, UPDATE ON lanes TO service_role; GRANT SELECT, INSERT ON bookings, check_ins TO service_role');
  for (const role of ['anon', 'authenticated']) {
    assert.equal(await sql(`SELECT has_table_privilege('${role}', 'lane_intents', 'SELECT')`), 'f');
    assert.equal(await sql(`SELECT has_function_privilege('${role}', 'create_booking_atomic(jsonb,integer)', 'EXECUTE')`), 'f');
  }
  const free = 'sitabuldi-free-annex';
  const paid = 'sitabuldi-paid-demo';
  const now = Date.now();
  const end = now + 3600000;
  function claim(id, booking, start = now) {
    const row = { id, vehicle_type:'4W', created_at:now, lane_name:'Test', lane_id: booking ? paid : free };
    if (booking) {
      Object.assign(row, { area:'Sitabuldi', vehicle_reg:id, driver_name:'Test', driver_mobile:'0000000000',
        start_time:start, end_time:start + 3600000, duration_minutes:60, amount_inr:30,
        payment_status:'PAID', qr_token_hash:id, qr_token_preview:id, status:'CONFIRMED', updated_at:now });
      return "SET ROLE service_role; SELECT (create_booking_atomic('" + JSON.stringify(row) + "')).id";
    }
    Object.assign(row, { driver_label:'Test', checkout_token_hash:id, expires_at:end });
    return "SET ROLE service_role; SELECT create_checkin_atomic('" + JSON.stringify(row) + "', '" + id + "')";
  }
  const register = (lane, device) => sql("SET ROLE service_role; SELECT register_lane_intent('" + lane + "', '4W', '" + device + "', 'WEB')");
  await Promise.all([register(free, 'same'), register(paid, 'same')]);
  assert.equal(await sql("SELECT count(*) FROM lane_intents WHERE status='ACTIVE'"), '1');
  assert.equal(await sql('SELECT bool_and(expires_at - created_at BETWEEN 600000 AND 720000) FROM lane_intents'), 't');
  await sql("UPDATE lane_intents SET created_at=1, expires_at=2 WHERE status='ACTIVE'");
  assert.equal(await sql('SELECT count(*) FROM lane_demand()'), '0');
  await register(free, 'same');
  assert.equal(await sql("SELECT count(*) FROM lane_intents WHERE status='EXPIRED'"), '1');
  await Promise.all(drivers.map(id => register(free, id)));
  assert.equal(await sql('SELECT en_route_4w FROM lane_demand()'), '41');
  for (const booking of [false, true]) {
    const results = await Promise.allSettled(drivers.map(id => sql(claim(id, booking))));
    for (const result of results) {
      if (result.status === 'rejected') assert.match(result.reason.stderr, /LANE_FULL/);
    }
    assert.equal(results.filter(result => result.status === 'fulfilled').length, 6);
    assert.equal(await sql('SELECT count(*) FROM ' + (booking ? 'bookings' : 'check_ins')), '6');
  }
  assert.equal(await sql("SELECT count(*) FROM lane_intents WHERE status='ARRIVED'"), '6');
  assert.equal(await sql("SELECT en_route_4w FROM lane_demand()"), '35');
  assert.equal(await sql(claim('adjacent', true, end)), 'adjacent');
  // If a lane switches to paid, the earlier check-ins still occupy its spaces.
  await sql(`UPDATE lanes SET fee_type='paid' WHERE id='${free}'`);
  await assert.rejects(sql(claim('mixed', true).replace(paid, free)), /LANE_FULL/);
  await assert.rejects(sql(claim('ad-jacent', true, end)), /VEHICLE_OVERLAP/);
});
