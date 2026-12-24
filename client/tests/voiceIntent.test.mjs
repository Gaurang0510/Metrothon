import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseVoiceIntent } from '../src/lib/voiceIntent.ts';

const ENGLISH_PHRASES = [
  ['Find free bike parking in Sitabuldi', { area: 'Sitabuldi', vehicleType: '2W', freeOnly: true, missing: null }],
  ['Car parking near me', { area: null, vehicleType: '4W', nearMe: true, missing: null }],
  ['Scooter spot in Dharampeth', { area: 'Dharampeth', vehicleType: '2W', freeOnly: false, missing: null }],
  ['Sadar four wheeler parking', { area: 'Sadar', vehicleType: '4W', missing: null }],
  ['Free 2w parking nearby', { vehicleType: '2W', freeOnly: true, nearMe: true, missing: null }],
  ['4w parking in Sitabuldi', { area: 'Sitabuldi', vehicleType: '4W', missing: null }],
  ['Nearest free car spot', { vehicleType: '4W', freeOnly: true, nearMe: true, missing: null }],
  ['Two-wheeler in Sadar', { area: 'Sadar', vehicleType: '2W', missing: null }],
  ['Parking in Dharampeth', { area: 'Dharampeth', vehicleType: null, missing: 'VEHICLE' }],
  ['Find bike parking', { area: null, nearMe: false, vehicleType: '2W', missing: 'AREA_OR_NEAR' }],
];

const HINDI_PHRASES = [
  ['सीताबर्डी में बाइक पार्किंग', { area: 'Sitabuldi', vehicleType: '2W', missing: null }],
  ['सीताबल्डी में फ्री स्कूटर पार्किंग', { area: 'Sitabuldi', vehicleType: '2W', freeOnly: true, missing: null }],
  ['धरमपेठ में कार पार्किंग', { area: 'Dharampeth', vehicleType: '4W', missing: null }],
  ['धरमपेट के पास दोपहिया', { area: 'Dharampeth', vehicleType: '2W', missing: null }],
  ['सदर में चारपहिया पार्किंग', { area: 'Sadar', vehicleType: '4W', missing: null }],
  ['मेरे पास मुफ्त गाड़ी पार्किंग', { vehicleType: '4W', freeOnly: true, nearMe: true, missing: null }],
  ['मेरे पास बाइक के लिए जगह', { vehicleType: '2W', nearMe: true, missing: null }],
  ['सदर में फ्री पार्किंग', { area: 'Sadar', freeOnly: true, vehicleType: null, missing: 'VEHICLE' }],
  ['पास में मुफ़्त कार पार्किंग', { vehicleType: '4W', freeOnly: true, nearMe: true, missing: null }],
  ['स्कूटर पार्क करना है', { vehicleType: '2W', area: null, nearMe: false, missing: 'AREA_OR_NEAR' }],
];

const MARATHI_PHRASES = [
  ['सीताबर्डी मध्ये दुचाकी पार्किंग', { area: 'Sitabuldi', vehicleType: '2W', missing: null }],
  ['सीताबल्डीत मोफत बाइक जागा', { area: 'Sitabuldi', vehicleType: '2W', freeOnly: true, missing: null }],
  ['धरमपेठ मध्ये चारचाकी पार्किंग', { area: 'Dharampeth', vehicleType: '4W', missing: null }],
  ['धरमपेट जवळ स्कूटर पार्किंग', { area: 'Dharampeth', vehicleType: '2W', nearMe: true, missing: null }],
  ['सदर मध्ये कार पार्किंग', { area: 'Sadar', vehicleType: '4W', missing: null }],
  ['माझ्या जवळ मोफत दुचाकी पार्किंग', { vehicleType: '2W', freeOnly: true, nearMe: true, missing: null }],
  ['माझ्या जवळ गाडी पार्क करायची आहे', { vehicleType: '4W', nearMe: true, missing: null }],
  ['सदर येथे मोफत पार्किंग', { area: 'Sadar', freeOnly: true, vehicleType: null, missing: 'VEHICLE' }],
  ['जवळपास चारचाकी जागा', { vehicleType: '4W', nearMe: true, missing: null }],
  ['दुचाकी पार्किंग हवी आहे', { vehicleType: '2W', area: null, nearMe: false, missing: 'AREA_OR_NEAR' }],
];

test('parseVoiceIntent handles 10+ English phrases', () => {
  for (const [phrase, expected] of ENGLISH_PHRASES) {
    const actual = parseVoiceIntent(phrase);
    for (const [k, v] of Object.entries(expected)) {
      assert.equal(actual[k], v, `Failed on "${phrase}" field ${k}`);
    }
  }
});

test('parseVoiceIntent handles 10+ Hindi phrases', () => {
  for (const [phrase, expected] of HINDI_PHRASES) {
    const actual = parseVoiceIntent(phrase);
    for (const [k, v] of Object.entries(expected)) {
      assert.equal(actual[k], v, `Failed on "${phrase}" field ${k}`);
    }
  }
});

test('parseVoiceIntent handles 10+ Marathi phrases', () => {
  for (const [phrase, expected] of MARATHI_PHRASES) {
    const actual = parseVoiceIntent(phrase);
    for (const [k, v] of Object.entries(expected)) {
      assert.equal(actual[k], v, `Failed on "${phrase}" field ${k}`);
    }
  }
});
