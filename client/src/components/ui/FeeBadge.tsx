import { BadgeCheck, CalendarCheck, IndianRupee } from 'lucide-react';
import type { FeeType } from '../../../../shared/types';
import { useI18n } from '../../i18n';

export function FeeBadge({
  feeType,
  compact = false,
}: {
  feeType: FeeType;
  compact?: boolean;
}) {
  const { t } = useI18n();

  if (feeType === 'free') {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-full border font-semibold bg-emerald-500/15 border-emerald-500/35 text-emerald-800 dark:text-emerald-200 ${
          compact ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-0.5 text-label-sm'
        }`}
      >
        <BadgeCheck className="w-3 h-3 shrink-0" aria-hidden="true" />
        <span>{t('fee.free')}</span>
      </span>
    );
  }

  if (feeType === 'paid') {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-full border font-semibold bg-amber-500/15 border-amber-500/35 text-amber-800 dark:text-amber-200 ${
          compact ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-0.5 text-label-sm'
        }`}
      >
        <IndianRupee className="w-3 h-3 shrink-0" aria-hidden="true" />
        <span>{t('fee.paid')}</span>
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border font-semibold bg-sky-500/15 border-sky-500/35 text-sky-800 dark:text-sky-200 ${
        compact ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-0.5 text-label-sm'
      }`}
    >
      <CalendarCheck className="w-3 h-3 shrink-0" aria-hidden="true" />
      <span>{t('fee.reservable')}</span>
    </span>
  );
}
