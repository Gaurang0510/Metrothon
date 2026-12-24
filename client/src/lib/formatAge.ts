import type { TranslationKey } from '../i18n/en';

export function formatReportAge(
  minutesSinceUpdate: number,
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string
): string {
  const min = Math.max(0, Math.round(minutesSinceUpdate));
  if (min < 1) return t('age.justNow');
  if (min < 60) return t('age.minAgo', { n: min });
  const hours = Math.floor(min / 60);
  if (hours < 24) return t('age.hoursAgo', { n: hours });
  const days = Math.floor(hours / 24);
  if (days === 1) return t('age.dayAgo');
  return t('age.daysAgo', { n: days });
}
