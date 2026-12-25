import type { ComputedLane, VehicleType } from '../../../../shared/types';
import { vehicleDemand } from '../../../../shared/occupancy';
import { useI18n } from '../../i18n';
import { LaneStatusPill } from './StatusPill';

interface DemandProps {
  lane: ComputedLane;
  vehicle: VehicleType;
}

function badgeDemand({ lane, vehicle }: DemandProps) {
  const { physical, incoming, saturated } = vehicleDemand(lane, vehicle);
  const crowded = incoming > 0 && (saturated || lane.demandLevel === 'HIGH_CONTENTION');
  return { physical, incoming, crowded };
}

// Keep the physical count visible instead of pairing “Plenty” with “Crowded”.
export function DriverLaneStatus(props: DemandProps) {
  const { t } = useI18n();
  const { physical, crowded } = badgeDemand(props);
  const { status } = props.lane;
  const showCount = crowded && (status === 'GREEN' || status === 'YELLOW');
  return <LaneStatusPill status={status} compact labelOverride={showCount ? t('intent.free', { free: physical }) : undefined} />;
}

export function DemandBadge(props: DemandProps) {
  const { t } = useI18n();
  const { physical, incoming, crowded } = badgeDemand(props);
  if (!incoming) return null;
  return (
    <span className={`rounded-full text-center px-2 py-1.5 text-label-sm font-semibold tabular-nums ${
      crowded ? 'bg-amber-500/15 text-amber-900 dark:text-amber-200' : 'glass-pill text-[var(--pe-ink)]'
    }`}>
      {crowded ? t('intent.crowded') : t('intent.free', { free: physical })}
      <span className="@max-[195px]:hidden"> · </span>
      <span className="@max-[195px]:block">{t('intent.heading', { count: incoming })}</span>
    </span>
  );
}
