import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSeedLanes } from '../../shared/seedData.ts';
import { AREA_CENTERS } from '../../shared/types.ts';
import { computeLaneState } from '../../shared/occupancy.ts';
import { parkingTypeFor } from '../src/lib/parkingType.ts';
import { parseVoiceIntent } from '../src/lib/voiceIntent.ts';

test('paid results include reservable lanes and exclude free parking', () => {
  assert.equal(parkingTypeFor('reservable'), 'paid');
  assert.equal(parkingTypeFor('paid'), 'paid');
  assert.equal(parkingTypeFor('free'), 'free');
});

test('each area has three distinct free lanes and a paid sample on both date parities', () => {
  const lanes = createSeedLanes();
  assert.equal(new Set(lanes.map((lane) => lane.id)).size, lanes.length);
  for (const area of Object.keys(AREA_CENTERS)) {
    const free = lanes.filter((lane) => lane.area === area && lane.feeType === 'free');
    assert.ok(new Set(free.map((lane) => lane.center.join(','))).size >= 3, area);
    const paid = lanes.find((lane) => lane.area === area && lane.feeType === 'paid');
    assert.ok(paid, area);
    for (const lane of [...free, paid]) {
      if (lane.lastReportedAt === 0) {
        assert.equal(lane.feeVerified, false);
        assert.match(lane.feeNote, /^\[Sample data\]/);
      }
      for (const parity of ['ODD', 'EVEN']) {
        const result = computeLaneState(lane, [], parity);
        assert.ok(result.isLegalToday);
        assert.ok(result.free2W > 0 && result.free4W > 0);
      }
    }
  }
});

test('voice searches distinguish paid, free and unspecified parking in all three languages', () => {
  for (const phrase of ['paid parking in Sadar', 'सदर में पेड पार्किंग', 'सदर सशुल्क पार्किंग']) {
    assert.equal(parseVoiceIntent(phrase).fee, 'paid');
  }
  for (const phrase of ['free parking', 'मुफ्त पार्किंग', 'मोफत पार्किंग']) {
    assert.equal(parseVoiceIntent(phrase).fee, 'free');
  }
  assert.equal(parseVoiceIntent('car parking in Sadar').fee, undefined);
});
