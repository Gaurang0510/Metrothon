import { AlertTriangle, Ban, CheckCircle2, Clock } from 'lucide-react';
import type { ComputedLaneStatus } from '../../../../shared/types';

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
    bg: 'bg-[#ecfdf5] border-[#a7f3d0]',
    text: 'text-[#065f46]',
    defaultLabel: 'Available',
    dot: 'bg-[#10b981]',
  },
  YELLOW: {
    bg: 'bg-[#fffbeb] border-[#fde68a]',
    text: 'text-[#92400e]',
    defaultLabel: 'Limited',
    dot: 'bg-[#f59e0b]',
  },
  RED: {
    bg: 'bg-[#fef2f2] border-[#fecaca]',
    text: 'text-[#991b1b]',
    defaultLabel: 'Full',
    dot: 'bg-[#dc2626]',
  },
  DISABLED: {
    bg: 'bg-[#f1f5f9] border-[#cbd5e1]',
    text: 'text-[#334155]',
    defaultLabel: 'Closed (Rule)',
    dot: 'bg-[#64748b]',
  },
};

export function LaneStatusPill({ status, labelOverride, compact = false }: LaneStatusPillProps) {
  const meta = LANE_STATUS_STYLE[status];
  const label = labelOverride ?? meta.defaultLabel;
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
      className="w-full h-1.5 rounded-full bg-[#e9efeb] overflow-hidden"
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
