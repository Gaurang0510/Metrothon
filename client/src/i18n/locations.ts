import type { AreaId, ComputedLane } from '../../../shared/types';
import type { AppLocale } from './index';

const AREA_LABELS: Record<AreaId, Record<AppLocale, string>> = {
  Sitabuldi: { en: 'Sitabuldi', hi: 'सीताबर्डी', mr: 'सीताबर्डी' },
  Dharampeth: { en: 'Dharampeth', hi: 'धरमपेठ', mr: 'धरमपेठ' },
  Sadar: { en: 'Sadar', hi: 'सदर', mr: 'सदर' },
};

const LANE_NAMES: Record<string, { hi: string; mr: string }> = {
  'sitabuldi-free-manas': { hi: 'मानस चौक साइड लेन', mr: 'मानस चौक बाजूची लेन' },
  'sitabuldi-free-cotton': { hi: 'कॉटन मार्केट पूर्वी लेन', mr: 'कॉटन मार्केट पूर्व लेन' },
  'dharampeth-free-canal': { hi: 'नहर उद्यान लेन', mr: 'कालवा उद्यान लेन' },
  'dharampeth-free-sudama': { hi: 'सुदामा पश्चिमी लेन', mr: 'सुदामा पश्चिम लेन' },
  'sadar-free-gaddi': { hi: 'गड्डी गोदाम लिंक लेन', mr: 'गड्डी गोदाम जोड लेन' },
  'sadar-free-mount': { hi: 'माउंट रोड पूर्वी लेन', mr: 'माउंट रोड पूर्व लेन' },
  'sitabuldi-paid-demo': { hi: 'मेट्रो लिंक लेन', mr: 'मेट्रो लिंक लेन' },
  'dharampeth-paid-demo': { hi: 'बाज़ार चौक लेन', mr: 'बाजार चौक लेन' },
  'sadar-paid-demo': { hi: 'छावनी लिंक लेन', mr: 'कॅन्टोन्मेंट लिंक लेन' },
  'variety-square-2': {
    hi: 'वैरायटी चौक साइड लेन 2',
    mr: 'व्हेरायटी चौक साईड लेन २',
  },
  'central-bazaar-service': {
    hi: 'सेंट्रल बाजार रोड सर्विस लेन',
    mr: 'सेंट्रल बाजार सर्व्हिस लेन',
  },
  'modi-no3-spur': {
    hi: 'मोदी क्र. 3 मार्केट लेन',
    mr: 'मोदी क्र. ३ बाजार लेन',
  },
  'dharampeth-whc-1': {
    hi: 'वेस्ट हाईकोर्ट साइड लेन 1',
    mr: 'धरमपेठ पश्चिम हायकोर्ट लेन १',
  },
  'zenda-chowk-alley': {
    hi: 'झेंडा चौक आंतरिक गली',
    mr: 'झेंडा चौक अंतर्गत गल्ली',
  },
  'gokulpeth-pocket': {
    hi: 'गोकुलपेठ लिंक पॉकेट',
    mr: 'गोकुळपेठ लिंक पॉकेट',
  },
  'residency-rd-north': {
    hi: 'रेसिडेंसी रोड उत्तर पॉकेट',
    mr: 'रेसिडेंसी रोड उत्तर पॉकेट',
  },
  'mount-rd-backlane': {
    hi: 'माउंट रोड कमर्शियल बैकलेन',
    mr: 'माउंट रोड कमर्शियल बॅकलेन',
  },
};

const LANE_LANDMARKS: Record<string, { hi: string; mr: string }> = {
  'sitabuldi-free-manas': { hi: 'मानस चौक के पश्चिम में', mr: 'मानस चौकाच्या पश्चिमेला' },
  'sitabuldi-free-cotton': { hi: 'घाट रोड के पूर्व में', mr: 'घाट रोडच्या पूर्वेला' },
  'dharampeth-free-canal': { hi: 'कैनाल रोड के उत्तर में', mr: 'कॅनॉल रोडच्या उत्तरेला' },
  'dharampeth-free-sudama': { hi: 'सुदामा टॉकीज़ के पश्चिम में', mr: 'सुदामा टॉकीजच्या पश्चिमेला' },
  'sadar-free-gaddi': { hi: 'गड्डी गोदाम चौक के पश्चिम में', mr: 'गड्डी गोदाम चौकाच्या पश्चिमेला' },
  'sadar-free-mount': { hi: 'स्मृति चौक के पूर्व में', mr: 'स्मृती चौकाच्या पूर्वेला' },
  'sitabuldi-paid-demo': { hi: 'वैरायटी चौक के पास', mr: 'व्हेरायटी चौकाजवळ' },
  'dharampeth-paid-demo': { hi: 'झेंडा चौक के पास', mr: 'झेंडा चौकाजवळ' },
  'sadar-paid-demo': { hi: 'रेसिडेंसी रोड के पास', mr: 'रेसिडेंसी रोडजवळ' },
  'variety-square-2': {
    hi: 'वैरायटी चौक / सेंट्रल बाजार रोड के पास',
    mr: 'व्हेरायटी चौक / सेंट्रल बाजार रोडजवळ',
  },
  'central-bazaar-service': {
    hi: 'सीताबर्डी मुख्य बाजार के पूर्व में',
    mr: 'सीताबर्डी मुख्य बाजाराच्या पूर्वेस',
  },
  'modi-no3-spur': {
    hi: 'मेट्रो फीडर रोड के उत्तर में',
    mr: 'मेट्रो फीडर रोडच्या उत्तरेस',
  },
  'dharampeth-whc-1': {
    hi: 'शंकर नगर कनेक्टर के पास',
    mr: 'शंकर नगर कनेक्टरजवळ',
  },
  'zenda-chowk-alley': {
    hi: 'झेंडा चौक कैफे स्ट्रीप के दक्षिण में',
    mr: 'झेंडा चौक कॅफे स्ट्रीपच्या दक्षिणेस',
  },
  'gokulpeth-pocket': {
    hi: 'धरमपेठ पोस्ट ऑफिस के पीछे',
    mr: 'धरमपेठ पोस्ट ऑफिसमागे',
  },
  'residency-rd-north': {
    hi: 'सदर मंगलवारी चौक के पास',
    mr: 'सदर मंगलवारी चौकाजवळ',
  },
  'mount-rd-backlane': {
    hi: 'माउंट रोड बेकरी लाइन के पास',
    mr: 'माउंट रोड बेकरी रांगेजवळ',
  },
};

export function getAreaLabel(area: AreaId, locale: AppLocale): string {
  return AREA_LABELS[area]?.[locale] ?? area;
}

export function getLaneName(
  lane: Pick<ComputedLane, 'id' | 'name' | 'localName'> | undefined,
  locale: AppLocale,
  fallbackName = ''
): string {
  if (!lane) return fallbackName;
  if (locale === 'en') return lane.name;
  return LANE_NAMES[lane.id]?.[locale] ?? lane.localName ?? lane.name;
}

export function getLaneLandmark(
  lane: Pick<ComputedLane, 'id' | 'landmark'>,
  locale: AppLocale
): string {
  if (locale === 'en') return lane.landmark;
  return LANE_LANDMARKS[lane.id]?.[locale] ?? lane.landmark;
}
