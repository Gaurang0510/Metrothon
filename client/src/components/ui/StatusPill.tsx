import { AlertTriangle, Ban, CheckCircle2, Clock } from 'lucide-react';
import type { ComputedLaneStatus } from '../../../../shared/types';
import { useI18n } from '../../i18n';

interface LaneStatusPillProps {
  status: ComputedLaneStatus;
  labelOverride?: string;
  compact?: boolean;
}

const LANE_STATUS_STYLE: Record<
  ComputedLaneStatus,
  { bg: string; text: string; defaultLabel: string; dot: string }
> = {
  GREEN: {
    bg: 'bg-[var(--pe-free-bg)] border-[var(--pe-free-border)]',
    text: 'text-[var(--pe-free-ink)]',
    defaultLabel: 'Available',
    dot: 'bg-[#10b981]',
  },
  YELLOW: {
    bg: 'bg-[var(--pe-warn-bg)] border-[var(--pe-warn-border)]',
    text: 'text-[var(--pe-warn-ink)]',
    defaultLabel: 'Limited',
    dot: 'bg-[#f59e0b]',
  },
  RED: {
    bg: 'bg-[var(--pe-err-bg)] border-[var(--pe-err-border)]',
    text: 'text-[var(--pe-err-ink)]',
    defaultLabel: 'Full',
    dot: 'bg-[#dc2626]',
  },
  DISABLED: {
    bg: 'bg-[var(--pe-legal-bg)] border-[var(--pe-legal-border)]',
    text: 'text-[var(--pe-ink-muted)]',
    defaultLabel: 'Closed (Rule)',
    dot: 'bg-[#64748b]',
  },
};

export function LaneStatusPill({ status, labelOverride, compact = false }: LaneStatusPillProps) {
  const { t } = useI18n();
  const meta = LANE_STATUS_STYLE[status];
  const label = labelOverride ?? t(`laneStatus.${status}`);
  return (
    <span
      className={`inline-flex items-center gap-1 border rounded-full font-semibold whitespace-nowrap ${meta.bg} ${meta.text} ${
        compact ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-0.5 text-label-sm'
      }`}
    >
      {status === 'GREEN' && <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />}
      {status === 'YELLOW' && <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />}
      {status === 'RED' && <Ban className="w-3 h-3 shrink-0" aria-hidden="true" />}
      {status === 'DISABLED' && <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />}
      <span>{label}</span>
    </span>
  );
}

export function OccupancyBar({
  free,
  capacity,
  status,
}: {
  free: number;
  capacity: number;
  status: ComputedLaneStatus;
}) {
  const safeCap = Math.max(1, capacity);
  const availPct = status === 'DISABLED' ? 0 : Math.max(0, Math.min(100, Math.round((free / safeCap) * 100)));
  const fillClass =
    status === 'GREEN'
      ? 'bg-[#10b981]'
      : status === 'YELLOW'
        ? 'bg-[#f59e0b]'
        : status === 'RED'
          ? 'bg-[#dc2626]'
          : 'bg-[#94a3b8]';

  return (
    <div
      className="w-full h-1.5 rounded-full bg-[var(--pe-surface-subtle)] overflow-hidden"
      role="progressbar"
      aria-valuenow={free}
      aria-valuemin={0}
      aria-valuemax={capacity}
      aria-label={`${free} of ${capacity} spots available`}
    >
      <div
        className={`h-full rounded-full transition-[width] duration-300 ${fillClass}`}
        style={{ width: `${availPct}%` }}
      />
    </div>
  );
}
