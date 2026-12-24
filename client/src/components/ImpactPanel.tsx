import { BarChart3 } from 'lucide-react';
import type { ServerStateSnapshot } from '../../../shared/types';
import { useI18n } from '../i18n';

export function ImpactPanel({ state }: { state: ServerStateSnapshot }) {
  const { t } = useI18n();

  const checkInsCount = state.checkIns.length;
  const lanesUsedCount = new Set(state.checkIns.map((c) => c.laneId)).size;
  const freeSpotsCount = state.lanes
    .filter((l) => l.isLegalToday && l.feeType === 'free')
    .reduce((sum, l) => sum + l.totalFree, 0);
  const hasSeededOrSample = state.checkIns.some(
    (c) => c.id.startsWith('chk-seed-') || c.id.startsWith('sample-')
  );

  return (
    <section
      aria-label={t('impact.title')}
      className="glass-card rounded-[24px] p-4 sm:p-5 flex flex-col gap-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BarChart3 className="w-4 h-4 text-[#10b981]" aria-hidden="true" />
          <h2 className="text-title-md text-[var(--pe-ink)]">{t('impact.title')}</h2>
        </div>
        {hasSeededOrSample && (
          <span className="px-2.5 py-0.5 rounded-full glass-inset text-label-sm font-semibold text-amber-800 dark:text-amber-200">
            {t('impact.sampleBadge')}
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="glass-inset rounded-2xl p-3">
          <p className="text-[11px] text-[var(--pe-ink-muted)]">{t('impact.checkInsToday')}</p>
          <p className="font-mono text-2xl font-bold text-[var(--pe-ink)] tabular-nums mt-0.5">
            {checkInsCount}
          </p>
        </div>
        <div className="glass-inset rounded-2xl p-3">
          <p className="text-[11px] text-[var(--pe-ink-muted)]">{t('impact.lanesUsed')}</p>
          <p className="font-mono text-2xl font-bold text-[var(--pe-ink)] tabular-nums mt-0.5">
            {lanesUsedCount}
          </p>
        </div>
        <div className="glass-inset rounded-2xl p-3">
          <p className="text-[11px] text-[var(--pe-ink-muted)]">{t('impact.freeSpotsFound')}</p>
          <p className="font-mono text-2xl font-bold text-[#10b981] tabular-nums mt-0.5">
            {freeSpotsCount}
          </p>
        </div>
        <div className="glass-inset rounded-2xl p-3">
          <p className="text-[11px] text-[var(--pe-ink-muted)]">{t('impact.carsGuided')}</p>
          <p className="font-mono text-2xl font-bold text-[var(--pe-ink)] tabular-nums mt-0.5">
            {checkInsCount}
          </p>
        </div>
      </div>

      <p className="text-label-sm text-[var(--pe-ink-muted)]">{t('impact.pilotMeasure')}</p>
    </section>
  );
}
