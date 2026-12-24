import { Clock, ShieldCheck } from 'lucide-react';
import type { ComputedLane } from '../../../../shared/types';
import { useI18n } from '../../i18n';
import { formatReportAge } from '../../lib/formatAge';

export function DataSourceBadge({
  lane,
  compact = false,
}: {
  lane: Pick<ComputedLane, 'dataSource' | 'minutesSinceUpdate'>;
  compact?: boolean;
}) {
  const { t } = useI18n();
  const isConfirmed = lane.dataSource === 'CAPTAIN_REPORT';

  if (isConfirmed) {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200 font-medium ${
          compact ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-label-sm'
        }`}
      >
        <ShieldCheck className="w-3 h-3 shrink-0" aria-hidden="true" />
        <span>
          {t('hero.confirmedByCaptain')} · {formatReportAge(lane.minutesSinceUpdate, t)}
        </span>
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border border-dashed border-amber-500/60 bg-amber-500/10 text-amber-800 dark:text-amber-200 font-medium ${
        compact ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-label-sm'
      }`}
    >
      <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
      <span>{t('source.estimated')}</span>
    </span>
  );
}
