import type { AreaId, ComputedLane, VehicleType } from './types.ts';
import { recommendBestLane } from './occupancy.ts';

export type VoiceAction =
  | 'SEARCH'
  | 'FIND_NEAREST'
  | 'RESERVE'
  | 'CHECK_IN'
  | 'CHECK_OUT'
  | 'DIRECTIONS'
  | 'DETAILS'
  | 'SHARE_WHATSAPP'
  | 'FILTER_OPEN'
  | 'SORT'
  | 'SHOW_BOOKINGS'
  | 'RESET'
  | 'NAVIGATE_PAGE'
  | 'SET_THEME'
  | 'SET_LOCALE'
  | 'OPEN_HELP'
  | 'VIEW_MODE'
  | 'ANSWER';

export type VoiceSortOption = 'RECOMMENDED' | 'NEAREST' | 'MOST_FREE' | 'CONFIDENCE';
export type VoicePageTarget = '/' | '/captain' | '/admin' | '/demo';
export type VoiceThemeTarget = 'light' | 'dark';
export type VoiceLocaleTarget = 'en' | 'hi' | 'mr';
export type VoiceViewTarget = 'MAP' | 'LIST';
export type VoiceHelpTourTarget = 'help' | 'driver' | 'captain' | 'admin';

export interface ParsedVoiceCommand {
  normalizedTranscript: string;
  action: VoiceAction;
  area: AreaId | 'ALL';
  areaExplicit: boolean;
  vehicleType: VehicleType;
  vehicleExplicit: boolean;
  fee: 'free' | 'paid' | null;
  nearMe: boolean;
  laneId: string | null;
  searchQuery: string | null;
  sortBy: VoiceSortOption | null;
  openOnly: boolean;
  targetPage: VoicePageTarget | null;
  targetTheme: VoiceThemeTarget | null;
  targetLocale: VoiceLocaleTarget | null;
  targetView: VoiceViewTarget | null;
  helpTour: VoiceHelpTourTarget | null;
  spokenReply: string;
}

const PHONETIC_REPLACEMENTS: Array<[RegExp, string]> = [
  [/\b(?:sita\s*buldi|sita\s*bulde|sitabulde|seeta\s*buldi|sita\s*building|sitabardi|sitabaldi|bardi)\b/gi, 'sitabuldi'],
  [/\b(?:dharam\s*peth|dharam\s*pet|dharma\s*peth|dharma\s*pet|dharampet|dharmapeth)\b/gi, 'dharampeth'],
  [/\b(?:sadhar|shadar|saddar)\b/gi, 'sadar'],
  [/\b(?:verity|varity|variety)\s*(?:square|chowk|chauk)\b/gi, 'variety square'],
  [/\b(?:central\s*bazar|central\s*bazaar\s*road|central\s*bajar)\b/gi, 'central bazaar'],
  [/\b(?:modi\s*(?:number|no\.?)\s*(?:3|three)|modi\s*three|modi\s*3)\b/gi, 'modi no 3'],
  [/\b(?:jhanda\s*chowk|jhanda\s*chauk|zenda\s*chauk|zenda\s*chowk|jhenda)\b/gi, 'zenda chowk'],
  [/\b(?:gokul\s*peth|gokul\s*pet|gokulpeth)\b/gi, 'gokulpeth'],
  [/\b(?:gadi\s*godam|gaddi\s*godown|gadi\s*godown|gaddi\s*godam)\b/gi, 'gaddi godam'],
  [/\b(?:manas\s*chauk|manas\s*chowk|manas\s*square)\b/gi, 'manas square'],
  [/\b(?:west\s*high\s*court|high\s*court|whc)\b/gi, 'west high court'],
  [/\b(?:two[\s-]*(?:wheeler|wheelers|villa)|to[\s-]*wheeler|2[\s-]*wheeler|2w)\b/gi, '2w'],
  [/\b(?:four[\s-]*(?:wheeler|wheelers|villa)|for[\s-]*wheeler|4[\s-]*wheeler|4w)\b/gi, '4w'],
  [/\b(?:check[\s-]*in)\b/gi, 'check in'],
  [/\b(?:check[\s-]*out)\b/gi, 'check out'],
  [/\b(?:what'?s\s*app|whats\s*app)\b/gi, 'whatsapp'],
  [/\b(?:my\s*bookings?|my\s*reservation|my\s*reservations|qr\s*pass|qr\s*passes)\b/gi, 'my reservations'],
];

const AREA_KEYWORDS: { area: AreaId; terms: string[] }[] = [
  { area: 'Sitabuldi', terms: ['sitabuldi', 'सीताबर्डी', 'सीताबल्डी', 'बर्डी'] },
  { area: 'Dharampeth', terms: ['dharampeth', 'धरमपेठ', 'धरमपेट'] },
  { area: 'Sadar', terms: ['sadar', 'सदर'] },
];

const TWO_WHEELER_TERMS = [
  '2w',
  'two-wheeler',
  'two wheeler',
  'twowheeler',
  'bike',
  'motorcycle',
  'scooter',
  'scooty',
  'activa',
  'moped',
  'दोपहिया',
  'दुचाकी',
  'बाइक',
  'बाईक',
  'स्कूटर',
  'स्कुटर',
];

const FOUR_WHEELER_TERMS = [
  '4w',
  'four-wheeler',
  'four wheeler',
  'fourwheeler',
  'car',
  'suv',
  'sedan',
  'gaadi',
  'gadi',
  'चारपहिया',
  'चारचाकी',
  'गाड़ी',
  'गाडी',
  'कार',
];

const FREE_TERMS = ['free', 'public parking', 'no fee', 'फ्री', 'मुफ्त', 'मुफ़्त', 'मोफत'];
const PAID_TERMS = ['paid', 'reservable', 'chargeable', 'ticket', 'पेड', 'सशुल्क', 'शुल्क वाली'];

const NEAR_ME_TERMS = [
  'near me',
  'nearby',
  'nearest',
  'closest',
  'around me',
  'close to me',
  'find nearest',
  'मेरे पास',
  'पास में',
  'नजदीक',
  'माझ्या जवळ',
  'जवळ',
  'जवळपास',
];

export const LANE_SPEECH_ALIASES: Array<{
  id: string;
  area: AreaId;
  query: string;
  terms: string[];
}> = [
  {
    id: 'variety-square-2',
    area: 'Sitabuldi',
    query: 'Variety Square',
    terms: ['variety square', 'variety', 'side lane 2', 'व्हेरायटी चौक'],
  },
  {
    id: 'central-bazaar-service',
    area: 'Sitabuldi',
    query: 'Central Bazaar',
    terms: ['central bazaar', 'service lane', 'main market', 'सेंट्रल बाजार'],
  },
  {
    id: 'modi-no3-spur',
    area: 'Sitabuldi',
    query: 'Modi No. 3',
    terms: ['modi no 3', 'modi 3', 'modi', 'market spur', 'metro feeder', 'मोदी'],
  },
  {
    id: 'sitabuldi-free-annex',
    area: 'Sitabuldi',
    query: 'Sitabuldi Temple',
    terms: ['sitabuldi temple', 'temple side', 'temple pocket', 'मंदिर'],
  },
  {
    id: 'sitabuldi-paid-demo',
    area: 'Sitabuldi',
    query: 'Metro Link',
    terms: ['metro link', 'मेट्रो लिंक'],
  },
  {
    id: 'sitabuldi-free-manas',
    area: 'Sitabuldi',
    query: 'Manas Square',
    terms: ['manas square', 'manas chowk', 'manas', 'मानस चौक', 'मानस'],
  },
  {
    id: 'sitabuldi-free-cotton',
    area: 'Sitabuldi',
    query: 'Cotton Market',
    terms: ['cotton market', 'cotton', 'ghat road', 'कॉटन मार्केट'],
  },
  {
    id: 'dharampeth-whc-1',
    area: 'Dharampeth',
    query: 'West High Court',
    terms: ['west high court', 'high court', 'shankar nagar connector', 'हायकोर्ट'],
  },
  {
    id: 'zenda-chowk-alley',
    area: 'Dharampeth',
    query: 'Zenda Chowk',
    terms: ['zenda chowk', 'zenda', 'inner alley', 'cafe strip', 'झेंडा चौक'],
  },
  {
    id: 'gokulpeth-pocket',
    area: 'Dharampeth',
    query: 'Gokulpeth',
    terms: ['gokulpeth', 'post office', 'link pocket', 'गोकुळपेठ'],
  },
  {
    id: 'dharampeth-free-park',
    area: 'Dharampeth',
    query: 'Dharampeth Garden',
    terms: ['dharampeth garden', 'garden curb', 'shankar nagar', 'गार्डन'],
  },
  {
    id: 'dharampeth-paid-demo',
    area: 'Dharampeth',
    query: 'Market Square',
    terms: ['market square', 'बाजार चौक'],
  },
  {
    id: 'dharampeth-free-canal',
    area: 'Dharampeth',
    query: 'Canal Garden',
    terms: ['canal garden', 'canal road', 'canal', 'कालवा'],
  },
  {
    id: 'dharampeth-free-sudama',
    area: 'Dharampeth',
    query: 'Sudama',
    terms: ['sudama', 'sudama talkies', 'sudama west', 'सुदामा'],
  },
  {
    id: 'residency-rd-north',
    area: 'Sadar',
    query: 'Residency',
    terms: ['residency', 'mangalwari', 'रेसिडेंसी', 'मंगळवारी'],
  },
  {
    id: 'mount-rd-backlane',
    area: 'Sadar',
    query: 'Commercial Backlane',
    terms: ['commercial backlane', 'bakery row', 'mount rd backlane'],
  },
  {
    id: 'sadar-free-bazaar',
    area: 'Sadar',
    query: 'Liberty',
    terms: ['liberty ground', 'liberty cinema', 'liberty', 'लिबर्टी'],
  },
  {
    id: 'sadar-paid-demo',
    area: 'Sadar',
    query: 'Cantonment',
    terms: ['cantonment', 'cantonment link', 'कॅन्टोन्मेंट'],
  },
  {
    id: 'sadar-free-gaddi',
    area: 'Sadar',
    query: 'Gaddi Godam',
    terms: ['gaddi godam', 'gaddi', 'गड्डी गोदाम'],
  },
  {
    id: 'sadar-free-mount',
    area: 'Sadar',
    query: 'Mount Road',
    terms: ['mount road', 'mount rd', 'smriti square', 'माउंट रोड', 'स्मृती'],
  },
];

export const WEBSITE_VOICE_VOCABULARY: string[] = [
  'Sitabuldi',
  'Dharampeth',
  'Sadar',
  'Nagpur',
  'ParkEase',
  '2W',
  '4W',
  'two-wheeler',
  'four-wheeler',
  'bike',
  'scooter',
  'car',
  'free',
  'paid',
  'reservable',
  'find parking',
  'find nearest',
  'reserve slot',
  'book slot',
  'I parked here',
  'check in',
  'check out',
  "I'm leaving",
  'open in maps',
  'directions',
  'navigate',
  'find vehicle',
  'details',
  'whatsapp',
  'filter',
  'open only',
  'recommended',
  'nearest',
  'most available',
  'highest confidence',
  'reset filters',
  'clear search',
  'my reservations',
  'QR pass',
  'show QR',
  'driver',
  'captain',
  'admin',
  'demo',
  'help',
  'quick tour',
  'dark mode',
  'light mode',
  'English',
  'Hindi',
  'Marathi',
  'map view',
  'list view',
  'tariff',
  'Variety Square',
  'Central Bazaar',
  'Modi No 3',
  'Manas Square',
  'Cotton Market',
  'West High Court',
  'Zenda Chowk',
  'Gokulpeth',
  'Canal Garden',
  'Sudama',
  'Residency Road',
  'Liberty Ground',
  'Cantonment',
  'Gaddi Godam',
  'Mount Road',
];

export function normalizeVoiceTranscript(transcript: string): string {
  let normalized = transcript.trim();
  for (const [pattern, replacement] of PHONETIC_REPLACEMENTS) {
    normalized = normalized.replace(pattern, replacement);
  }
  return normalized.replace(/\s+/g, ' ').trim();
}

export function pickBestVoiceTranscript(
  alternatives: string[],
  lanes?: Array<{ name: string; localName?: string; landmark?: string; area?: string }>
): string {
  const cleaned = alternatives.map((a) => a.trim()).filter(Boolean);
  if (cleaned.length <= 1) return normalizeVoiceTranscript(cleaned[0] ?? '');

  const vocabTerms = new Set<string>(WEBSITE_VOICE_VOCABULARY.map((w) => w.toLowerCase()));
  for (const alias of LANE_SPEECH_ALIASES) {
    for (const term of alias.terms) vocabTerms.add(term.toLowerCase());
  }
  if (lanes) {
    for (const lane of lanes) {
      vocabTerms.add(lane.name.toLowerCase());
      if (lane.localName) vocabTerms.add(lane.localName.toLowerCase());
      if (lane.landmark) vocabTerms.add(lane.landmark.toLowerCase());
    }
  }

  let bestText = normalizeVoiceTranscript(cleaned[0]);
  let bestScore = -1;

  for (let idx = 0; idx < cleaned.length; idx += 1) {
    const candidate = normalizeVoiceTranscript(cleaned[idx]);
    const lower = candidate.toLowerCase();
    let score = 0;
    for (const term of vocabTerms) {
      if (term.length >= 2 && lower.includes(term)) {
        score += term.includes(' ') ? 6 : 3;
      }
    }
    // Slight preference to the first ASR candidate on exact ties
    if (score > bestScore || (score === bestScore && idx === 0)) {
      bestScore = score;
      bestText = candidate;
    }
  }

  return bestText;
}

function includesAny(text: string, terms: string[]): boolean {
  return terms.some((term) => text.includes(term));
}

function matchLaneFromText(
  lower: string,
  lanes?: ComputedLane[]
): { lane: ComputedLane | null; laneId: string | null; area: AreaId | null; searchQuery: string | null } {
  for (const alias of LANE_SPEECH_ALIASES) {
    if (alias.terms.some((t) => lower.includes(t))) {
      const matched = lanes?.find((l) => l.id === alias.id) ?? null;
      return {
        lane: matched,
        laneId: matched?.id ?? alias.id,
        area: matched?.area ?? alias.area,
        searchQuery: alias.query,
      };
    }
  }

  if (lanes) {
    for (const lane of lanes) {
      const nameLower = lane.name.toLowerCase();
      const landmarkLower = lane.landmark.toLowerCase();
      if (
        lower.includes(nameLower) ||
        (lane.localName && lower.includes(lane.localName.toLowerCase())) ||
        (landmarkLower.length > 4 && lower.includes(landmarkLower))
      ) {
        return {
          lane,
          laneId: lane.id,
          area: lane.area,
          searchQuery: lane.name,
        };
      }
    }
  }

  return { lane: null, laneId: null, area: null, searchQuery: null };
}

export function parseWebsiteVoiceCommand(
  rawTranscript: string,
  lanes?: ComputedLane[],
  locale: VoiceLocaleTarget = 'en',
  lat?: number,
  lng?: number,
  dispersionKey?: string
): ParsedVoiceCommand {
  const normalizedTranscript = normalizeVoiceTranscript(rawTranscript);
  const lower = normalizedTranscript.toLowerCase();

  let area: AreaId | 'ALL' = 'ALL';
  let areaExplicit = false;
  for (const entry of AREA_KEYWORDS) {
    if (includesAny(lower, entry.terms)) {
      area = entry.area;
      areaExplicit = true;
      break;
    }
  }

  const laneMatch = matchLaneFromText(lower, lanes);
  if (!areaExplicit && laneMatch.area) {
    area = laneMatch.area;
    areaExplicit = true;
  }

  let vehicleType: VehicleType = '2W';
  let vehicleExplicit = false;
  if (includesAny(lower, TWO_WHEELER_TERMS)) {
    vehicleType = '2W';
    vehicleExplicit = true;
  } else if (includesAny(lower, FOUR_WHEELER_TERMS)) {
    vehicleType = '4W';
    vehicleExplicit = true;
  }

  const freeMention = includesAny(lower, FREE_TERMS);
  const paidMention = includesAny(lower, PAID_TERMS);
  const fee: 'free' | 'paid' | null = freeMention ? 'free' : paidMention ? 'paid' : null;
  const nearMe = includesAny(lower, NEAR_ME_TERMS);

  let sortBy: VoiceSortOption | null = null;
  if (includesAny(lower, ['most free', 'most available', 'max spots', 'सबसे ज्यादा'])) {
    sortBy = 'MOST_FREE';
  } else if (includesAny(lower, ['confidence', 'highest confidence', 'reliable', 'trust'])) {
    sortBy = 'CONFIDENCE';
  } else if (includesAny(lower, ['recommended', 'best match'])) {
    sortBy = 'RECOMMENDED';
  } else if (nearMe || includesAny(lower, ['sort by nearest', 'sort nearest', 'distance'])) {
    sortBy = 'NEAREST';
  }

  const openOnly = includesAny(lower, ['open only', 'only open', 'available only']);

  let action: VoiceAction = 'SEARCH';
  let targetPage: VoicePageTarget | null = null;
  let targetTheme: VoiceThemeTarget | null = null;
  let targetLocale: VoiceLocaleTarget | null = null;
  let targetView: VoiceViewTarget | null = null;
  let helpTour: VoiceHelpTourTarget | null = null;

  if (includesAny(lower, ['dark mode', 'night mode', 'dark theme', 'switch to dark'])) {
    action = 'SET_THEME';
    targetTheme = 'dark';
  } else if (includesAny(lower, ['light mode', 'day mode', 'light theme', 'switch to light'])) {
    action = 'SET_THEME';
    targetTheme = 'light';
  } else if (includesAny(lower, ['switch to hindi', 'hindi language', 'in hindi', 'हिंदी'])) {
    action = 'SET_LOCALE';
    targetLocale = 'hi';
  } else if (includesAny(lower, ['switch to marathi', 'marathi language', 'in marathi', 'मराठी'])) {
    action = 'SET_LOCALE';
    targetLocale = 'mr';
  } else if (includesAny(lower, ['switch to english', 'english language', 'in english'])) {
    action = 'SET_LOCALE';
    targetLocale = 'en';
  } else if (includesAny(lower, ['captain portal', 'open captain', 'go to captain', 'captain page', 'qr scanner', 'कप्तान'])) {
    action = 'NAVIGATE_PAGE';
    targetPage = '/captain';
  } else if (includesAny(lower, ['admin', 'traffic control', 'open admin', 'go to admin'])) {
    action = 'NAVIGATE_PAGE';
    targetPage = '/admin';
  } else if (includesAny(lower, ['demo page', 'open demo', 'go to demo', 'split view'])) {
    action = 'NAVIGATE_PAGE';
    targetPage = '/demo';
  } else if (includesAny(lower, ['driver page', 'go home', 'open driver', 'home page'])) {
    action = 'NAVIGATE_PAGE';
    targetPage = '/';
  } else if (includesAny(lower, ['quick tour', 'driver tour', 'guided tour', 'start tour', 'how parkease works', 'open help', 'help'])) {
    action = 'OPEN_HELP';
    helpTour = lower.includes('captain')
      ? 'captain'
      : lower.includes('admin')
        ? 'admin'
        : lower.includes('tour')
          ? 'driver'
          : 'help';
  } else if (includesAny(lower, ['list view', 'show list', 'open list'])) {
    action = 'VIEW_MODE';
    targetView = 'LIST';
  } else if (includesAny(lower, ['map view', 'show map', 'open map'])) {
    action = 'VIEW_MODE';
    targetView = 'MAP';
  } else if (includesAny(lower, ['reset filter', 'reset filters', 'clear search', 'clear filter', 'clear filters', 'show all lanes'])) {
    action = 'RESET';
  } else if (includesAny(lower, ['my reservations', 'reservations', 'qr pass', 'show qr', 'my ticket'])) {
    action = 'SHOW_BOOKINGS';
  } else if (includesAny(lower, ['check out', "i'm leaving", 'im leaving', 'leaving now', 'release spot'])) {
    action = 'CHECK_OUT';
  } else if (includesAny(lower, ['i parked here', 'parked here', 'park here', 'check in', 'मी येथे पार्क केले'])) {
    action = 'CHECK_IN';
  } else if (includesAny(lower, ['whatsapp', 'share lane', 'share on whatsapp'])) {
    action = 'SHARE_WHATSAPP';
  } else if (includesAny(lower, ['show details', 'lane details', 'open details', 'lane photos', 'street view', 'details'])) {
    action = 'DETAILS';
  } else if (includesAny(lower, ['reserve', 'book', 'booking', 'आरक्षण', 'बुक'])) {
    action = 'RESERVE';
  } else if (includesAny(lower, ['direction', 'directions', 'navigate', 'open in maps', 'google maps', 'route', 'find vehicle', 'walk to vehicle'])) {
    action = 'DIRECTIONS';
  } else if (includesAny(lower, ['filter', 'filters', 'open filter']) || (openOnly && !areaExplicit && !laneMatch.laneId)) {
    action = 'FILTER_OPEN';
  } else if (sortBy && !areaExplicit && !laneMatch.laneId && !nearMe) {
    action = 'SORT';
  } else if (includesAny(lower, ['tariff', 'price', 'rate', 'how much', 'cost', 'grace period', 'penalty', 'fine'])) {
    action = 'ANSWER';
  } else if (nearMe) {
    action = 'FIND_NEAREST';
  }

  const effectiveFee: 'free' | 'paid' | null =
    action === 'RESERVE'
      ? 'paid'
      : action === 'CHECK_IN'
        ? 'free'
        : laneMatch.lane
          ? laneMatch.lane.feeType === 'free'
            ? 'free'
            : 'paid'
          : fee;

  const pool = lanes
    ? lanes.filter((l) => {
        if (effectiveFee === 'free' && l.feeType !== 'free') return false;
        if (effectiveFee === 'paid' && l.feeType === 'free') return false;
        if (area !== 'ALL' && l.area !== area) return false;
        return true;
      })
    : [];

  const bestLane =
    laneMatch.lane ??
    (pool.length > 0 ? recommendBestLane(pool, vehicleType, area, lat, lng, dispersionKey) : null);

  const freeSpots = bestLane ? (vehicleType === '2W' ? bestLane.free2W : bestLane.free4W) : 0;

  let spokenReply = '';
  if (action === 'SET_THEME') {
    spokenReply = targetTheme === 'dark' ? 'Switched to dark theme.' : 'Switched to light day theme.';
  } else if (action === 'SET_LOCALE') {
    spokenReply =
      targetLocale === 'hi'
        ? 'भाषा हिंदी में बदल दी गई है।'
        : targetLocale === 'mr'
          ? 'भाषा मराठीत बदलली आहे.'
          : 'Switched language to English.';
  } else if (action === 'NAVIGATE_PAGE') {
    spokenReply = `Opening ${targetPage === '/' ? 'Driver' : targetPage?.replace('/', '')} view.`;
  } else if (action === 'OPEN_HELP') {
    spokenReply = helpTour === 'help' ? 'Opening Help & Tariff guide.' : 'Starting interactive guide.';
  } else if (action === 'RESET') {
    spokenReply = 'Cleared search and reset all filters.';
  } else if (action === 'SHOW_BOOKINGS') {
    spokenReply = 'Showing your reservations and QR passes.';
  } else if (action === 'VIEW_MODE') {
    spokenReply = targetView === 'LIST' ? 'Switched to list view.' : 'Switched to map view.';
  } else if (action === 'FILTER_OPEN') {
    spokenReply = openOnly ? 'Showing open parking lanes only.' : 'Opening filter and sort options.';
  } else if (action === 'SORT') {
    spokenReply = `Sorted lanes by ${sortBy?.toLowerCase().replace('_', ' ')}.`;
  } else if (action === 'ANSWER') {
    spokenReply =
      locale === 'hi'
        ? 'दोपहिया शुल्क ₹10 प्रति घंटा और कार ₹30 प्रति घंटा है, साथ में 5 मिनट का ग्रेस पीरियड है।'
        : locale === 'mr'
          ? 'दुचाकी शुल्क ₹10 प्रति तास आणि चारचाकी ₹30 प्रति तास आहे, 5 मिनिटांचा ग्रेस कालावधी मिळतो.'
          : 'Tariff is ₹10/hr for 2W and ₹30/hr for 4W, with a 5-minute grace period after end time.';
  } else if (action === 'CHECK_OUT') {
    spokenReply = 'Opening check out for your active parking pass.';
  } else if (bestLane) {
    if (action === 'RESERVE') {
      spokenReply = `Opening slot reservation for ${bestLane.name} (${freeSpots} ${vehicleType} spots free).`;
    } else if (action === 'CHECK_IN') {
      spokenReply = `Checking in at ${bestLane.name} in ${bestLane.area}.`;
    } else if (action === 'DIRECTIONS') {
      spokenReply = `Opening Google Maps directions to ${bestLane.name}.`;
    } else if (action === 'DETAILS') {
      spokenReply = `Showing lane details for ${bestLane.name}.`;
    } else if (action === 'SHARE_WHATSAPP') {
      spokenReply = `Sharing ${bestLane.name} on WhatsApp.`;
    } else {
      spokenReply =
        locale === 'hi'
          ? `${bestLane.area} में ${bestLane.name} पर ${freeSpots} ${vehicleType} जगह उपलब्ध हैं।`
          : locale === 'mr'
            ? `${bestLane.area} मधील ${bestLane.name} येथे ${freeSpots} ${vehicleType} जागा रिकाम्या आहेत.`
            : `${bestLane.name} in ${bestLane.area} has ${freeSpots} ${vehicleType} spots free.`;
    }
  } else {
    spokenReply = `Searching Nagpur ${area !== 'ALL' ? area : ''} parking for ${vehicleType}.`.replace(/\s+/g, ' ');
  }

  return {
    normalizedTranscript,
    action,
    area,
    areaExplicit,
    vehicleType,
    vehicleExplicit,
    fee: effectiveFee,
    nearMe,
    laneId: bestLane?.id ?? laneMatch.laneId,
    searchQuery: laneMatch.searchQuery,
    sortBy,
    openOnly,
    targetPage,
    targetTheme,
    targetLocale,
    targetView,
    helpTour,
    spokenReply,
  };
}

export function buildGeminiVoiceTrainingPrompt(
  transcript: string,
  alternatives: string[],
  locale: string,
  lanes: ComputedLane[]
): string {
  const laneSummary = lanes.map((l) => ({
    id: l.id,
    name: l.name,
    localName: l.localName,
    area: l.area,
    landmark: l.landmark,
    feeType: l.feeType === 'free' ? 'free' : 'paid',
    free2W: l.free2W,
    free4W: l.free4W,
    walkMinutes: l.walkMinutes,
    confidence: l.confidence,
  }));

  return [
    'You are the ParkEase Nagpur Voice & Website Operation Assistant.',
    'There is NO Odd/Even rule in Nagpur; all lanes operate daily.',
    `User locale: ${locale} (en=English, hi=Hindi, mr=Marathi).`,
    `Primary speech transcript: "${transcript}"`,
    alternatives.length > 1 ? `Speech recognition alternatives: ${JSON.stringify(alternatives.slice(0, 5))}` : '',
    'Website UI Vocabulary & Operations you are trained on:',
    '- Pages/Tabs ("targetPage"): "/" (Driver), "/captain" (Captain / QR Scanner), "/admin" (Admin / Traffic Control), "/demo" (Demo split view).',
    '- Themes ("targetTheme"): "light" (Day/Light theme), "dark" (Dark/Night theme).',
    '- Languages ("targetLocale"): "en" (English), "hi" (Hindi/हिंदी), "mr" (Marathi/मराठी).',
    '- Mobile views ("targetView"): "MAP" (Map View), "LIST" (List View).',
    '- Areas ("area"): "ALL", "Sitabuldi", "Dharampeth", "Sadar".',
    '- Vehicle Type ("vehicleType"): "2W" (Bike/Scooter/Two-wheeler/दुचाकी/दोपहिया), "4W" (Car/Four-wheeler/चारचाकी/गाड़ी).',
    '- Parking Type ("fee"): "free" (Free public lane, supports "I Parked Here" check-in), "paid" (Paid/Reservable lane, ₹10/hr 2W, ₹30/hr 4W, supports "Reserve Slot" + QR Pass), or null.',
    '- Sort By ("sortBy"): "RECOMMENDED", "NEAREST" (Nearest to Me), "MOST_FREE" (Most Available), "CONFIDENCE" (Highest Confidence), or null.',
    '- Tariffs & Rules for Q&A: 2W ₹10/hr, 4W ₹30/hr, 5-minute grace period, expired/overstay QR penalties (2W ₹20 flat, 4W ₹50 flat). Free public lanes require no booking or payment.',
    `Live Lanes JSON (match user speech phonetically to id/name/localName/landmark even with Indian-English ASR typos like "Sita building"->"Sitabuldi", "Dharam pet"->"Dharampeth", "Jhanda"->"Zenda"): ${JSON.stringify(laneSummary)}`,
    '',
    'Respond with ONLY a valid JSON object (no markdown fences) with these exact keys:',
    '{',
    '  "action": "SEARCH" | "FIND_NEAREST" | "RESERVE" | "CHECK_IN" | "CHECK_OUT" | "DIRECTIONS" | "DETAILS" | "SHARE_WHATSAPP" | "FILTER_OPEN" | "SORT" | "SHOW_BOOKINGS" | "RESET" | "NAVIGATE_PAGE" | "SET_THEME" | "SET_LOCALE" | "OPEN_HELP" | "VIEW_MODE" | "ANSWER",',
    '  "area": "ALL" | "Sitabuldi" | "Dharampeth" | "Sadar",',
    '  "vehicleType": "2W" | "4W",',
    '  "fee": "free" | "paid" | null,',
    '  "nearMe": boolean,',
    '  "laneId": string | null,',
    '  "searchQuery": string | null,',
    '  "sortBy": "RECOMMENDED" | "NEAREST" | "MOST_FREE" | "CONFIDENCE" | null,',
    '  "openOnly": boolean,',
    '  "targetPage": "/" | "/captain" | "/admin" | "/demo" | null,',
    '  "targetTheme": "light" | "dark" | null,',
    '  "targetLocale": "en" | "hi" | "mr" | null,',
    '  "targetView": "MAP" | "LIST" | null,',
    '  "helpTour": "help" | "driver" | "captain" | "admin" | null,',
    '  "spokenReply": string',
    '}',
    'Rules:',
    '- Pick "RESERVE" when user says reserve/book slot (must pick a paid lane if possible and set fee="paid").',
    '- Pick "CHECK_IN" when user says "I parked here" / "check in" (must pick a free lane if possible and set fee="free").',
    '- Pick "CHECK_OUT" when user says "check out" / "I\'m leaving".',
    '- Pick "DIRECTIONS" for directions/Google Maps/navigate/find vehicle.',
    '- Pick "DETAILS" for lane details/photos/street view.',
    '- Pick "SHOW_BOOKINGS" for My Reservations / QR Pass / Show QR.',
    '- Pick "FILTER_OPEN" for filter / open only; "SORT" for sorting; "RESET" for clear search / reset filters.',
    '- Pick "NAVIGATE_PAGE" for switching to Driver/Captain/Admin/Demo; "SET_THEME" for light/dark mode; "SET_LOCALE" for English/Hindi/Marathi; "OPEN_HELP" for help/tour.',
    '- If user names a specific lane or landmark, set laneId to its exact id, area to its area, fee to its feeType ("free" or "paid"), and searchQuery to its short name.',
    '- Keep spokenReply concise (1-2 natural sentences) in the user locale confirming the operation or live spot count.',
  ]
    .filter(Boolean)
    .join('\n');
}
