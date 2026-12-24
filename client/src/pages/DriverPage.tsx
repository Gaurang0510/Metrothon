import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bike,
  CalendarPlus,
  Car,
  CheckCircle2,
  Clock,
  ExternalLink,
  Footprints,
  IndianRupee,
  List,
  LogOut,
  Map as MapIcon,
  ParkingSquare,
  Search,
  Share2,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import type { AreaId, ComputedLane, VehicleType } from '../../../shared/types';
import { AREA_CENTERS } from '../../../shared/types';
import { haversineDistanceMeters, recommendBestLane } from '../../../shared/occupancy';
import { useGullyPass } from '../context/GullyPassContext';
import { calculateBookingCharge } from '../../../shared/bookings';
import { ParkingFinder } from '../components/ParkingFinder';
import { parkingTypeFor, type ParkingType } from '../lib/parkingType';
import { usePermissions } from '../context/PermissionsContext';
import { useI18n } from '../i18n';
import { getAreaLabel, getLaneLandmark, getLaneName } from '../i18n/locations';
import { NagpurMap } from '../components/NagpurMap';
import { ReserveSlotModal } from '../components/ReserveSlotModal';
import { LanePhotoGallery } from '../components/LanePhotoGallery';
import { formatReportAge } from '../lib/formatAge';
import { VoiceAssistantBar } from '../components/VoiceAssistantBar';
import { ImpactPanel } from '../components/ImpactPanel';
import { DriverBookingsSection } from '../components/DriverBookingsSection';
import { LaneStatusPill, OccupancyBar } from '../components/ui/StatusPill';
import { FeeBadge } from '../components/ui/FeeBadge';
import { DataSourceBadge } from '../components/ui/DataSourceBadge';
import { DriverSkeleton } from '../components/ui/Skeleton';
import { EmptyState } from '../components/ui/EmptyState';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { BentoCard, BentoGrid } from '../components/ui/BentoGrid';
import { Drawer } from '../components/ui/Drawer';

type SortOption = 'RECOMMENDED' | 'NEAREST' | 'MOST_FREE' | 'CONFIDENCE';

function formatCountdown(msRemaining: number): string {
  const totalSec = Math.max(0, Math.floor(msRemaining / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatDistance(meters: number): string {
  if (meters >= 1000) return `${(meters / 1000).toFixed(1)} km`;
  return `${Math.round(meters)} m`;
}

function computeWalkMinutes(meters: number): number {
  return Math.max(1, Math.round(meters / 80));
}

function findNearestFreeLane(
  lanes: ComputedLane[],
  vehicleType: VehicleType,
  lat: number,
  lng: number
): { lane: ComputedLane; distanceMeters: number; freeSpots: number } | null {
  let best: { lane: ComputedLane; distanceMeters: number; freeSpots: number } | null = null;
  for (const lane of lanes) {
    if (!lane.isLegalToday || lane.status === 'RED') continue;
    const freeSpots = vehicleType === '2W' ? lane.free2W : lane.free4W;
    if (freeSpots <= 0) continue;
    const distanceMeters = haversineDistanceMeters(lat, lng, lane.center[0], lane.center[1]);
    if (!best || distanceMeters < best.distanceMeters) {
      best = { lane, distanceMeters, freeSpots };
    }
  }
  return best;
}

const VEHICLE_STORAGE_KEY = 'gullypass_vehicle_v1';

function readInitialVehicle(): VehicleType {
  try {
    const saved = window.localStorage.getItem(VEHICLE_STORAGE_KEY);
    if (saved === '2W' || saved === '4W') return saved;
  } catch {
    // Ignore storage errors
  }
  return '2W';
}

export function DriverPage({ compact = false }: { compact?: boolean }) {
  const { state, error, myCheckIn, checkIn, checkOut } = useGullyPass();
  const { userCoords, locating, requestLocation } = usePermissions();
  const { t, locale } = useI18n();

  const [selectedArea, setSelectedArea] = useState<'ALL' | AreaId>('ALL');
  const [vehicleType, setVehicleTypeState] = useState<VehicleType>(() => readInitialVehicle());
  const [voiceAnswer, setVoiceAnswer] = useState<string | null>(null);
  const deepLinkedRef = useRef(false);

  useEffect(() => {
    document.documentElement.classList.add('reduced-effects');
  }, []);

  useEffect(() => {
    if (!state || deepLinkedRef.current) return;
    const laneParam = new URLSearchParams(window.location.search).get('lane');
    if (laneParam) {
      const target = state.lanes.find((l) => l.id === laneParam);
      if (target) {
        deepLinkedRef.current = true;
        setParkingType(parkingTypeFor(target.feeType));
        setSelectedLaneId(target.id);
        setFocusLaneId(target.id);
        setDetailLane(target);
      }
    }
  }, [state]);

  const setVehicleType = (next: VehicleType) => {
    setVehicleTypeState(next);
    try {
      window.localStorage.setItem(VEHICLE_STORAGE_KEY, next);
    } catch {
      // Ignore storage errors
    }
  };

  const [searchQuery, setSearchQuery] = useState('');
  const [openOnly, setOpenOnly] = useState(false);
  const [parkingType, setParkingType] = useState<ParkingType>('free');
  const [sortBy, setSortBy] = useState<SortOption>('RECOMMENDED');
  const [mobileView, setMobileView] = useState<'LIST' | 'MAP'>('MAP');
  const [searchRevision, setSearchRevision] = useState(0);
  const [filterDrawerOpen, setFilterDrawerOpen] = useState(false);

  const userLocation = useMemo<[number, number] | null>(
    () => (userCoords ? [userCoords.lat, userCoords.lng] : null),
    [userCoords]
  );

  const [selectedLaneId, setSelectedLaneId] = useState<string | null>(null);
  const [focusLaneId, setFocusLaneId] = useState<string | null>(null);
  const [detailLane, setDetailLane] = useState<ComputedLane | null>(null);
  const [reserveTarget, setReserveTarget] = useState<{
    lane: ComputedLane;
    vehicleType: VehicleType;
  } | null>(null);
  const [confirmCheckOutOpen, setConfirmCheckOutOpen] = useState(false);
  const [checkingInId, setCheckingInId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const originPoint = useMemo<[number, number]>(() => {
    if (userLocation) return userLocation;
    if (selectedArea !== 'ALL') return AREA_CENTERS[selectedArea].center;
    return AREA_CENTERS.Sitabuldi.center;
  }, [userLocation, selectedArea]);

  const laneDistances = useMemo(() => {
    const map = new Map<string, number>();
    if (!state || !userLocation) return map;
    for (const lane of state.lanes) {
      map.set(
        lane.id,
        haversineDistanceMeters(userLocation[0], userLocation[1], lane.center[0], lane.center[1])
      );
    }
    return map;
  }, [state, userLocation]);

  const { filteredLanes, recommended, matchingPaidLanes } = useMemo(() => {
    if (!state) return { filteredLanes: [], recommended: null, matchingPaidLanes: [] as ComputedLane[] };
    const q = searchQuery.trim().toLowerCase();
    const list = state.lanes.filter((lane) => {
      if (selectedArea !== 'ALL' && lane.area !== selectedArea) return false;
      if (!compact && parkingTypeFor(lane.feeType) !== parkingType) return false;
      const freeCount = vehicleType === '2W' ? lane.free2W : lane.free4W;
      // Show only available lanes in the selected location unless the user explicitly searches by name
      if (!q && (!lane.isLegalToday || lane.status === 'RED' || freeCount <= 0)) return false;
      if (openOnly && (!lane.isLegalToday || lane.status === 'RED' || freeCount <= 0)) return false;
      if (!q) return true;
      return (
        getLaneName(lane, locale).toLowerCase().includes(q) ||
        getLaneLandmark(lane, locale).toLowerCase().includes(q) ||
        getAreaLabel(lane.area, locale).toLowerCase().includes(q) ||
        lane.name.toLowerCase().includes(q) ||
        lane.localName.toLowerCase().includes(q) ||
        lane.area.toLowerCase().includes(q) ||
        lane.landmark.toLowerCase().includes(q)
      );
    });

    const recommended = recommendBestLane(list, vehicleType, selectedArea, ...originPoint);
    list.sort((a, b) => {
      const aFree = vehicleType === '2W' ? a.free2W : a.free4W;
      const bFree = vehicleType === '2W' ? b.free2W : b.free4W;
      const aOpen = a.isLegalToday && a.status !== 'RED' && aFree > 0;
      const bOpen = b.isLegalToday && b.status !== 'RED' && bFree > 0;
      if (aOpen !== bOpen) return Number(bOpen) - Number(aOpen);

      if (sortBy === 'NEAREST') {
        const dA =
          laneDistances.get(a.id) ??
          haversineDistanceMeters(originPoint[0], originPoint[1], a.center[0], a.center[1]);
        const dB =
          laneDistances.get(b.id) ??
          haversineDistanceMeters(originPoint[0], originPoint[1], b.center[0], b.center[1]);
        return dA - dB;
      }
      if (sortBy === 'MOST_FREE') {
        return Number(b.isLegalToday) - Number(a.isLegalToday) || bFree - aFree;
      }
      if (sortBy === 'CONFIDENCE') {
        return Number(b.isLegalToday) - Number(a.isLegalToday) || b.confidence - a.confidence;
      }
      if (recommended) {
        if (a.id === recommended.id) return -1;
        if (b.id === recommended.id) return 1;
      }
      return Number(b.isLegalToday) - Number(a.isLegalToday) || bFree - aFree;
    });
    const matchingPaidLanes =
      parkingType === 'free'
        ? state.lanes.filter((lane) => {
            if (selectedArea !== 'ALL' && lane.area !== selectedArea) return false;
            if (parkingTypeFor(lane.feeType) !== 'paid') return false;
            const freeCount = vehicleType === '2W' ? lane.free2W : lane.free4W;
            if (!lane.isLegalToday || lane.status === 'RED' || freeCount <= 0) return false;
            if (!q) return true;
            return (
              getLaneName(lane, locale).toLowerCase().includes(q) ||
              getLaneLandmark(lane, locale).toLowerCase().includes(q) ||
              getAreaLabel(lane.area, locale).toLowerCase().includes(q) ||
              lane.name.toLowerCase().includes(q) ||
              lane.localName.toLowerCase().includes(q) ||
              lane.area.toLowerCase().includes(q) ||
              lane.landmark.toLowerCase().includes(q)
            );
          })
        : [];
    return { filteredLanes: list, recommended, matchingPaidLanes };
  }, [state, compact, locale, selectedArea, searchQuery, openOnly, parkingType, sortBy, vehicleType, laneDistances, originPoint]);

  const resetFilters = () => {
    setSelectedArea('ALL');
    setSearchQuery('');
    setParkingType('free');
    setOpenOnly(false);
    setSortBy('RECOMMENDED');
  };

  const handleFindNearest = async () => {
    const coords = userCoords ?? (await requestLocation({ highAccuracy: true }));
    if (!coords) return;
    setSortBy('NEAREST');
    const nearest = findNearestFreeLane(filteredLanes, vehicleType, coords.lat, coords.lng);
    if (nearest) handleSelectLane(nearest.lane.id, true);
  };

  const handleSelectLane = (laneId: string, panToMap = false) => {
    setSelectedLaneId(laneId);
    if (panToMap) {
      setFocusLaneId(laneId);
      setMobileView('MAP');
    }
  };

  const showSavedLane = (laneId: string) => {
    const lane = state?.lanes.find((item) => item.id === laneId);
    if (!lane) return;
    resetFilters();
    setParkingType(parkingTypeFor(lane.feeType));
    handleSelectLane(laneId, true);
    document.getElementById('driver-results')?.scrollIntoView({ behavior: 'smooth' });
  };

  const handleMapCheckIn = async (lane: ComputedLane, vt: VehicleType) => {
    setCheckingInId(lane.id);
    await checkIn(lane.id, vt, `Driver (${vt})`);
    setCheckingInId(null);
  };

  const handleOpenReserve = (lane: ComputedLane, vt: VehicleType) => {
    setReserveTarget({ lane, vehicleType: vt });
  };

  const tariffShort = t('driver.hourlyRate', { price: calculateBookingCharge(vehicleType, 60) });
  const pageClass = compact ? 'flex flex-col gap-3' : 'max-w-7xl mx-auto px-3 sm:px-6 py-4 sm:py-6 flex flex-col gap-5';
  const finder = !compact && (
    <ParkingFinder
      area={selectedArea}
      onAreaChange={setSelectedArea}
      vehicle={vehicleType}
      onVehicleChange={setVehicleType}
      parkingType={parkingType}
      onParkingChange={(type) => {
        setParkingType(type);
        setFocusLaneId(null);
        setSelectedLaneId(null);
        setMobileView('MAP');
      }}
      query={searchQuery}
      onQueryChange={setSearchQuery}
      laneSuggestions={(state?.lanes ?? []).map((lane) => ({
        id: lane.id,
        name: getLaneName(lane, locale),
        area: `${getAreaLabel(lane.area, locale)} · ${parkingTypeFor(lane.feeType) === 'free' ? t('fee.free') : t('fee.paid')}`,
      }))}
      onSelectLaneSuggestion={(item) => {
        handleSelectLane(item.id, true);
      }}
      hourlyRate={tariffShort}
      onFind={() => {
        setFocusLaneId(null);
        setSearchRevision((revision) => revision + 1);
        document.getElementById('driver-results')?.scrollIntoView({ behavior: 'smooth' });
      }}
    >
      <VoiceAssistantBar
        lastSpokenAnswer={voiceAnswer}
        userCoords={userCoords}
        lanes={state?.lanes}
        onApplySearch={async ({
          area,
          vehicleType: nextVehicle,
          fee,
          nearMe,
          action = 'SEARCH',
          laneId,
          searchQuery: nextQuery,
          sortBy: nextSort,
          openOnly: nextOpenOnly,
          targetView,
          spokenReply,
        }) => {
          if (action === 'RESET') {
            resetFilters();
            setVoiceAnswer(spokenReply ?? t('driver.resetFilters'));
            return;
          }
          if (action === 'VIEW_MODE' && targetView) {
            setMobileView(targetView);
            setVoiceAnswer(spokenReply ?? null);
            return;
          }
          if (action === 'SHOW_BOOKINGS') {
            document.getElementById('driver-bookings')?.scrollIntoView({ behavior: 'smooth' });
            setVoiceAnswer(spokenReply ?? null);
            return;
          }
          if (action === 'CHECK_OUT') {
            if (myCheckIn) {
              setConfirmCheckOutOpen(true);
            }
            setVoiceAnswer(
              myCheckIn
                ? spokenReply ?? t('driver.checkoutTitle')
                : 'No active free parking check-in found.'
            );
            return;
          }
          if (action === 'FILTER_OPEN') {
            if (nextOpenOnly) {
              setOpenOnly(true);
            } else {
              setFilterDrawerOpen(true);
            }
            setVoiceAnswer(spokenReply ?? null);
            return;
          }
          if (action === 'SORT' && nextSort) {
            if (nextSort === 'NEAREST' && !userCoords) {
              await requestLocation({ highAccuracy: true });
            }
            setSortBy(nextSort);
            document.getElementById('driver-results')?.scrollIntoView({ behavior: 'smooth' });
            setVoiceAnswer(spokenReply ?? null);
            return;
          }
          if (action === 'ANSWER') {
            setVoiceAnswer(spokenReply ?? null);
            return;
          }

          const nextType =
            action === 'RESERVE'
              ? 'paid'
              : action === 'CHECK_IN'
                ? 'free'
                : fee ?? parkingType;

          resetFilters();
          setSelectedArea(area);
          setVehicleType(nextVehicle);
          setParkingType(nextType);
          if (nextQuery) setSearchQuery(nextQuery);
          if (nextOpenOnly) setOpenOnly(true);

          const coords = nearMe && !userCoords ? await requestLocation({ highAccuracy: true }) : userCoords;
          if (!state) return;

          const currentSelected = selectedLaneId
            ? state.lanes.find((l) => l.id === selectedLaneId)
            : undefined;
          const explicitLane = laneId ? state.lanes.find((l) => l.id === laneId) : undefined;
          const pool = state.lanes.filter(
            (lane) =>
              parkingTypeFor(lane.feeType) === nextType && (area === 'ALL' || lane.area === area)
          );

          let match: ComputedLane | null | undefined =
            explicitLane ??
            (action === 'CHECK_IN' || action === 'DETAILS' || action === 'SHARE_WHATSAPP' || action === 'DIRECTIONS'
              ? currentSelected && (action !== 'CHECK_IN' || currentSelected.feeType === 'free')
                ? currentSelected
                : undefined
              : undefined);

          if (!match) {
            match =
              nearMe && coords
                ? findNearestFreeLane(pool, nextVehicle, coords.lat, coords.lng)?.lane
                : recommendBestLane(pool, nextVehicle, area, coords?.lat, coords?.lng);
          }

          if (nearMe && coords) {
            setSortBy('NEAREST');
          } else if (nextSort) {
            setSortBy(nextSort);
          }

          if (!match) {
            setVoiceAnswer(spokenReply ?? t('driver.noMatchTitle'));
            return;
          }

          setParkingType(parkingTypeFor(match.feeType));
          handleSelectLane(match.id, true);

          if (action === 'RESERVE' && match.feeType !== 'free') {
            handleOpenReserve(match, nextVehicle);
          } else if (action === 'CHECK_IN' && match.feeType === 'free') {
            await handleMapCheckIn(match, nextVehicle);
          } else if (action === 'DIRECTIONS') {
            window.open(match.googleMapsUrl, '_blank', 'noopener,noreferrer');
          } else if (action === 'DETAILS') {
            setDetailLane(match);
          } else if (action === 'SHARE_WHATSAPP') {
            const deepUrl = `${window.location.origin}/?lane=${encodeURIComponent(match.id)}`;
            const feeLabel =
              match.feeType === 'free'
                ? t('fee.free')
                : match.feeType === 'paid'
                  ? t('fee.paid')
                  : t('fee.reservable');
            const text = t('driver.shareWhatsAppMsg', {
              lane: getLaneName(match, locale),
              area: getAreaLabel(match.area, locale),
              fee: feeLabel,
              url: deepUrl,
            });
            window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
          } else {
            document.getElementById('driver-results')?.scrollIntoView({ behavior: 'smooth' });
          }

          if (spokenReply) {
            setVoiceAnswer(spokenReply);
          } else {
            const spots = nextVehicle === '2W' ? match.free2W : match.free4W;
            const lane = getLaneName(match, locale);
            setVoiceAnswer(
              coords
                ? t('voice.answerSpoken', {
                    lane,
                    spots,
                    dist: Math.round(haversineDistanceMeters(coords.lat, coords.lng, ...match.center)),
                  })
                : t('voice.answerSpokenNoDist', { lane, spots })
            );
          }
        }}
      />
    </ParkingFinder>
  );

  if (!state) {
    return compact ? (
      <div className="py-8 text-center text-body-md text-[var(--pe-ink-muted)]">{t('common.loading')}</div>
    ) : (
      <div className={pageClass}>
        {finder}
        <DriverSkeleton />
      </div>
    );
  }

  const isSampleLane = (lane: ComputedLane) =>
    Boolean(lane.feeNote?.startsWith('[Sample data]')) ||
    Boolean(lane.lastCaptainNote?.startsWith('[Sample data]')) ||
    state.checkIns.some(
      (c) => c.laneId === lane.id && (c.id.startsWith('sample-') || c.id.startsWith('chk-seed-'))
    );
  const remainingMs = myCheckIn ? Math.max(0, myCheckIn.expiresAt - nowMs) : 0;
  const elapsedMin = myCheckIn ? Math.floor((nowMs - myCheckIn.createdAt) / 60000) : 0;
  const buildWhatsAppShareUrl = (lane: ComputedLane) => {
    const deepUrl = `${window.location.origin}/?lane=${encodeURIComponent(lane.id)}`;
    const feeLabel =
      lane.feeType === 'free' ? t('fee.free') : lane.feeType === 'paid' ? t('fee.paid') : t('fee.reservable');
    const text = t('driver.shareWhatsAppMsg', {
      lane: getLaneName(lane, locale),
      area: getAreaLabel(lane.area, locale),
      fee: feeLabel,
      url: deepUrl,
    });
    return `https://wa.me/?text=${encodeURIComponent(text)}`;
  };
  const openLaneCount = state.lanes.filter(
    (l) => l.isLegalToday && (vehicleType === '2W' ? l.free2W : l.free4W) > 0
  ).length;
  const totalLegalFree = state.lanes
    .filter((l) => l.isLegalToday)
    .reduce((sum, l) => sum + (vehicleType === '2W' ? l.free2W : l.free4W), 0);
  const isFreeContext = parkingType === 'free';

  return (
    <div className={pageClass}>
      {finder}
      {/* Offline / Stale Data Banner */}
      {error && (
        <div
          role="status"
          className="rounded-2xl bg-amber-500/15 border border-amber-500/40 text-amber-900 dark:text-amber-100 px-4 py-2.5 text-label-sm font-semibold flex items-center gap-2"
        >
          <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{t('driver.offlineBanner')}</span>
        </div>
      )}

      {/* 50-minute Active Check-In Reminder Banner */}
      {myCheckIn && elapsedMin >= 50 && (
        <div
          role="status"
          className="rounded-2xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-900 dark:text-emerald-100 px-4 py-3 text-label-sm flex flex-wrap items-center justify-between gap-2"
        >
          <span className="font-medium">{t('driver.leaveReminder', { min: elapsedMin })}</span>
          <button
            type="button"
            onClick={() => checkOut(myCheckIn.id)}
            className="min-h-[44px] px-4 py-2 rounded-full bg-[#10b981] text-[#062118] font-bold text-label-sm"
          >
            {t('driver.imLeaving')}
          </button>
        </div>
      )}

      {/* Live Nagpur Bento Pulse Strip (Desktop & Tablet) */}
      {!compact && (
        <div className="hidden md:block">
          <BentoGrid>
            <BentoCard
              span="sm"
              accent="emerald"
              eyebrow={t('driver.liveAvail')}
              title={t('driver.lanesOpen', { count: openLaneCount })}
              description={t('driver.bentoAvailSub')}
              icon={<ParkingSquare className="w-4 h-4" aria-hidden="true" />}
              header={
                <div className="flex items-baseline gap-2">
                  <span className="font-headline text-4xl font-extrabold text-[var(--pe-ink)] tabular-nums">
                    {totalLegalFree}
                  </span>
                  <span className="text-label-md text-[#10b981] font-semibold">
                    {t('driver.spotsFree', { vehicle: vehicleType })}
                  </span>
                </div>
              }
            />
            <BentoCard
              span="sm"
              accent={recommended ? 'neutral' : 'amber'}
              eyebrow={recommended ? t('driver.topRec') : t('driver.ruleNotice')}
              title={recommended ? getLaneName(recommended, locale) : t('driver.noOpenLegal')}
              description={
                recommended
                  ? `${getAreaLabel(recommended.area, locale)} · ${t('common.minWalk', { min: recommended.walkMinutes })}${
                      recommended.minutesSinceUpdate <= 60 ? ` · ${recommended.confidence}%` : ''
                    }`
                  : t('driver.switchAreaHint')
              }
              icon={<Sparkles className="w-4 h-4" aria-hidden="true" />}
              header={
                recommended ? (
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-2xl font-bold text-[#10b981] tabular-nums">
                      {vehicleType === '2W' ? recommended.free2W : recommended.free4W}
                    </span>
                    <span className="text-label-sm text-[var(--pe-ink-muted)]">{t('driver.freeNow')}</span>
                  </div>
                ) : undefined
              }
              onClick={
                recommended
                  ? () => {
                    setSelectedLaneId(recommended.id);
                    setDetailLane(recommended);
                  }
                  : undefined
              }
            />
            <BentoCard
              span="sm"
              accent="neutral"
              eyebrow={t('driver.todayRuleTitle')}
              title={isFreeContext ? t('fee.freeNoBooking') : t('driver.tariffSub')}
              icon={<ShieldCheck className="w-4 h-4" aria-hidden="true" />}
              header={
                <div className="flex items-baseline gap-2">
                  <span className="font-mono text-2xl font-bold text-[var(--pe-ink)]">
                    {isFreeContext ? t('fee.free') : tariffShort}
                  </span>
                  {!isFreeContext && (
                    <span className="text-label-sm text-[var(--pe-ink-muted)]">
                      {t('driver.rateLabel', { vehicle: vehicleType })}
                    </span>
                  )}
                </div>
              }
            />
          </BentoGrid>
        </div>
      )}

      {/* Compact controls (/demo) */}
      {compact && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center p-0.5 rounded-full glass-inset">
            {(['ALL', 'Sitabuldi', 'Dharampeth', 'Sadar'] as const).map((area) => (
              <button
                key={area}
                type="button"
                onClick={() => setSelectedArea(area)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold ${selectedArea === area
                  ? 'bg-[var(--pe-cta-bg)] text-[var(--pe-cta-ink)]'
                  : 'text-[var(--pe-ink-muted)]'
                  }`}
              >
                {area === 'ALL' ? 'All' : area}
              </button>
            ))}
          </div>
          <div className="flex items-center p-0.5 rounded-full glass-inset">
            {(['2W', '4W'] as VehicleType[]).map((vt) => (
              <button
                key={vt}
                type="button"
                onClick={() => setVehicleType(vt)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold ${vehicleType === vt
                  ? 'bg-[var(--pe-cta-bg)] text-[var(--pe-cta-ink)]'
                  : 'text-[var(--pe-ink-muted)]'
                  }`}
              >
                {vt}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Active 60-min Pass Glass Banner */}
      {myCheckIn && (
        <section
          className="glass-strong rounded-[24px] p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4 border-[#10b981]/35"
          aria-label={t('driver.activePass')}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-full bg-[#10b981]/20 border border-[#10b981]/40 flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-5 h-5 text-[#10b981]" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <p className="text-label-sm text-[#10b981] font-semibold">
                {t('driver.activePass')} · {myCheckIn.vehicleType} · {t('driver.autoRelease')}
              </p>
              <h2 className="text-title-lg text-[var(--pe-ink)] truncate">
                {getLaneName(state.lanes.find((l) => l.id === myCheckIn.laneId), locale, myCheckIn.laneName)}
              </h2>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
            <span className="font-mono text-2xl font-bold text-[#10b981] tabular-nums">
              {formatCountdown(remainingMs)}
            </span>
            {(() => {
              const activeLane = state.lanes.find((l) => l.id === myCheckIn.laneId);
              const walkUrl = activeLane
                ? `https://www.google.com/maps/dir/?api=1&destination=${activeLane.center[0]},${activeLane.center[1]}&travelmode=walking`
                : `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(myCheckIn.laneName + ', Nagpur')}&travelmode=walking`;
              return (
                <>
                  <a
                    href={walkUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 text-label-sm glass-cta"
                  >
                    <Footprints className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{t('driver.findVehicle')}</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => showSavedLane(myCheckIn.laneId)}
                    aria-label="Show parked lane on map"
                    title="Show on map"
                    className="w-10 h-10 rounded-full glass-pill flex items-center justify-center text-[var(--pe-ink)] hover:bg-[var(--pe-surface-subtle)]"
                  >
                    <MapIcon className="w-4 h-4 text-[#10b981]" aria-hidden="true" />
                  </button>
                </>
              );
            })()}
            <button
              type="button"
              onClick={() => setConfirmCheckOutOpen(true)}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-full glass-pill text-label-sm font-semibold text-[var(--pe-ink)] hover:bg-[var(--pe-surface-subtle)] transition-colors"
            >
              <LogOut className="w-4 h-4" aria-hidden="true" />
              <span>{t('driver.checkOut')}</span>
            </button>
          </div>
        </section>
      )}

      {!compact && (
        <div id="driver-results" className="scroll-mt-24 flex items-center justify-between gap-2 px-1">
          <h2 className="text-lg sm:text-xl font-bold text-[var(--pe-ink)]">
            {t('driver.results', { count: filteredLanes.length })}
          </h2>
          <button
            type="button"
            onClick={() => setFilterDrawerOpen(true)}
            className="glass-pill inline-flex items-center gap-2 min-h-11 px-4 rounded-full text-label-md font-semibold"
          >
            <SlidersHorizontal className="size-4" aria-hidden="true" />
            {t('driver.filter')}
          </button>
        </div>
      )}

      {/* Mobile Map / List Switcher */}
      {!compact && (
        <div
          className="lg:hidden grid grid-cols-2 p-1 rounded-full glass-inset gap-1"
          role="group"
          aria-label="Switch between map and list view"
        >
          <button
            type="button"
            onClick={() => setMobileView('MAP')}
            className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-full text-label-md transition-all ${mobileView === 'MAP'
              ? 'bg-[var(--pe-cta-bg)] text-[var(--pe-cta-ink)] shadow-sm'
              : 'text-[var(--pe-ink-muted)]'
              }`}
          >
            <MapIcon className="w-4 h-4" aria-hidden="true" />
            <span>{t('driver.mapView')}</span>
          </button>
          <button
            type="button"
            onClick={() => setMobileView('LIST')}
            className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-full text-label-md transition-all ${mobileView === 'LIST'
              ? 'bg-[var(--pe-cta-bg)] text-[var(--pe-cta-ink)] shadow-sm'
              : 'text-[var(--pe-ink-muted)]'
              }`}
          >
            <List className="w-4 h-4" aria-hidden="true" />
            <span>{t('driver.listView', { count: filteredLanes.length })}</span>
          </button>
        </div>
      )}

      {/* Main Split Discovery Area */}
      <div
        id="driver-lanes-section"
        className={
          compact ? 'flex flex-col gap-3' : 'grid grid-cols-1 lg:grid-cols-12 gap-5 items-start'
        }
      >
        {/* Signature Glassmorphic Lane Cards */}
        <div
          className={`${compact
            ? 'flex flex-col gap-2.5'
            : `lg:col-span-5 flex flex-col gap-4 lg:max-h-[650px] lg:overflow-y-auto lg:pr-1 pb-2 ${mobileView === 'LIST' ? 'flex' : 'hidden lg:flex'
            }`
            }`}
        >
          {filteredLanes.length === 0 ? (
            <div className="glass-card rounded-[24px]">
              <EmptyState
                icon={<Search className="w-6 h-6" aria-hidden="true" />}
                title={
                  parkingType === 'free' && matchingPaidLanes.length > 0
                    ? 'Not a free lane — Paid parking available here'
                    : parkingType === 'free'
                      ? 'No free parking lanes available'
                      : t('driver.noMatchTitle')
                }
                description={
                  parkingType === 'free' && matchingPaidLanes.length > 0
                    ? `${matchingPaidLanes.length === 1 ? `${getLaneName(matchingPaidLanes[0], locale)} is available as a Paid lane` : `${matchingPaidLanes.length} Paid lanes are available here`} (${matchingPaidLanes.reduce((sum, l) => sum + (vehicleType === '2W' ? l.free2W : l.free4W), 0)} ${vehicleType} spots free). Switch to Paid to view on the map.`
                    : parkingType === 'free'
                      ? 'No free lane matches your selection right now. Switch to Paid parking or try another area.'
                      : t('driver.noMatchDesc')
                }
                action={
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {parkingType === 'free' && matchingPaidLanes.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setParkingType('paid');
                        }}
                        className="px-5 py-2.5 text-label-md glass-cta"
                      >
                        Show Paid Parking
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={resetFilters}
                      className="px-5 py-2.5 text-label-md glass-pill font-semibold"
                    >
                      {t('driver.resetFilters')}
                    </button>
                  </div>
                }
              />
            </div>
          ) : (
            (compact ? filteredLanes.slice(0, 1) : filteredLanes).map((lane) => {
              const isBest = recommended?.id === lane.id;
              const isSelected = selectedLaneId === lane.id;
              const freeCount = vehicleType === '2W' ? lane.free2W : lane.free4W;
              const capCount = vehicleType === '2W' ? lane.capacity2W : lane.capacity4W;
              const distM = laneDistances.get(lane.id);
              const walkMin = distM !== undefined ? computeWalkMinutes(distM) : lane.walkMinutes;
              const canCheckIn = lane.isLegalToday && lane.status !== 'RED' && freeCount > 0;
              const isDimmed = !lane.isLegalToday || lane.status === 'DISABLED' || lane.status === 'RED' || freeCount <= 0;

              return (
                <article
                  key={lane.id}
                  onClick={() => handleSelectLane(lane.id, false)}
                  className={`glass-card rounded-[24px] p-5 transition-all cursor-pointer flex flex-col gap-3.5 ${
                    isDimmed ? 'opacity-60' : ''
                  } ${isSelected
                    ? '!border-[#10b981]/60 ring-2 ring-[#10b981]/25'
                    : isBest
                      ? '!border-[#10b981]/35'
                      : 'hover:!border-[var(--pe-border-strong)]'
                    }`}
                >
                  {/* Title + Rule Pill (mirrors vehicle title + plate badge in reference) */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
                        {isBest && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#10b981]/20 border border-[#10b981]/40 text-[11px] font-semibold text-[#10b981]">
                            <Sparkles className="w-3 h-3" aria-hidden="true" />
                            {t('driver.bestMatch')}
                          </span>
                        )}
                        <LaneStatusPill status={lane.status} compact />
                        <FeeBadge feeType={lane.feeType} compact />
                        <DataSourceBadge lane={lane} compact />
                        {isSampleLane(lane) && (
                          <span className="px-2 py-0.5 rounded-full glass-inset text-label-sm font-semibold text-amber-800 dark:text-amber-200">
                            {t('impact.sampleBadge')}
                          </span>
                        )}
                      </div>
                      <h2 className="text-title-lg text-[var(--pe-ink)] leading-snug">
                        {getLaneName(lane, locale)}
                      </h2>
                      <p className="text-label-sm text-[var(--pe-ink-muted)] mt-0.5 truncate">
                        {getAreaLabel(lane.area, locale)} · {getLaneLandmark(lane, locale)}
                      </p>
                      {!lane.feeVerified && (
                        <p className="text-label-sm text-amber-800 dark:text-amber-200 mt-1">
                          {t('fee.notVerified')}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Signature 4-Column Frosted Metric Strip */}
                  <div className="grid grid-cols-4 gap-1.5 p-2.5 rounded-2xl glass-inset text-center">
                    <div className="flex flex-col items-center gap-0.5">
                      <ParkingSquare className="w-4 h-4 text-[#10b981]" aria-hidden="true" />
                      <span className="font-mono text-label-md font-bold text-[var(--pe-ink)] tabular-nums">
                        {lane.status === 'DISABLED' ? '—' : `${freeCount}/${capCount}`}
                      </span>
                      <span className="text-label-sm text-[var(--pe-ink-muted)]">{t('driver.metricOpen')}</span>
                    </div>
                    <div className="flex flex-col items-center gap-0.5">
                      <Footprints className="w-4 h-4 text-[var(--pe-ink-muted)]" aria-hidden="true" />
                      <span className="font-mono text-label-md font-bold text-[var(--pe-ink)] tabular-nums">
                        {walkMin} min
                      </span>
                      <span className="text-label-sm text-[var(--pe-ink-muted)]">{t('driver.metricWalk')}</span>
                    </div>
                    <div className="flex flex-col items-center gap-0.5">
                      <IndianRupee className="w-4 h-4 text-[var(--pe-ink-muted)]" aria-hidden="true" />
                      <span className="font-mono text-label-md font-bold text-[var(--pe-ink)] tabular-nums">
                        {lane.feeType === 'free' ? t('fee.free') : tariffShort}
                      </span>
                      <span className="text-label-sm text-[var(--pe-ink-muted)]">{vehicleType}</span>
                    </div>
                    <div className="flex flex-col items-center gap-0.5">
                      <ShieldCheck className="w-4 h-4 text-[var(--pe-ink-muted)]" aria-hidden="true" />
                      {lane.minutesSinceUpdate <= 60 ? (
                        <>
                          <span className="font-mono text-label-md font-bold text-[var(--pe-ink)] tabular-nums">
                            {lane.confidence}%
                          </span>
                          <span className="text-label-sm text-[var(--pe-ink-muted)]">
                            {formatReportAge(lane.minutesSinceUpdate, t)}
                          </span>
                        </>
                      ) : (
                        <span className="text-label-sm font-medium text-[var(--pe-ink-muted)] leading-tight">
                          {t('age.noRecentEstimate')}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Subtle occupancy bar */}
                  <OccupancyBar free={freeCount} capacity={capCount} status={lane.status} />

                  {/* Signature dashed walking-distance connector (shown only when location is available) */}
                  {distM !== undefined && (
                    <div className="flex items-center gap-2 px-1 text-[12px] text-[var(--pe-ink-muted)]">
                      <Footprints className="w-3.5 h-3.5 text-[var(--pe-ink-soft)] shrink-0" aria-hidden="true" />
                      <span className="flex-1 border-b border-dashed border-[var(--pe-border-strong)]" />
                      <span className="font-mono font-semibold text-[var(--pe-ink)] tabular-nums px-1">
                        {formatDistance(distM)}
                      </span>
                      <span className="flex-1 border-b border-dashed border-[var(--pe-border-strong)]" />
                      {vehicleType === '2W' ? (
                        <Bike className="w-3.5 h-3.5 text-[#10b981] shrink-0" aria-hidden="true" />
                      ) : (
                        <Car className="w-3.5 h-3.5 text-[#10b981] shrink-0" aria-hidden="true" />
                      )}
                    </div>
                  )}

                  {/* Crisp High-Contrast Pill CTAs */}
                  <div
                    className="flex flex-wrap items-center gap-2 pt-1"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {lane.isLegalToday && lane.feeType !== 'free' && (
                      <button
                        type="button"
                        onClick={() => handleOpenReserve(lane, vehicleType)}
                        className="flex-1 min-w-[130px] min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-label-sm glass-cta"
                      >
                        <CalendarPlus className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>{t('driver.reserveSlot')}</span>
                      </button>
                    )}

                    {lane.feeType === 'free' && (
                      <button
                        type="button"
                        disabled={!canCheckIn || checkingInId === lane.id}
                        onClick={() => handleMapCheckIn(lane, vehicleType)}
                        className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-full glass-pill text-label-sm font-semibold text-[var(--pe-ink)] hover:bg-[var(--pe-surface-subtle)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#10b981] shrink-0" aria-hidden="true" />
                        <span>{checkingInId === lane.id ? '...' : t('driver.parkedHere')}</span>
                      </button>
                    )}

                    {lane.feeType === 'free' && myCheckIn && myCheckIn.laneId === lane.id && (
                      <button
                        type="button"
                        onClick={() => checkOut(myCheckIn.id)}
                        className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-full bg-amber-500/20 border border-amber-500/40 text-label-sm font-semibold text-amber-900 dark:text-amber-100"
                      >
                        <span>{t('driver.imLeaving')}</span>
                      </button>
                    )}

                    <a
                      href={buildWhatsAppShareUrl(lane)}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`${t('driver.shareWhatsApp')} ${lane.name}`}
                      className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-full glass-pill text-label-sm font-semibold text-[var(--pe-ink)] hover:bg-[var(--pe-surface-subtle)] transition-colors"
                    >
                      <Share2 className="w-3.5 h-3.5 text-[#10b981] shrink-0" aria-hidden="true" />
                      <span>WhatsApp</span>
                    </a>

                    <button
                      type="button"
                      onClick={() => setDetailLane(lane)}
                      aria-label={`View details for ${lane.name}`}
                      className="px-3.5 py-2.5 rounded-full glass-pill text-label-sm font-semibold text-[var(--pe-ink)] hover:bg-[var(--pe-surface-subtle)] transition-colors"
                    >
                      {t('common.details')}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleSelectLane(lane.id, true)}
                      aria-label={`Show ${lane.name} on map`}
                      title="Show on map"
                      className="w-10 h-10 rounded-full glass-pill flex items-center justify-center text-[var(--pe-ink)] hover:bg-[var(--pe-surface-subtle)] transition-colors"
                    >
                      <MapIcon className="w-4 h-4" aria-hidden="true" />
                    </button>

                    <a
                      href={lane.googleMapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Open ${lane.name} in Google Maps`}
                      title="Open in Google Maps"
                      className="w-10 h-10 rounded-full glass-pill flex items-center justify-center text-[var(--pe-ink)] hover:bg-[var(--pe-surface-subtle)] transition-colors"
                    >
                      <ExternalLink className="w-4 h-4" aria-hidden="true" />
                    </a>
                  </div>
                </article>
              );
            })
          )}
        </div>

        {/* Interactive Glass Map Frame */}
        <div
          id="driver-map-section"
          className={
            compact
              ? 'w-full'
              : `lg:col-span-7 w-full lg:sticky lg:top-20 ${mobileView === 'MAP' ? 'block' : 'hidden lg:block'
              }`
          }
        >
          <NagpurMap
            lanes={filteredLanes}
            searchRevision={searchRevision}
            vehicleType={vehicleType}
            focusArea={selectedArea === 'ALL' ? null : selectedArea}
            focusLaneId={filteredLanes.some((lane) => lane.id === focusLaneId) ? focusLaneId : null}
            selectedLaneId={selectedLaneId}
            userLocation={userLocation}
            onRequestLocation={handleFindNearest}
            locatingUser={locating}
            onSelectLane={(id) => setSelectedLaneId(id)}
            heightClass={compact ? 'h-[300px]' : 'h-[54vh] min-h-[360px] max-h-[500px] lg:max-h-none lg:h-[630px]'}
            onCheckIn={handleMapCheckIn}
            onReserveLane={handleOpenReserve}
            compact={compact}
          />
          {!compact && !filteredLanes.length && (
            <div role="status" className="lg:hidden flex items-center justify-between gap-3 mt-2 px-1 text-sm text-[var(--pe-ink)]">
              <span>{t('driver.noMatchTitle')}</span>
              <button type="button" onClick={resetFilters} className="min-h-11 font-semibold underline">
                {t('driver.resetFilters')}
              </button>
            </div>
          )}
          {!compact && filteredLanes.length > 0 && (
            <p className="mt-2.5 text-[12px] text-[var(--pe-ink-muted)] flex items-center gap-1.5 px-1">
              <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{t('driver.mapHint')}</span>
            </p>
          )}
        </div>
      </div>

      {/* Reservations & QR Passes */}
      {!compact && (
        <>
          <ImpactPanel state={state} />
          <DriverBookingsSection
            nowMs={nowMs}
            onShowOnMap={showSavedLane}
          />
        </>
      )}

      <ReserveSlotModal
        lane={reserveTarget?.lane ?? null}
        initialVehicleType={reserveTarget?.vehicleType ?? vehicleType}
        onClose={() => setReserveTarget(null)}
      />

      {/* Lane Details Bottom Sheet */}
      <Drawer
        open={Boolean(detailLane)}
        onClose={() => setDetailLane(null)}
        side="bottom"
        title={detailLane ? getLaneName(detailLane, locale) : ''}
        subtitle={detailLane ? `${getAreaLabel(detailLane.area, locale)} · ${getLaneLandmark(detailLane, locale)}` : ''}
        footer={
          detailLane ? (
            <div className="flex flex-wrap items-center gap-2">
              {detailLane.isLegalToday && detailLane.feeType !== 'free' && (
                <button
                  type="button"
                  onClick={() => {
                    const target = detailLane;
                    setDetailLane(null);
                    handleOpenReserve(target, vehicleType);
                  }}
                  className="flex-1 min-w-[140px] min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-3 text-label-md glass-cta"
                >
                  <CalendarPlus className="w-4 h-4" aria-hidden="true" />
                  <span>{t('driver.reserveSlot')} · {tariffShort}</span>
                </button>
              )}
              <a
                href={detailLane.googleMapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-3 rounded-full glass-pill text-label-sm font-semibold text-[var(--pe-ink)] hover:bg-[var(--pe-surface-subtle)]"
              >
                <ExternalLink className="w-4 h-4" aria-hidden="true" />
                <span>{t('common.directions')}</span>
              </a>
              <a
                href={buildWhatsAppShareUrl(detailLane)}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-3 rounded-full glass-pill text-label-sm font-semibold text-[var(--pe-ink)] hover:bg-[var(--pe-surface-subtle)]"
              >
                <Share2 className="w-4 h-4 text-[#10b981]" aria-hidden="true" />
                <span>{t('driver.shareWhatsApp')}</span>
              </a>
            </div>
          ) : undefined
        }
      >
        {detailLane && (() => {
          const dFree = vehicleType === '2W' ? detailLane.free2W : detailLane.free4W;
          const dCap = vehicleType === '2W' ? detailLane.capacity2W : detailLane.capacity4W;
          const dDist = laneDistances.get(detailLane.id);
          const dWalk = dDist !== undefined ? computeWalkMinutes(dDist) : detailLane.walkMinutes;
          return (
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center gap-2">
                <LaneStatusPill status={detailLane.status} />
                <FeeBadge feeType={detailLane.feeType} />
                <DataSourceBadge lane={detailLane} />
                <span className="px-2.5 py-1 rounded-full glass-inset font-mono text-[11px] font-bold text-[var(--pe-ink)]">
                  {detailLane.isLegalToday ? t('driver.legalToday') : t('driver.restrictedToday')}
                </span>
              </div>
              {!detailLane.feeVerified && (
                <p className="text-label-sm text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2">
                  {t('fee.notVerified')}
                </p>
              )}
              {isSampleLane(detailLane) && <span>{t('impact.sampleBadge')}</span>}
              {detailLane.feeType !== 'free' && (
                <p className="text-[11px] text-[var(--pe-ink-muted)]">
                  {t('fee.pilotSimulation')}
                </p>
              )}

              <LanePhotoGallery lane={detailLane} />

              <div className="grid grid-cols-2 gap-2.5">
                <div className="glass-inset rounded-2xl p-3.5">
                  <span className="text-[11px] text-[var(--pe-ink-muted)]">{t('driver.twoWheeler')}</span>
                  <p className="font-mono text-xl font-bold text-[#10b981] tabular-nums mt-0.5">
                    {detailLane.free2W} / {detailLane.capacity2W}
                  </p>
                  {detailLane.feeType !== 'free' && (
                    <span className="text-[11px] text-[var(--pe-ink-muted)]">₹10/hr · ₹5 / 30m</span>
                  )}
                </div>
                <div className="glass-inset rounded-2xl p-3.5">
                  <span className="text-[11px] text-[var(--pe-ink-muted)]">{t('driver.fourWheeler')}</span>
                  <p className="font-mono text-xl font-bold text-[#10b981] tabular-nums mt-0.5">
                    {detailLane.free4W} / {detailLane.capacity4W}
                  </p>
                  {detailLane.feeType !== 'free' && (
                    <span className="text-[11px] text-[var(--pe-ink-muted)]">₹30/hr · ₹15 / 30m</span>
                  )}
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between text-label-sm">
                  <span className="text-[var(--pe-ink-muted)]">{t('driver.liveOccupancy', { vehicle: vehicleType })}</span>
                  <span className="font-mono font-semibold text-[var(--pe-ink)] tabular-nums">
                    {t('driver.ofFree', { free: dFree, cap: dCap })}
                  </span>
                </div>
                <OccupancyBar free={dFree} capacity={dCap} status={detailLane.status} />
              </div>

              {/* Dashed Distance Strip */}
              <div className="glass-inset rounded-2xl p-3.5 flex items-center gap-2 text-[12px]">
                <Footprints className="w-4 h-4 text-[#10b981] shrink-0" aria-hidden="true" />
                <span className="flex-1 border-b border-dashed border-[var(--pe-border-strong)]" />
                <span className="font-mono font-semibold text-[var(--pe-ink)] tabular-nums">
                  {dDist !== undefined
                    ? `${formatDistance(dDist)} · ${t('common.minWalk', { min: dWalk })}`
                    : t('common.minWalk', { min: dWalk })}
                </span>
                <span className="flex-1 border-b border-dashed border-[var(--pe-border-strong)]" />
                <ParkingSquare className="w-4 h-4 text-[#10b981] shrink-0" aria-hidden="true" />
              </div>

              {/* Live availability note */}
              <div className="glass-inset rounded-2xl p-4 flex flex-col gap-1.5 text-label-sm">
                <p className="text-[var(--pe-ink-muted)]">
                  {detailLane.feeType === 'free' ? t('fee.freeNoBooking') : t('driver.tariffSub')}
                </p>
              </div>

              <div className="glass-inset rounded-2xl p-4 flex flex-col gap-1 text-label-sm">
                {detailLane.minutesSinceUpdate <= 60 ? (
                  <>
                    <div className="flex items-center justify-between">
                      <span className="text-[var(--pe-ink-muted)]">{t('driver.signalConfidence')}</span>
                      <span className="font-mono font-bold text-[var(--pe-ink)]">{detailLane.confidence}%</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-[var(--pe-ink-muted)]">{t('driver.lastCaptainUpdate')}</span>
                      <span className="font-mono text-[var(--pe-ink)]">
                        {formatReportAge(detailLane.minutesSinceUpdate, t)}
                      </span>
                    </div>
                  </>
                ) : (
                  <p className="text-[var(--pe-ink-muted)]">{t('age.noRecentEstimate')}</p>
                )}
                {detailLane.lastCaptainNote && (
                  <p className="mt-1 pt-2 border-t border-[var(--pe-border)] text-[var(--pe-ink-soft)] italic">
                    “{detailLane.lastCaptainNote}”
                  </p>
                )}
              </div>

              {detailLane.feeType === 'free' && (
                <button
                  type="button"
                  disabled={!detailLane.isLegalToday || detailLane.status === 'RED' || dFree <= 0}
                  onClick={async () => {
                    await handleMapCheckIn(detailLane, vehicleType);
                    setDetailLane(null);
                  }}
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-full glass-pill text-label-md font-semibold text-[var(--pe-ink)] hover:bg-[var(--pe-surface-subtle)] disabled:opacity-40"
                >
                  <CheckCircle2 className="w-4 h-4 text-[#10b981]" aria-hidden="true" />
                  <span>{t('driver.parkedHere')} (60 min auto-release)</span>
                </button>
              )}
            </div>
          );
        })()}
      </Drawer>

      {/* Mobile Filters Bottom Sheet Drawer */}
      <Drawer
        open={filterDrawerOpen}
        onClose={() => setFilterDrawerOpen(false)}
        side="bottom"
        title={t('driver.filterDrawerTitle')}
        subtitle={t('driver.filterDrawerSub', { count: filteredLanes.length })}
        footer={
          <div className="flex items-center gap-2.5 pb-safe">
            <button
              type="button"
              onClick={resetFilters}
              className="min-h-[44px] px-4 rounded-full glass-pill text-label-md font-semibold text-[var(--pe-ink)]"
            >
              {t('common.reset')}
            </button>
            <button
              type="button"
              onClick={() => setFilterDrawerOpen(false)}
              className="flex-1 min-h-[44px] text-label-md glass-cta"
            >
              {t('driver.showLanes', { count: filteredLanes.length })}
            </button>
          </div>
        }
      >
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <span className="text-label-sm font-semibold text-[var(--pe-ink)]">{t('driver.area')}</span>
            <div className="grid grid-cols-2 gap-2">
              {(['ALL', 'Sitabuldi', 'Dharampeth', 'Sadar'] as const).map((area) => {
                const active = selectedArea === area;
                return (
                  <button
                    key={area}
                    type="button"
                    onClick={() => setSelectedArea(area)}
                    className={`min-h-[44px] rounded-2xl text-label-md font-semibold border transition-all ${active
                      ? 'bg-[var(--pe-cta-bg)] text-[var(--pe-cta-ink)] border-transparent shadow-sm'
                      : 'glass-inset text-[var(--pe-ink)]'
                      }`}
                  >
                    {area === 'ALL' ? t('driver.allAreas') : getAreaLabel(area, locale)}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-label-sm font-semibold text-[var(--pe-ink)]">{t('driver.availRules')}</span>
            <button
              type="button"
              aria-pressed={openOnly}
              onClick={() => setOpenOnly((v) => !v)}
              className={`w-full min-h-[44px] rounded-2xl text-label-md font-semibold border transition-all ${openOnly
                ? 'bg-[#10b981] border-[#10b981] text-[#062118]'
                : 'glass-inset text-[var(--pe-ink)]'
                }`}
            >
              {t('driver.openOnly')}
            </button>
          </div>

          <div className="flex flex-col gap-2">
            <label htmlFor="mobile-sort-select" className="text-label-sm font-semibold text-[var(--pe-ink)]">
              {t('driver.sortBy')}
            </label>
            <select
              id="mobile-sort-select"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              className="min-h-[46px] glass-input rounded-2xl px-4 text-body-md font-semibold"
            >
              <option value="RECOMMENDED">{t('driver.sortRecommended')}</option>
              <option value="NEAREST">{t('driver.sortNearestMe')}</option>
              <option value="MOST_FREE">{t('driver.sortMostFree')}</option>
              <option value="CONFIDENCE">{t('driver.sortConfidence')}</option>
            </select>
          </div>
        </div>
      </Drawer>

      <ConfirmDialog
        open={confirmCheckOutOpen}
        title={t('driver.checkoutTitle')}
        description={
          myCheckIn ? t('driver.checkoutDesc', { lane: myCheckIn.laneName }) : ''
        }
        confirmLabel={t('driver.checkoutConfirm')}
        cancelLabel={t('driver.stayCheckedIn')}
        tone="primary"
        onCancel={() => setConfirmCheckOutOpen(false)}
        onConfirm={async () => {
          if (myCheckIn) {
            await checkOut(myCheckIn.id);
          }
          setConfirmCheckOutOpen(false);
        }}
      />
    </div>
  );
}
