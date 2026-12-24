import type { ParkingType } from './parkingType.ts';
import type { AreaId, ComputedLane, VehicleType } from '../../../shared/types.ts';
import {
  normalizeVoiceTranscript,
  parseWebsiteVoiceCommand,
  pickBestVoiceTranscript,
  WEBSITE_VOICE_VOCABULARY,
  type ParsedVoiceCommand,
  type VoiceLocaleTarget,
} from '../../../shared/voiceCommands.ts';

export { normalizeVoiceTranscript, pickBestVoiceTranscript, WEBSITE_VOICE_VOCABULARY };
export type { ParsedVoiceCommand };

export interface VoiceIntent {
  area: AreaId | null;
  vehicleType: VehicleType | null;
  freeOnly: boolean;
  fee?: ParkingType;
  nearMe: boolean;
  missing: 'AREA_OR_NEAR' | 'VEHICLE' | null;
}

export function parseFullVoiceCommand(
  transcript: string,
  lanes?: ComputedLane[],
  locale: VoiceLocaleTarget = 'en',
  lat?: number,
  lng?: number
): ParsedVoiceCommand {
  return parseWebsiteVoiceCommand(transcript, lanes, locale, lat, lng);
}

export function parseVoiceIntent(transcript: string): VoiceIntent {
  const parsed = parseWebsiteVoiceCommand(transcript);
  const area: AreaId | null = parsed.areaExplicit && parsed.area !== 'ALL' ? parsed.area : null;
  const vehicleType: VehicleType | null = parsed.vehicleExplicit ? parsed.vehicleType : null;
  const freeOnly = parsed.fee === 'free';

  let missing: VoiceIntent['missing'] = null;
  if (!area && !parsed.nearMe) {
    missing = 'AREA_OR_NEAR';
  } else if (!vehicleType) {
    missing = 'VEHICLE';
  }

  return {
    area,
    vehicleType,
    freeOnly,
    fee: parsed.fee === 'free' ? 'free' : parsed.fee === 'paid' ? 'paid' : undefined,
    nearMe: parsed.nearMe,
    missing,
  };
}
