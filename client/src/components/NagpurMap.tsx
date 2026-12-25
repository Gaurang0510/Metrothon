import { DemandBadge, DriverLaneStatus } from './ui/DemandBadge';
import { vehicleDemand } from '../../../shared/occupancy';
import { calculateBookingCharge } from '../../../shared/bookings';
import { Fragment, useEffect, useMemo, useState } from 'react';
import L from 'leaflet';
import { MapContainer, Marker, Polyline, Popup, TileLayer, useMap } from 'react-leaflet';
import {
  CalendarPlus,
  CheckCircle2,
  ExternalLink,
  LocateFixed,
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
  searchRevision?: number;
  selectedLaneId?: string | null;
  userLocation?: [number, number] | null;
  onRequestLocation?: () => void;
  locatingUser?: boolean;
  onSelectLane?: (laneId: string) => void;
  onCheckIn?: (lane: ComputedLane, vehicleType: VehicleType) => void;
  onReserveLane?: (lane: ComputedLane, vehicleType: VehicleType) => void;
  onDirections?: (lane: ComputedLane, vehicleType: VehicleType) => void;
  compact?: boolean;
}

const LANE_COLORS: Record<ComputedLaneStatus, string> = {
  GREEN: '#059669',
  YELLOW: '#D97706',
  RED: '#DC2626',
  DISABLED: '#475569',
};

function createFreeSpaceIcon(
  label: string,
  color: string,
  isPulsing: boolean,
  isSelected: boolean
): L.DivIcon {
  const safeLabel = label.replace(/[^\p{L}\p{M}0-9:₹\s]/gu, '');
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
  lanes,
  area,
  focusLaneId,
  searchRevision,
}: {
  lanes: ComputedLane[];
  area: AreaId;
  focusLaneId: string | null;
  searchRevision: number;
}) {
  const map = useMap();
  const bounds = L.latLngBounds([]);
  for (const lane of lanes) {
    if (lane.area !== area || (focusLaneId && lane.id !== focusLaneId)) continue;
    bounds.extend(lane.center);
    for (const point of lane.coordinates) bounds.extend(point);
  }
  const hasLanes = bounds.isValid();
  if (!hasLanes) bounds.extend(AREA_CENTERS[area].center);
  const south = bounds.getSouth();
  const west = bounds.getWest();
  const north = bounds.getNorth();
  const east = bounds.getEast();

  // Depend on geographic bounds, not the snapshot object. Live counts can
  // refresh without moving the map while a driver is exploring it.
  useEffect(() => {
    const container = map.getContainer();
    const fit = () => {
      // The mobile list tab hides the Leaflet container until Map is selected.
      if (!container.clientWidth || !container.clientHeight) return;
      map.invalidateSize({ animate: false });
      map.fitBounds([[south, west], [north, east]], {
        paddingTopLeft: [55, 86],
        paddingBottomRight: [55, 64],
        maxZoom: hasLanes ? 17 : AREA_CENTERS[area].zoom,
        animate: false,
      });
    };
    const observer = new ResizeObserver(fit);
    observer.observe(container);
    return () => observer.disconnect();
  }, [map, south, west, north, east, hasLanes, area, searchRevision]);

  return null;
}

function LanePopupCard({
  lane,
  vehicleType,
  onCheckIn,
  onReserveLane,
  onDirections,
}: {
  lane: ComputedLane;
  vehicleType?: VehicleType;
  onCheckIn?: (lane: ComputedLane, vehicleType: VehicleType) => void;
  onReserveLane?: (lane: ComputedLane, vehicleType: VehicleType) => void;
  onDirections?: (lane: ComputedLane, vehicleType: VehicleType) => void;
}) {
  const { t, locale } = useI18n();
  const checkinVehicle: VehicleType = vehicleType ?? (lane.free2W > 0 ? '2W' : '4W');
  const rateText = t('driver.hourlyRate', { price: calculateBookingCharge(checkinVehicle, 60) });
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
        {vehicleType
          ? <DriverLaneStatus lane={lane} vehicle={vehicleType} />
          : <LaneStatusPill status={lane.status} compact />}
        <FeeBadge feeType={lane.feeType} compact />
        {lane.feeNote?.startsWith('[Sample data]') && <span>{t('impact.sampleBadge')}</span>}
        <span className="sr-only">{lane.name}</span>
      </div>

      <div className="border-t border-[var(--pe-border)] pt-2.5 flex flex-col gap-1 text-label-sm">
        {vehicleType && vehicleDemand(lane, vehicleType).incoming > 0 ? (
          <DemandBadge lane={lane} vehicle={vehicleType} />
        ) : (
          <>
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
          </>
        )}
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
        <div className={lane.feeType === 'free' ? 'grid grid-cols-2 gap-2' : 'flex'}>
          <a
            href={lane.googleMapsUrl}
            onClick={(event) => {
              if (!onDirections) return;
              event.preventDefault();
              onDirections(lane, checkinVehicle);
            }}
            target="_blank"
            rel="noopener noreferrer"
            className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-full glass-pill text-label-sm font-semibold text-[var(--pe-ink)] hover:bg-[var(--pe-surface-subtle)] whitespace-nowrap"
          >
            <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{t('common.maps')}</span>
          </a>
          {lane.feeType === 'free' && (
            <button
              type="button"
              disabled={!canCheckInHere || !onCheckIn}
              onClick={() => onCheckIn?.(lane, checkinVehicle)}
              className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-full glass-pill text-label-sm font-semibold text-[var(--pe-ink)] hover:bg-[var(--pe-surface-subtle)] disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-[#10b981] shrink-0" aria-hidden="true" />
              <span>{t('common.checkIn')}</span>
            </button>
          )}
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
  searchRevision = 0,
  selectedLaneId = null,
  userLocation = null,
  onRequestLocation,
  locatingUser = false,
  onSelectLane,
  onCheckIn,
  onReserveLane,
  onDirections,
  compact = false,
}: NagpurMapProps) {
  const { t, locale } = useI18n();
  const areas = (Object.keys(AREA_CENTERS) as AreaId[]).filter((area) => lanes.some((lane) => lane.area === area));
  const [jump, setJump] = useState<{ area: AreaId; laneId: string | null; revision: number }>({
    area: 'Sitabuldi', laneId: null, revision: 0,
  });
  const focusedArea = lanes.find((lane) => lane.id === focusLaneId)?.area;
  useEffect(() => {
    setJump((prev) => ({
      area: focusArea ?? focusedArea ?? prev.area,
      laneId: focusLaneId,
      revision: prev.revision + 1,
    }));
  }, [focusArea, focusLaneId, focusedArea]);

  const activeJump = focusArea ?? (areas.includes(jump.area) ? jump.area : areas[0] ?? 'Sitabuldi');
  const handleJump = (area: AreaId) => {
    setJump((prev) => ({ area, laneId: null, revision: prev.revision + 1 }));
  };

  const userIcon = useMemo(() => createUserDotIcon(), []);

  const markerIcons = useMemo(() => {
    const map = new Map<string, L.DivIcon>();
    for (const lane of lanes) {
      const isSelected = lane.id === selectedLaneId;
      if (lane.status === 'GREEN' || lane.status === 'YELLOW') {
        const count = vehicleType ? (vehicleType === '2W' ? lane.free2W : lane.free4W) : lane.totalFree;
        const suffix = lane.feeType === 'free' ? t('fee.free') : t('fee.paid');
        const label = `${count} ${suffix}`;
        map.set(lane.id, createFreeSpaceIcon(label, LANE_COLORS[lane.status], true, isSelected));
      } else if (lane.status === 'RED') {
        map.set(lane.id, createFreeSpaceIcon(t('common.full'), LANE_COLORS.RED, false, isSelected));
      } else {
        map.set(lane.id, createFreeSpaceIcon(t('common.closed'), LANE_COLORS.DISABLED, false, isSelected));
      }
    }
    return map;
  }, [lanes, vehicleType, selectedLaneId, t]);

  return (
    <div
      className={`parking-map relative isolate w-full ${heightClass} rounded-[26px] overflow-hidden border border-[var(--pe-glass-border)] shadow-[var(--pe-glass-shadow)] bg-[var(--pe-canvas)]`}
    >
      {/* Frosted glass area quick-jump strip */}
      <div
        className="map-shortcuts absolute z-[400] top-3 left-14 right-3 flex items-start justify-end gap-2 pointer-events-none"
      >
        {areas.length > 1 && <div
          className="pointer-events-auto mr-auto flex flex-nowrap overflow-x-auto no-scrollbar items-center gap-1 p-1 rounded-full glass-strong shadow-[var(--shadow-float)] max-w-[calc(100%-52px)]"
          aria-label="Quick jump to Nagpur areas"
        >
          {areas.map((area) => {
            const isActive = activeJump === area;
            return (
              <button
                key={area}
                type="button"
                onClick={() => handleJump(area)}
                className={`px-1.5 sm:px-3 py-1 rounded-full text-xs sm:text-sm font-semibold whitespace-nowrap transition-all ${
                  isActive
                    ? 'bg-[var(--pe-cta-bg)] text-[var(--pe-cta-ink)] shadow-xs'
                    : 'text-[var(--pe-ink)] hover:bg-[var(--pe-surface-subtle)]'
                }`}
              >
                {getAreaLabel(area, locale)}
              </button>
            );
          })}
        </div>}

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
        center={AREA_CENTERS[activeJump].center}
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
          lanes={lanes}
          area={activeJump}
          focusLaneId={jump.laneId}
          searchRevision={searchRevision + jump.revision}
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
                    onDirections={onDirections}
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
                      onDirections={onDirections}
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
            <span>{t('map.available')}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-1.5 rounded-full bg-[#f59e0b]" />
            <span>{t('map.limited')}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-1.5 rounded-full bg-[#dc2626]" />
            <span>{t('common.full')}</span>
          </span>
        </div>
      </div>
    </div>
  );
}
