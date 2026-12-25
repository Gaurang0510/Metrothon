import { useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { ComputedLane, VehicleType } from '../../../shared/types';
import { nearbyAlternatives, vehicleDemand } from '../../../shared/occupancy';
import { useGullyPass } from '../context/GullyPassContext';
import { useI18n } from '../i18n';
import { getLaneName } from '../i18n/locations';
import { Drawer } from './ui/Drawer';

interface RouteChoice {
  lane: ComputedLane;
  vehicle: VehicleType;
  alternatives: ComputedLane[];
}

function openMaps(lane: ComputedLane) {
  // Some mobile browsers block new tabs after an async request.
  const tab = window.open('about:blank', '_blank');
  if (tab) {
    tab.opener = null;
    tab.location.replace(lane.googleMapsUrl);
  } else {
    window.location.assign(lane.googleMapsUrl);
  }
}

export function useDriverDirections() {
  const { state, registerLaneIntent, cancelLaneIntent, myActiveIntent } = useGullyPass();
  const { t, locale } = useI18n();
  const [choice, setChoice] = useState<RouteChoice | null>(null);
  const busy = useRef(false);

  async function directions(lane: ComputedLane, vehicle: VehicleType) {
    if (busy.current) return;
    busy.current = true;
    try {
      const result = await registerLaneIntent(lane.id, vehicle);
      const target = result?.lane ?? lane;
      const { incoming, physical } = vehicleDemand(target, vehicle);
      if (incoming > physical) {
        setChoice({ lane: target, vehicle, alternatives: result?.alternatives ?? [] });
      } else {
        setChoice(null);
        openMaps(target);
      }
    } finally {
      busy.current = false;
    }
  }

  const lanes = state?.lanes ?? [];
  const active = myActiveIntent && lanes.find(l => l.id === myActiveIntent.laneId);
  const full = active && (active.status === 'RED' || vehicleDemand(active, myActiveIntent.vehicleType).physical === 0);
  const target = choice?.lane ?? (full ? active : null);
  const vehicle = choice?.vehicle ?? myActiveIntent?.vehicleType;
  if (!target || !vehicle) return { directions, feedback: null };

  const { incoming, physical } = vehicleDemand(target, vehicle);
  const options = choice?.alternatives.length ? choice.alternatives : nearbyAlternatives(lanes, target, vehicle);
  const backup = options.find(l => (l.feeType === 'free') === (target.feeType === 'free')) ?? options[0];
  const backupName = backup && getLaneName(backup, locale);
  const dismiss = () => {
    if (busy.current) return;
    setChoice(null);
    void cancelLaneIntent(target.id);
  };

  const switchButton = backup && (
    <button type="button" className="glass-cta min-h-12 w-full px-4 py-3 text-label-md font-semibold"
      onClick={() => void directions(backup, vehicle)}>
      {choice
        ? t('intent.go', { lane: backupName, free: vehicleDemand(backup, vehicle).physical })
        : t('intent.switch', { lane: backupName })}
      {target.feeType === 'free' && backup.feeType !== 'free' && ` · ${t('fee.paid')}`}
    </button>
  );

  const feedback = choice ? (
    <Drawer open side="bottom" title={t('intent.crowded')} onClose={dismiss}>
      <div className="flex flex-col gap-3">
        <p className="text-body-md text-[var(--pe-ink)]">
          {physical === 0
            ? t('intent.full', { lane: getLaneName(target, locale) })
            : t('intent.question', { count: incoming, free: physical })}{' '}
          {backup ? t('intent.quicker') : t('intent.noBackup')}
        </p>
        {switchButton}
        <button type="button" className="rounded-full glass-pill min-h-12 px-4 py-3 text-label-md font-semibold"
          onClick={() => {
            if (busy.current) return;
            setChoice(null);
            openMaps(target);
          }}>
          {t('intent.anyway')}
        </button>
      </div>
    </Drawer>
  ) : (
    <aside className="fixed inset-x-3 top-20 z-[600] mx-auto max-w-md rounded-3xl glass-strong shadow-xl px-4 pb-4">
      <div className="flex items-center justify-between gap-2 py-1">
        <p role="alert" className="text-label-md font-semibold text-[var(--pe-ink)]">
          {t('intent.full', { lane: getLaneName(target, locale) })}
        </p>
        <button type="button" className="size-11 shrink-0 grid place-items-center" onClick={dismiss}
          aria-label={t('common.close')}>
          <X size={18} aria-hidden="true" />
        </button>
      </div>
      {switchButton}
    </aside>
  );

  return { directions, feedback };
}
