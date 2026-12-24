import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { MapContainer, Marker, Polyline, Popup, TileLayer, useMap } from 'react-leaflet';
import {
  CalendarPlus,
  CheckCircle2,
  ExternalLink,
  LocateFixed,
  ShieldCheck,
} from 'lucide-react';
import type { AreaId, ComputedLane, ComputedLaneStatus, VehicleType } from '../../../shared/types';
import { AREA_CENTERS } from '../../../shared/types';
import { useI18n } from '../i18n';
import { getAreaLabel, getLaneName } from '../i18n/locations';
import { LaneStatusPill } from './ui/StatusPill';
import { FeeBadge } from './ui/FeeBadge';
import { formatReportAge } from '../lib/formatAge';

interface NagpurMapProps {
  lanes: ComputedLane[];
  vehicleType?: VehicleType;
  heightClass?: string;
  focusArea?: AreaId | null;
  focusLaneId?: string | null;
  selectedLaneId?: string | null;
  userLocation?: [number, number] | null;
  onRequestLocation?: () => void;
  locatingUser?: boolean;
  onSelectLane?: (laneId: string) => void;
  onCheckIn?: (lane: ComputedLane, vehicleType: VehicleType) => void;
  onReserveLane?: (lane: ComputedLane, vehicleType: VehicleType) => void;
  compact?: boolean;
}

const LANE_COLORS: Record<ComputedLaneStatus, string> = {
  GREEN: '#047857',
  YELLOW: '#B45309',
  RED: '#B91C1C',
  DISABLED: '#475569',
};

function createFreeSpaceIcon(
  label: string,
  color: string,
  isPulsing: boolean,
  isSelected: boolean
): L.DivIcon {
  const safeLabel = label.replace(/[^A-Za-z0-9:\s]/g, '');
  const pulseHtml = isPulsing
    ? `<span class="gullypass-marker-pulse" style="background:${color};"></span>`
    : '';
  const selectedClass = isSelected ? ' is-selected' : '';
  return L.divIcon({
    className: 'gullypass-div-icon',
    iconSize: [0, 0],
    iconAnchor: [0, 0],
    popupAnchor: [0, -18],
    html: `<div class="gullypass-marker-wrap${selectedClass}">${pulseHtml}<span class="gullypass-marker-pill" style="background:${color};">${safeLabel}</span></div>`,
  });
}

function createUserDotIcon(): L.DivIcon {
  return L.divIcon({
    className: 'gullypass-div-icon',
    iconSize: [0, 0],
    iconAnchor: [0, 0],
    html: `<div class="parkease-user-dot" title="Your location"></div>`,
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
      map.flyTo(targetCenter, targetZoom, { duration: 0.65 });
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
  const { t, locale } = useI18n();
  const checkinVehicle: VehicleType = vehicleType ?? (lane.free2W > 0 ? '2W' : '4W');
  const rateText = checkinVehicle === '2W' ? '₹10/hr' : '₹30/hr';
  const popupFreeText = vehicleType
    ? `${vehicleType === '2W' ? lane.free2W : lane.free4W} / ${vehicleType === '2W' ? lane.capacity2W : lane.capacity4W} ${vehicleType}`
    : `2W: ${lane.free2W} · 4W: ${lane.free4W}`;

  const canCheckInHere =
    lane.isLegalToday &&
    lane.status !== 'RED' &&
    (checkinVehicle === '2W' ? lane.free2W > 0 : lane.free4W > 0);

  return (
    <div className="p-4 flex flex-col gap-3 text-[var(--pe-ink)]">
      <div className="flex flex-col gap-0.5 pr-4">
        <h3 className="text-title-md leading-snug text-[var(--pe-ink)]">{getLaneName(lane, locale)}</h3>
        <p className="text-label-sm text-[var(--pe-ink-muted)]">
          {getAreaLabel(lane.area, locale)} · {t('common.minWalk', { min: lane.walkMinutes })}
          {lane.feeType !== 'free' ? ` · ${rateText}` : ''}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <LaneStatusPill status={lane.status} compact />
        <FeeBadge feeType={lane.feeType} compact />
        <span
          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
            lane.isLegalToday
              ? 'bg-[var(--pe-free-bg)] border-[var(--pe-free-border)] text-[var(--pe-free-ink)]'
              : 'bg-[var(--pe-err-bg)] border-[var(--pe-err-border)] text-[var(--pe-err-ink)]'
          }`}
        >
          <ShieldCheck className="w-3 h-3" aria-hidden="true" />
          {lane.isLegalToday ? t('map.legalToday') : t('map.restricted')}
        </span>
      </div>

      <div className="border-t border-[var(--pe-border)] pt-2.5 flex flex-col gap-1 text-label-sm">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[var(--pe-ink-muted)]">{t('map.available')}</span>
          <span className="text-[var(--pe-ink)] tabular-nums font-semibold">{popupFreeText}</span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-[var(--pe-ink-muted)]">{t('map.confidence')}</span>
          <span className="text-[var(--pe-ink)] tabular-nums">
            {lane.minutesSinceUpdate <= 60
              ? `${lane.confidence}% · ${formatReportAge(lane.minutesSinceUpdate, t)}`
              : t('age.noRecentEstimate')}
          </span>
        </div>
      </div>

      <div className="flex flex-col gap-2 pt-0.5">
        {onReserveLane && lane.isLegalToday && lane.feeType !== 'free' && (
          <button
            type="button"
            onClick={() => onReserveLane(lane, checkinVehicle)}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-label-sm glass-cta"
          >
            <CalendarPlus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{t('driver.reserveSlot')}</span>
          </button>
        )}
        <div className="grid grid-cols-2 gap-2">
          <a
            href={lane.googleMapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-full glass-pill text-label-sm font-semibold text-[var(--pe-ink)] hover:bg-[var(--pe-surface-subtle)] whitespace-nowrap"
          >
            <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{t('common.maps')}</span>
          </a>
          <button
            type="button"
            disabled={!canCheckInHere || !onCheckIn}
            onClick={() => onCheckIn?.(lane, checkinVehicle)}
            className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-full glass-pill text-label-sm font-semibold text-[var(--pe-ink)] hover:bg-[var(--pe-surface-subtle)] disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
          >
            <CheckCircle2 className="w-3.5 h-3.5 text-[#10b981] shrink-0" aria-hidden="true" />
            <span>{t('common.checkIn')}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export function NagpurMap({
  lanes,
  vehicleType,
  heightClass = 'h-[520px]',
  focusArea = null,
  focusLaneId = null,
  selectedLaneId = null,
  userLocation = null,
  onRequestLocation,
  locatingUser = false,
  onSelectLane,
  onCheckIn,
  onReserveLane,
  compact = false,
}: NagpurMapProps) {
  const { t, locale } = useI18n();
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

  const userIcon = useMemo(() => createUserDotIcon(), []);

  const markerIcons = useMemo(() => {
    const map = new Map<string, L.DivIcon>();
    for (const lane of lanes) {
      const isSelected = lane.id === selectedLaneId;
      if (lane.status === 'GREEN' || lane.status === 'YELLOW') {
        const count = vehicleType ? (vehicleType === '2W' ? lane.free2W : lane.free4W) : lane.totalFree;
        const suffix = lane.feeType === 'free' ? 'FREE' : 'OPEN';
        const label = vehicleType ? `${vehicleType}: ${count} ${suffix}` : `${count} ${suffix}`;
        map.set(lane.id, createFreeSpaceIcon(label, LANE_COLORS[lane.status], true, isSelected));
      } else if (lane.status === 'RED') {
        map.set(lane.id, createFreeSpaceIcon('FULL', LANE_COLORS.RED, false, isSelected));
      } else {
        map.set(lane.id, createFreeSpaceIcon('CLOSED', LANE_COLORS.DISABLED, false, isSelected));
      }
    }
    return map;
  }, [lanes, vehicleType, selectedLaneId]);

  return (
    <div
      className={`relative w-full ${heightClass} rounded-[26px] overflow-hidden border border-[var(--pe-glass-border)] shadow-[var(--pe-glass-shadow)] bg-[var(--pe-canvas)]`}
    >
      {/* Frosted glass area quick-jump strip */}
      <div
        className="absolute z-[400] top-3 left-14 right-3 flex items-start justify-between gap-2 pointer-events-none"
      >
        <div
          className="pointer-events-auto flex flex-nowrap overflow-x-auto no-scrollbar items-center gap-1 p-1 rounded-full glass-strong shadow-[var(--shadow-float)] max-w-[calc(100%-52px)]"
          aria-label="Quick jump to Nagpur areas"
        >
          {(Object.keys(AREA_CENTERS) as AreaId[]).map((area) => {
            const isActive = activeJump === area;
            return (
              <button
                key={area}
                type="button"
                onClick={() => handleJump(area)}
                className={`px-3 py-1 rounded-full text-label-sm font-semibold whitespace-nowrap transition-all ${
                  isActive
                    ? 'bg-[var(--pe-cta-bg)] text-[var(--pe-cta-ink)] shadow-xs'
                    : 'text-[var(--pe-ink)] hover:bg-[var(--pe-surface-subtle)]'
                }`}
              >
                {getAreaLabel(area, locale)}
              </button>
            );
          })}
        </div>

        {onRequestLocation && !compact && (
          <button
            type="button"
            onClick={onRequestLocation}
            disabled={locatingUser}
            title="Center on my location"
            aria-label="Use my current location"
            className="pointer-events-auto w-10 h-10 rounded-full glass-strong shadow-[var(--shadow-float)] flex items-center justify-center text-[#10b981] hover:bg-[var(--pe-surface-subtle)] disabled:opacity-50 transition-colors shrink-0"
          >
            <LocateFixed className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
      </div>

      <MapContainer
        center={AREA_CENTERS.Sitabuldi.center}
        zoom={AREA_CENTERS.Sitabuldi.zoom}
        minZoom={13}
        maxZoom={18}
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

        {userLocation && (
          <Marker position={userLocation} icon={userIcon}>
            <Popup>
              <div className="p-3 text-label-sm font-semibold text-[#172b2a]">{t('map.yourLocation')}</div>
            </Popup>
          </Marker>
        )}

        {lanes.map((lane) => {
          const color = LANE_COLORS[lane.status];
          const isDisabled = lane.status === 'DISABLED';
          const isSelected = lane.id === selectedLaneId;
          const icon = markerIcons.get(lane.id);

          return (
            <Fragment key={lane.id}>
              <Polyline
                positions={lane.coordinates}
                pathOptions={{
                  color: isSelected ? '#102A2A' : '#FFFFFF',
                  weight: isSelected ? 14 : isDisabled ? 9 : 11,
                  opacity: isSelected ? 0.85 : 0.92,
                  lineCap: 'round',
                  lineJoin: 'round',
                }}
              />
              <Polyline
                positions={lane.coordinates}
                eventHandlers={{
                  click: () => onSelectLane?.(lane.id),
                }}
                pathOptions={{
                  color,
                  weight: isSelected ? 9 : isDisabled ? 5 : 7,
                  opacity: isDisabled ? 0.85 : 0.96,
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
                <Marker
                  position={lane.center}
                  icon={icon}
                  zIndexOffset={
                    isSelected ? 1000 : lane.status === 'GREEN' || lane.status === 'YELLOW' ? 500 : 100
                  }
                  eventHandlers={{
                    click: () => onSelectLane?.(lane.id),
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
                </Marker>
              )}
            </Fragment>
          );
        })}
      </MapContainer>

      {/* Frosted floating legend (scrolls nicely on 320px phones!) */}
      <div
        className="absolute z-[400] bottom-3 left-3 max-w-[calc(100%-24px)] glass-strong rounded-full px-3 py-1.5 shadow-[var(--shadow-float)] text-[10px] sm:text-[11px] leading-tight text-[var(--pe-ink)] overflow-x-auto no-scrollbar"
        aria-label="Map status legend"
      >
        <div className="flex flex-nowrap items-center gap-x-2.5 sm:gap-x-3 font-medium whitespace-nowrap">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-1.5 rounded-full bg-[#10b981]" />
            <span>{t('common.free')}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-1.5 rounded-full bg-[#f59e0b]" />
            <span>{t('map.limited')}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-1.5 rounded-full bg-[#dc2626]" />
            <span>{t('common.full')}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3.5 h-0 border-t-2 border-dashed border-[#64748b]" />
            <span>{t('map.ruleClosed')}</span>
          </span>
        </div>
      </div>
    </div>
  );
}
