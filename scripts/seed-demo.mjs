import crypto from 'node:crypto';
import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getSupabaseAdmin } from '../server/src/supabase.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');
dotenv.config({ quiet: true, path: path.resolve(PROJECT_ROOT, '.env') });
dotenv.config({ quiet: true, path: path.resolve(PROJECT_ROOT, 'server/.env') });

const SAMPLE_PREFIX = 'sample-';
const SAMPLE_NOTE_PREFIX = '[Sample data]';
const CHECKIN_TTL_MS = 60 * 60 * 1000;

async function removeSampleData() {
  const client = getSupabaseAdmin();
  const [chkRes, recRes, evtRes, lanesRes] = await Promise.all([
    client.from('check_ins').delete({ count: 'exact' }).like('id', `${SAMPLE_PREFIX}%`),
    client.from('parking_records').delete({ count: 'exact' }).like('id', `${SAMPLE_PREFIX}%`),
    client.from('system_events').delete({ count: 'exact' }).like('id', `${SAMPLE_PREFIX}%`),
    client
      .from('lanes')
      .update({ last_captain_note: null })
      .like('last_captain_note', `${SAMPLE_NOTE_PREFIX}%`),
  ]);

  for (const res of [chkRes, recRes, evtRes, lanesRes]) {
    if (res.error) throw new Error(res.error.message);
  }
  console.log(
    `Removed sample demo data (check_ins=${chkRes.count ?? 0}, parking_records=${recRes.count ?? 0}, system_events=${evtRes.count ?? 0}).`
  );
}

async function seedSampleData() {
  const client = getSupabaseAdmin();
  await removeSampleData();

  const { data: lanes, error: lanesErr } = await client
    .from('lanes')
    .select('id, name, area, capacity_2w, capacity_4w')
    .order('sort_order', { ascending: true });
  if (lanesErr) throw new Error(lanesErr.message);
  if (!lanes || lanes.length === 0) {
    throw new Error('No lanes found in public.lanes.');
  }

  const now = Date.now();
  const min = 60 * 1000;
  const confirmedCut = Math.max(1, Math.ceil(lanes.length * 0.6));
  const statuses = ['EMPTY', 'HALF', 'EMPTY', 'HALF', 'FULL'];
  const records = [];
  const checkIns = [];
  const events = [];

  for (let i = 0; i < lanes.length; i++) {
    const lane = lanes[i];
    const isConfirmed = i < confirmedCut;
    const ageMin = isConfirmed ? 4 + (i * 8) % 48 : 95 + i * 20;
    const reportedAt = now - ageMin * min;
    const captainStatus = statuses[i % statuses.length];

    const { error: updErr } = await client
      .from('lanes')
      .update({
        captain_status: captainStatus,
        last_reported_at: reportedAt,
        last_captain_note: isConfirmed ? `${SAMPLE_NOTE_PREFIX} Demo occupancy check` : null,
      })
      .eq('id', lane.id);
    if (updErr) throw new Error(updErr.message);

    if (isConfirmed) {
      records.push({
        id: `${SAMPLE_PREFIX}rec-${i + 1}`,
        record_type: 'REPORT',
        lane_id: lane.id,
        lane_name: lane.name,
        area: lane.area,
        status: captainStatus,
        captain_id: 'cap-seed-1',
        captain_name: 'Rajesh Deshmukh',
        note: `${SAMPLE_NOTE_PREFIX} ${captainStatus} report`,
        created_at: reportedAt,
      });
    }
  }

  for (let j = 0; j < 7; j++) {
    const lane = lanes[j % lanes.length];
    const vehicleType = j % 2 === 0 ? '2W' : '4W';
    const createdAt = now - (5 + j * 7) * min;
    const checkInId = `${SAMPLE_PREFIX}chk-${j + 1}`;
    checkIns.push({
      id: checkInId,
      checkout_token_hash: crypto.createHash('sha256').update(`${checkInId}-${now}`).digest('hex'),
      lane_id: lane.id,
      lane_name: lane.name,
      vehicle_type: vehicleType,
      driver_label: `${SAMPLE_NOTE_PREFIX} ${vehicleType}`,
      created_at: createdAt,
      expires_at: createdAt + CHECKIN_TTL_MS,
    });
    records.push({
      id: `${SAMPLE_PREFIX}rec-chk-${j + 1}`,
      record_type: 'CHECKIN',
      lane_id: lane.id,
      lane_name: lane.name,
      area: lane.area,
      vehicle_type: vehicleType,
      note: `${SAMPLE_NOTE_PREFIX} Demo check-in`,
      created_at: createdAt,
    });
    events.push({
      id: `${SAMPLE_PREFIX}evt-${j + 1}`,
      category: 'CHECKIN',
      is_public: true,
      title: `${SAMPLE_NOTE_PREFIX} Driver parked at ${lane.name}`,
      detail: `${vehicleType} · ${lane.area}`,
      lane_id: lane.id,
      timestamp: createdAt,
    });
  }

  const { error: recErr } = await client.from('parking_records').insert(records);
  if (recErr) throw new Error(recErr.message);
  const { error: chkErr } = await client.from('check_ins').insert(checkIns);
  if (chkErr) throw new Error(chkErr.message);
  const { error: evtErr } = await client.from('system_events').insert(events);
  if (evtErr) throw new Error(evtErr.message);

  console.log(
    `Seeded ${records.length} sample reports/records and ${checkIns.length} sample check-ins across ${lanes.length} lanes (${confirmedCut} confirmed, ${lanes.length - confirmedCut} estimated).`
  );
}

const isRemove = process.argv.includes('--remove');
(isRemove ? removeSampleData() : seedSampleData()).catch((err) => {
  console.error('[seed-demo] Failed:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
