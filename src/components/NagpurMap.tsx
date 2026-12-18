import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { MapContainer, Marker, Polyline, Popup, TileLayer, useMap } from 'react-leaflet';
import { ExternalLink, CheckCircle2, Clock, ShieldCheck, Ban, CalendarPlus } from 'lucide-react';
import type { AreaId, ComputedLane, ComputedLaneStatus, VehicleType } from '../types';
import { AREA_CENTERS } from '../types';
import { useI18n } from '../i18n';

interface NagpurMapProps {
  lanes: ComputedLane[];
  vehicleType?: VehicleType;
  heightClass?: string;
  focusArea?: AreaId | null;
  focusLaneId?: string | null;
  onCheckIn?: (lane: ComputedLane, vehicleType: VehicleType) => void;
  onReserveLane?: (lane: ComputedLane, vehicleType: VehicleType) => void;
  compact?: boolean;
}

const LANE_COLORS: Record<ComputedLaneStatus, string> = {
  GREEN: '#10B981',
  YELLOW: '#F59E0B',
  RED: '#EF4444',
  DISABLED: '#64748B',
};

function createFreeSpaceIcon(label: string, color: string, isPulsing: boolean): L.DivIcon {
  const safeLabel = label.replace(/[^A-Za-z0-9:\s]/g, '');
  const pulseHtml = isPulsing
    ? `<span class="gullypass-marker-pulse" style="background:${color};"></span>`
    : '';
  return L.divIcon({
    className: 'gullypass-div-icon',
    iconSize: [0, 0],
    iconAnchor: [0, 0],
    popupAnchor: [0, -16],
    html: `<div class="gullypass-marker-wrap">${pulseHtml}<span class="gullypass-marker-pill" style="background:${color};">${safeLabel}</span></div>`,
  });
}

function MapController({
  targetCenter,
  targetZoom,
}: {
  targetCenter: [number, number] | null;
  targetZoom: number;
}) {
  const map = useMap();

  useEffect(() => {
    const container = map.getContainer();
    const ro = new ResizeObserver(() => {
      map.invalidateSize({ animate: false });
    });
    ro.observe(container);
    const timer = window.setTimeout(() => map.invalidateSize({ animate: false }), 180);
    return () => {
      ro.disconnect();
      window.clearTimeout(timer);
    };
  }, [map]);

  useEffect(() => {
    if (targetCenter) {
      map.flyTo(targetCenter, targetZoom, { duration: 0.7 });
    }
  }, [map, targetCenter, targetZoom]);

  return null;
}

function LanePopupCard({
  lane,
  vehicleType,
  onCheckIn,
  onReserveLane,
}: {
  lane: ComputedLane;
  vehicleType?: VehicleType;
  onCheckIn?: (lane: ComputedLane, vehicleType: VehicleType) => void;
  onReserveLane?: (lane: ComputedLane, vehicleType: VehicleType) => void;
}) {
  const { t } = useI18n();
  const vehicleLabel = vehicleType
    ? vehicleType === '2W'
      ? 'Two-Wheeler (2W)'
      : 'Four-Wheeler (4W)'
    : '2W & 4W Mixed';

  const popupFreeText = vehicleType
    ? `${vehicleType === '2W' ? lane.free2W : lane.free4W} ${vehicleType} free`
    : `2W: ${lane.free2W} · 4W: ${lane.free4W}`;

  const statusPillClass =
    lane.status === 'GREEN'
      ? 'bg-status-free-container text-on-status-free-container'
      : lane.status === 'YELLOW'
        ? 'bg-status-filling-container text-on-status-filling-container'
        : lane.status === 'RED'
          ? 'bg-status-full-container text-on-status-full-container'
          : 'bg-slate-100 text-slate-700';

  const checkinVehicle: VehicleType = vehicleType ?? (lane.free2W > 0 ? '2W' : '4W');
  const canCheckInHere =
    lane.isLegalToday &&
    lane.status !== 'RED' &&
    (checkinVehicle === '2W' ? lane.free2W > 0 : lane.free4W > 0);

  return (
    <div className="p-3.5 flex flex-col gap-2.5 text-light-on-surface">
      <div className="flex flex-col gap-0.5 pr-4">
        <h3 className="text-title-md leading-snug text-light-on-surface">{lane.name}</h3>
        <p className="text-label-sm text-light-on-surface-variant">
          {lane.area} · {lane.walkMinutes} min walk
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <span
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-sm text-label-sm tabular-nums ${statusPillClass}`}
        >
          {lane.status === 'GREEN' && <CheckCircle2 className="w-3 h-3" aria-hidden="true" />}
          {lane.status === 'YELLOW' && <Clock className="w-3 h-3" aria-hidden="true" />}
          {lane.status === 'RED' && <Ban className="w-3 h-3" aria-hidden="true" />}
          {lane.status === 'DISABLED' ? 'Closed (Rule)' : lane.status}
        </span>
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-sm text-label-sm bg-status-legal-container text-on-status-legal-container">
          <ShieldCheck className="w-3 h-3" aria-hidden="true" />
          {lane.isLegalToday ? 'Legal today' : 'Restricted'}
        </span>
      </div>

      <div className="border-t border-light-outline-variant/60 pt-2 flex flex-col gap-1 text-label-sm">
        <div className="flex items-center justify-between gap-2">
          <span className="text-light-on-surface-variant">Vehicle</span>
          <span className="text-light-on-surface">{vehicleLabel}</span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-light-on-surface-variant">Available</span>
          <span className="text-light-on-surface tabular-nums font-semibold">{popupFreeText}</span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-light-on-surface-variant">Confidence</span>
          <span className="text-light-on-surface tabular-nums">
            Updated {lane.minutesSinceUpdate}m ago · {lane.confidence}%
          </span>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 pt-1">
        <a
          href={lane.googleMapsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-sm bg-light-surface-container-low border border-light-outline-variant text-label-sm text-light-on-surface hover:bg-light-surface-container whitespace-nowrap"
        >
          <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{t('driver.openInMaps')}</span>
        </a>
        <button
          type="button"
          disabled={!canCheckInHere || !onCheckIn}
          onClick={() => onCheckIn?.(lane, checkinVehicle)}
          className="inline-flex items-center justify-center px-2.5 py-2 rounded-sm bg-status-free text-on-status-free text-label-sm hover:bg-light-primary disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
        >
          {t('driver.parkedHere')}
        </button>
      </div>
      {onReserveLane && lane.isLegalToday && (
        <button
          type="button"
          onClick={() => onReserveLane(lane, checkinVehicle)}
          className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-sm bg-light-secondary text-light-on-secondary text-label-sm hover:opacity-95 whitespace-nowrap"
        >
          <CalendarPlus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{t('driver.reserveSlot')}</span>
        </button>
      )}
    </div>
  );
}

export function NagpurMap({
  lanes,
  vehicleType,
  heightClass = 'h-[480px]',
  focusArea = null,
  focusLaneId = null,
  onCheckIn,
  onReserveLane,
  compact = false,
}: NagpurMapProps) {
  const { t } = useI18n();
  const [activeJump, setActiveJump] = useState<AreaId>('Sitabuldi');
  const [flyTarget, setFlyTarget] = useState<{ center: [number, number]; zoom: number } | null>(null);
  const lastFocusLaneRef = useRef<string | null>(null);

  useEffect(() => {
    if (focusArea && AREA_CENTERS[focusArea]) {
      setActiveJump(focusArea);
      setFlyTarget({ center: AREA_CENTERS[focusArea].center, zoom: AREA_CENTERS[focusArea].zoom });
    }
  }, [focusArea]);

  useEffect(() => {
    if (!focusLaneId || focusLaneId === lastFocusLaneRef.current) return;
    const lane = lanes.find((l) => l.id === focusLaneId);
    if (lane) {
      lastFocusLaneRef.current = focusLaneId;
      setActiveJump(lane.area);
      setFlyTarget({ center: lane.center, zoom: 17 });
    }
  }, [focusLaneId, lanes]);

  const handleJump = (area: AreaId) => {
    setActiveJump(area);
    setFlyTarget({ center: AREA_CENTERS[area].center, zoom: AREA_CENTERS[area].zoom });
  };

  const markerIcons = useMemo(() => {
    const map = new Map<string, L.DivIcon>();
    for (const lane of lanes) {
      if (lane.status === 'GREEN' || lane.status === 'YELLOW') {
        const count = vehicleType ? (vehicleType === '2W' ? lane.free2W : lane.free4W) : lane.totalFree;
        const label = vehicleType ? `${vehicleType}: ${count}` : `${count} FREE`;
        map.set(lane.id, createFreeSpaceIcon(label, LANE_COLORS[lane.status], true));
      } else if (lane.status === 'RED') {
        map.set(lane.id, createFreeSpaceIcon('FULL', LANE_COLORS.RED, false));
      } else {
        map.set(lane.id, createFreeSpaceIcon('CLOSED', LANE_COLORS.DISABLED, false));
      }
    }
    return map;
  }, [lanes, vehicleType]);

  return (
    <div
      className={`relative w-full ${heightClass} rounded-lg overflow-hidden border border-light-outline-variant bg-light-surface-container-low`}
    >
      {/* Quick-jump buttons to pan between Sitabuldi, Dharampeth, and Sadar */}
      <div
        className={`absolute z-[400] top-3 left-12 flex flex-wrap items-center gap-1 p-1 rounded-md bg-light-surface-container-lowest/95 border border-light-outline-variant shadow-sm ${
          compact ? 'max-w-[calc(100%-60px)]' : ''
        }`}
        aria-label="Quick jump to Nagpur areas"
      >
        {(Object.keys(AREA_CENTERS) as AreaId[]).map((area) => {
          const isActive = activeJump === area;
          return (
            <button
              key={area}
              type="button"
              onClick={() => handleJump(area)}
              className={`px-2.5 py-1 rounded-sm text-label-sm whitespace-nowrap transition-colors ${
                isActive
                  ? 'bg-light-secondary text-light-on-secondary'
                  : 'text-light-on-surface hover:bg-light-surface-container-low'
              }`}
            >
              {AREA_CENTERS[area].label}
            </button>
          );
        })}
      </div>

      <MapContainer
        center={AREA_CENTERS.Sitabuldi.center}
        zoom={AREA_CENTERS.Sitabuldi.zoom}
        scrollWheelZoom={true}
        zoomControl={true}
        className="w-full h-full"
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />

        <MapController
          targetCenter={flyTarget?.center ?? null}
          targetZoom={flyTarget?.zoom ?? 16}
        />

        {lanes.map((lane) => {
          const color = LANE_COLORS[lane.status];
          const isDisabled = lane.status === 'DISABLED';
          const icon = markerIcons.get(lane.id);

          return (
            <Fragment key={lane.id}>
              <Polyline
                positions={lane.coordinates}
                pathOptions={{
                  color: '#FFFFFF',
                  weight: isDisabled ? 9 : 11,
                  opacity: 0.9,
                  lineCap: 'round',
                  lineJoin: 'round',
                }}
              />
              <Polyline
                positions={lane.coordinates}
                pathOptions={{
                  color,
                  weight: isDisabled ? 5 : 7,
                  opacity: isDisabled ? 0.85 : 0.95,
                  dashArray: isDisabled ? '8 8' : undefined,
                  lineCap: 'round',
                  lineJoin: 'round',
                }}
              >
                <Popup>
                  <LanePopupCard
                    lane={lane}
                    vehicleType={vehicleType}
                    onCheckIn={onCheckIn}
                    onReserveLane={onReserveLane}
                  />
                </Popup>
              </Polyline>

              {icon && (
                <Marker position={lane.center} icon={icon}>
                  <Popup>
                    <LanePopupCard
                      lane={lane}
                      vehicleType={vehicleType}
                      onCheckIn={onCheckIn}
                      onReserveLane={onReserveLane}
                    />
                  </Popup>
                </Marker>
              )}
            </Fragment>
          );
        })}
      </MapContainer>

      {/* Compact floating legend in bottom-left corner */}
      <div
        className="absolute z-[400] bottom-3 left-3 bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md px-3 py-2 shadow-sm text-[11px] leading-tight text-light-on-surface flex flex-col gap-1.5"
        aria-label="Map legend"
      >
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3.5 h-1.5 rounded-full bg-[#10B981]" />
            <span>{t('common.free')}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3.5 h-1.5 rounded-full bg-[#F59E0B]" />
            <span>{t('driver.fillingFast')}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3.5 h-1.5 rounded-full bg-[#EF4444]" />
            <span>{t('common.full')}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-4 h-0 border-t-2 border-dashed border-[#64748B]" />
            <span>{t('common.closed')}</span>
          </span>
        </div>
        {!compact && (
          <div className="flex items-center gap-1.5 text-light-on-surface-variant">
            <span className="w-2.5 h-2.5 rounded-full bg-[#10B981] ring-2 ring-[#10B981]/35" />
            <span>Pulsing pin = open spots available</span>
          </div>
        )}
      </div>
    </div>
  );
}
