import type { ParkingType } from './parkingType';
import type { AreaId, VehicleType } from '../../../shared/types';

export interface VoiceIntent {
  area: AreaId | null;
  vehicleType: VehicleType | null;
  freeOnly: boolean;
  fee?: ParkingType;
  nearMe: boolean;
  missing: 'AREA_OR_NEAR' | 'VEHICLE' | null;
}

const AREA_KEYWORDS: { area: AreaId; terms: string[] }[] = [
  { area: 'Sitabuldi', terms: ['sitabuldi', 'सीताबर्डी', 'सीताबल्डी', 'बर्डी'] },
  { area: 'Dharampeth', terms: ['dharampeth', 'धरमपेठ', 'धरमपेट'] },
  { area: 'Sadar', terms: ['sadar', 'सदर'] },
];

const TWO_WHEELER_TERMS = [
  'two-wheeler',
  'two wheeler',
  'twowheeler',
  '2w',
  'bike',
  'scooter',
  'scooty',
  'activa',
  'दोपहिया',
  'दुचाकी',
  'बाइक',
  'बाईक',
  'स्कूटर',
  'स्कुटर',
];

const FOUR_WHEELER_TERMS = [
  'four-wheeler',
  'four wheeler',
  'fourwheeler',
  '4w',
  'car',
  'gaadi',
  'gadi',
  'चारपहिया',
  'चारचाकी',
  'गाड़ी',
  'गाडी',
  'कार',
];

const FREE_TERMS = ['free', 'फ्री', 'मुफ्त', 'मुफ़्त', 'मोफत'];

const PAID_TERMS = ['paid', 'पेड', 'सशुल्क', 'शुल्क वाली'];

const NEAR_ME_TERMS = [
  'near me',
  'nearby',
  'nearest',
  'around me',
  'close to me',
  'मेरे पास',
  'पास में',
  'नजदीक',
  'माझ्या जवळ',
  'जवळ',
  'जवळपास',
];

export function parseVoiceIntent(transcript: string): VoiceIntent {
  const text = transcript.trim().toLowerCase();

  let area: AreaId | null = null;
  for (const entry of AREA_KEYWORDS) {
    if (entry.terms.some((term) => text.includes(term))) {
      area = entry.area;
      break;
    }
  }

  let vehicleType: VehicleType | null = null;
  if (TWO_WHEELER_TERMS.some((term) => text.includes(term))) {
    vehicleType = '2W';
  } else if (FOUR_WHEELER_TERMS.some((term) => text.includes(term))) {
    vehicleType = '4W';
  }

  const freeOnly = FREE_TERMS.some((term) => text.includes(term));
  const nearMe = NEAR_ME_TERMS.some((term) => text.includes(term));

  let missing: VoiceIntent['missing'] = null;
  if (!area && !nearMe) {
    missing = 'AREA_OR_NEAR';
  } else if (!vehicleType) {
    missing = 'VEHICLE';
  }

  return {
    area,
    vehicleType,
    freeOnly,
    fee: freeOnly ? 'free' : PAID_TERMS.some((term) => text.includes(term)) ? 'paid' : undefined,
    nearMe,
    missing,
  };
}
