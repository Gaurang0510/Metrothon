import { useEffect, useMemo, useState } from 'react';
import {
  Bike,
  Car,
  CheckCircle2,
  Clock,
  ExternalLink,
  Footprints,
  MapPin,
  ShieldCheck,
  LogOut,
} from 'lucide-react';
import type { AreaId, ComputedLane, VehicleType } from '../types';
import { AREA_CENTERS } from '../types';
import { recommendBestLane } from '../lib/occupancy';
import { useGullyPass } from '../context/GullyPassContext';
import { NagpurMap } from '../components/NagpurMap';

function formatCountdown(msRemaining: number): string {
  const totalSec = Math.max(0, Math.floor(msRemaining / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function DriverPage({ compact = false }: { compact?: boolean }) {
  const { state, myCheckIn, checkIn, checkOut } = useGullyPass();
  const [selectedArea, setSelectedArea] = useState<'ALL' | AreaId>('Sitabuldi');
  const [vehicleType, setVehicleType] = useState<VehicleType>('2W');
  const [focusLaneId, setFocusLaneId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const recommended = useMemo(() => {
    if (!state) return null;
    const areaCenter =
      selectedArea !== 'ALL' ? AREA_CENTERS[selectedArea].center : AREA_CENTERS.Sitabuldi.center;
    return recommendBestLane(state.lanes, vehicleType, selectedArea, areaCenter[0], areaCenter[1]);
  }, [state, vehicleType, selectedArea]);

  const alternateLanes = useMemo(() => {
    if (!state) return [];
    return state.lanes
      .filter((l) => {
        if (selectedArea !== 'ALL' && l.area !== selectedArea) return false;
        if (recommended && l.id === recommended.id) return false;
        return true;
      })
      .sort((a, b) => Number(b.isLegalToday) - Number(a.isLegalToday) || b.totalFree - a.totalFree);
  }, [state, selectedArea, recommended]);

  if (!state) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 text-center text-body-md text-light-on-surface-variant">
        Loading live Nagpur parking availability...
      </div>
    );
  }

  const handleMapCheckIn = async (lane: ComputedLane, vt: VehicleType) => {
    await checkIn(lane.id, vt, `Driver (${vt})`);
  };

  const remainingMs = myCheckIn ? Math.max(0, myCheckIn.expiresAt - nowMs) : 0;
  const recommendedFree = recommended
    ? vehicleType === '2W'
      ? recommended.free2W
      : recommended.free4W
    : 0;

  return (
    <div className={compact ? 'flex flex-col gap-4' : 'max-w-7xl mx-auto px-4 sm:px-6 py-6 flex flex-col gap-5'}>
      {/* Controls Bar: Area selector, 2W/4W toggle, Odd/Even legal indicator */}
      <section className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div
            className="flex items-center p-0.5 rounded-sm bg-light-surface-container-low border border-light-outline-variant"
            role="group"
            aria-label="Filter area"
          >
            {(['ALL', 'Sitabuldi', 'Dharampeth', 'Sadar'] as const).map((area) => {
              const active = selectedArea === area;
              return (
                <button
                  key={area}
                  type="button"
                  onClick={() => setSelectedArea(area)}
                  className={`px-2.5 py-1 rounded-sm text-label-sm whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-light-surface-container-lowest text-light-on-surface shadow-xs'
                      : 'text-light-on-surface-variant hover:text-light-on-surface'
                  }`}
                >
                  {area === 'ALL' ? 'All' : area}
                </button>
              );
            })}
          </div>

          <div
            className="flex items-center p-0.5 rounded-sm bg-light-surface-container-low border border-light-outline-variant"
            role="group"
            aria-label="Vehicle type"
          >
            <button
              type="button"
              onClick={() => setVehicleType('2W')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-sm text-label-sm whitespace-nowrap transition-colors ${
                vehicleType === '2W'
                  ? 'bg-light-secondary text-light-on-secondary'
                  : 'text-light-on-surface-variant hover:text-light-on-surface'
              }`}
            >
              <Bike className="w-3.5 h-3.5" aria-hidden="true" />
              <span>2W</span>
            </button>
            <button
              type="button"
              onClick={() => setVehicleType('4W')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-sm text-label-sm whitespace-nowrap transition-colors ${
                vehicleType === '4W'
                  ? 'bg-light-secondary text-light-on-secondary'
                  : 'text-light-on-surface-variant hover:text-light-on-surface'
              }`}
            >
              <Car className="w-3.5 h-3.5" aria-hidden="true" />
              <span>4W</span>
            </button>
          </div>
        </div>

        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-sm bg-status-legal-container text-on-status-legal-container text-label-sm whitespace-nowrap">
          <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>
            {state.effectiveParity} Day Legal
            {state.parityOverride !== 'AUTO' ? ' (Admin override)' : ''}
          </span>
        </span>
      </section>

      {/* Main Content Grid */}
      <div className={compact ? 'flex flex-col gap-4' : 'grid grid-cols-1 lg:grid-cols-12 gap-5 items-start'}>
        {/* Left Column: Active Pass + Best Recommended Lane + Alternates */}
        <div className={compact ? 'flex flex-col gap-3' : 'lg:col-span-5 flex flex-col gap-4'}>
          {myCheckIn && (
            <section
              className="bg-status-free-container border border-status-free/30 rounded-lg p-4 flex flex-col gap-3"
              aria-label="Active parking pass"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-label-sm text-on-status-free-container">
                    Active Parking Pass · {myCheckIn.vehicleType}
                  </p>
                  <h2 className="text-title-md text-light-on-surface mt-0.5">
                    {myCheckIn.laneName}
                  </h2>
                </div>
                <span className="font-mono text-title-lg text-on-status-free-container tabular-nums">
                  {formatCountdown(remainingMs)}
                </span>
              </div>

              <div className="flex items-center justify-between gap-3 pt-1">
                <span className="text-label-sm text-on-status-free-container/90">
                  Auto-releases in 60 min
                </span>
                <button
                  type="button"
                  onClick={() => checkOut(myCheckIn.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm bg-light-surface-container-lowest border border-light-outline-variant text-label-sm text-light-on-surface hover:bg-status-full-container hover:text-on-status-full-container transition-colors"
                >
                  <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Check Out</span>
                </button>
              </div>
            </section>
          )}

          {/* Single Best Recommended Side Lane Card */}
          <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-lg p-5 flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-label-sm text-light-on-surface-variant">
                Best {vehicleType} Side Lane
              </span>
              {recommended && (
                <span className="text-label-sm text-light-on-surface-variant tabular-nums">
                  {recommended.confidence}% conf · {recommended.minutesSinceUpdate}m ago
                </span>
              )}
            </div>

            {recommended ? (
              <>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="text-headline-lg text-light-on-surface leading-tight">
                      {recommended.name}
                    </h2>
                    <p className="text-body-md text-light-on-surface-variant mt-1 flex items-center gap-1.5">
                      <MapPin className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span className="truncate">{recommended.landmark}</span>
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <span className="font-mono text-2xl font-bold text-status-free tabular-nums">
                      {recommendedFree}
                    </span>
                    <p className="text-label-sm text-on-status-free-container">free</p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-label-sm text-light-on-surface-variant border-t border-light-outline-variant/60 pt-3">
                  <span className="inline-flex items-center gap-1 text-light-on-surface">
                    <Footprints className="w-4 h-4" aria-hidden="true" />
                    {recommended.walkMinutes} min walk to main road
                  </span>
                  <span>·</span>
                  <span>{recommended.area}</span>
                  <span>·</span>
                  <span
                    className={
                      recommended.status === 'GREEN'
                        ? 'text-on-status-free-container'
                        : 'text-on-status-filling-container'
                    }
                  >
                    {recommended.status === 'GREEN' ? 'High availability' : 'Filling fast'}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <a
                    href={recommended.googleMapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-sm bg-light-surface-container-low border border-light-outline-variant text-label-md text-light-on-surface hover:bg-light-surface-container transition-colors whitespace-nowrap"
                  >
                    <ExternalLink className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Open in Maps</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => handleMapCheckIn(recommended, vehicleType)}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-sm bg-status-free text-on-status-free text-label-md hover:bg-light-primary transition-colors whitespace-nowrap"
                  >
                    <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>I Parked Here</span>
                  </button>
                </div>
              </>
            ) : (
              <div className="py-4 text-body-md text-light-on-surface-variant">
                No legal {vehicleType} side lanes are currently open in{' '}
                {selectedArea === 'ALL' ? 'Nagpur' : selectedArea}. Try switching area or vehicle
                type.
              </div>
            )}
          </section>

          {/* Compact nearby lanes list */}
          {!compact && (
            <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-lg p-4 flex flex-col gap-2">
              <h3 className="text-label-md text-light-on-surface px-1 pb-1 border-b border-light-outline-variant/60">
                Other lanes in {selectedArea === 'ALL' ? 'Nagpur' : selectedArea}
              </h3>
              <div className="divide-y divide-light-outline-variant/40">
                {alternateLanes.map((lane) => {
                  const freeCount = vehicleType === '2W' ? lane.free2W : lane.free4W;
                  const statusTone =
                    lane.status === 'GREEN'
                      ? 'text-on-status-free-container bg-status-free-container'
                      : lane.status === 'YELLOW'
                        ? 'text-on-status-filling-container bg-status-filling-container'
                        : lane.status === 'RED'
                          ? 'text-on-status-full-container bg-status-full-container'
                          : 'text-slate-700 bg-slate-100';
                  return (
                    <button
                      key={lane.id}
                      type="button"
                      onClick={() => setFocusLaneId(lane.id)}
                      className="w-full py-2.5 px-1 text-left flex items-center justify-between gap-3 hover:bg-light-surface-container-low/60 rounded-sm transition-colors"
                    >
                      <div className="min-w-0">
                        <p className="text-label-md text-light-on-surface truncate">{lane.name}</p>
                        <p className="text-label-sm text-light-on-surface-variant tabular-nums">
                          {lane.area} · {lane.walkMinutes}m walk · {lane.confidence}% conf
                        </p>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-sm text-label-sm tabular-nums whitespace-nowrap shrink-0 ${statusTone}`}
                      >
                        {lane.status === 'DISABLED'
                          ? 'Closed'
                          : lane.status === 'RED'
                            ? 'Full'
                            : `${freeCount} free`}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}
        </div>

        {/* Right Column: Live Interactive Leaflet Map */}
        <div className={compact ? 'w-full' : 'lg:col-span-7 w-full'}>
          <NagpurMap
            lanes={state.lanes}
            vehicleType={vehicleType}
            focusArea={selectedArea === 'ALL' ? null : selectedArea}
            focusLaneId={focusLaneId}
            heightClass={compact ? 'h-[300px]' : 'h-[560px]'}
            onCheckIn={handleMapCheckIn}
            compact={compact}
          />
          {!compact && (
            <p className="mt-2 text-label-sm text-light-on-surface-variant flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>
                Click any colored lane or pulsing pin to inspect live spots, open Google Maps, or
                check in immediately.
              </span>
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
