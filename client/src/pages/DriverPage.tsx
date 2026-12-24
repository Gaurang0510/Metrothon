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
  LocateFixed,
  LogOut,
  Map as MapIcon,
  MapPin,
  Navigation,
  ParkingSquare,
  RotateCcw,
  Search,
  Settings2,
  Share2,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import type { AreaId, ComputedLane, VehicleType } from '../../../shared/types';
import { AREA_CENTERS } from '../../../shared/types';
import { haversineDistanceMeters, recommendBestLane } from '../../../shared/occupancy';
import { useGullyPass } from '../context/GullyPassContext';
import { useOnboarding } from '../context/OnboardingContext';
import { usePermissions } from '../context/PermissionsContext';
import { LOCALE_OPTIONS, useI18n } from '../i18n';
import { getAreaLabel, getLaneLandmark, getLaneName } from '../i18n/locations';
import { NagpurMap } from '../components/NagpurMap';
import { ReserveSlotModal } from '../components/ReserveSlotModal';
import { HowItWorksModal } from '../components/HowItWorksModal';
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

const RECENT_SEARCHES_KEY = 'parkease_recent_searches_v1';

function readRecentSearches(): string[] {
  try {
    const raw = window.localStorage.getItem(RECENT_SEARCHES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 4).filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function saveRecentSearch(term: string, prev: string[]): string[] {
  const clean = term.trim();
  if (!clean) return prev;
  const next = [clean, ...prev.filter((s) => s.toLowerCase() !== clean.toLowerCase())].slice(0, 4);
  try {
    window.localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
  return next;
}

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
const SETUP_DONE_KEY = 'gullypass_setup_done_v1';

function readInitialVehicle(): VehicleType {
  try {
    const saved = window.localStorage.getItem(VEHICLE_STORAGE_KEY);
    if (saved === '2W' || saved === '4W') return saved;
  } catch {
    // Ignore storage errors
  }
  return '2W';
}

function readSetupDone(): boolean {
  try {
    return window.localStorage.getItem(SETUP_DONE_KEY) === '1';
  } catch {
    return false;
  }
}

export function DriverPage({ compact = false }: { compact?: boolean }) {
  const { state, error, myCheckIn, checkIn, checkOut } = useGullyPass();
  const { maybeAutoOpen, openTour } = useOnboarding();
  const {
    userCoords,
    locating,
    locationPermission,
    watchingLocation,
    locationError,
    requestLocation,
    startWatchingLocation,
    stopWatchingLocation,
    openPermissionsDrawer,
  } = usePermissions();
  const { t, locale, setLocale } = useI18n();

  const [selectedArea, setSelectedArea] = useState<'ALL' | AreaId>('ALL');
  const [vehicleType, setVehicleTypeState] = useState<VehicleType>(() => readInitialVehicle());
  const [setupDone, setSetupDone] = useState<boolean>(() => readSetupDone());
  const [pickerStep, setPickerStep] = useState<'LANG' | 'VEHICLE'>('LANG');
  const [showMore, setShowMore] = useState(false);
  const [howItWorksOpen, setHowItWorksOpen] = useState(false);
  const [voiceAnswer, setVoiceAnswer] = useState<string | null>(null);
  const [highContrast, setHighContrast] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('gullypass_reduced_effects_v1') === '1';
    } catch {
      return false;
    }
  });
  const deepLinkedRef = useRef(false);

  useEffect(() => {
    document.documentElement.classList.toggle('reduced-effects', highContrast);
    try {
      window.localStorage.setItem('gullypass_reduced_effects_v1', highContrast ? '1' : '0');
    } catch {
      // Ignore storage errors
    }
  }, [highContrast]);

  useEffect(() => {
    if (!state || deepLinkedRef.current) return;
    const laneParam = new URLSearchParams(window.location.search).get('lane');
    if (laneParam) {
      const target = state.lanes.find((l) => l.id === laneParam);
      if (target) {
        deepLinkedRef.current = true;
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

  const completeSetup = (nextVehicle: VehicleType) => {
    setVehicleType(nextVehicle);
    setSetupDone(true);
    try {
      window.localStorage.setItem(SETUP_DONE_KEY, '1');
    } catch {
      // Ignore storage errors
    }
  };
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [recentSearches, setRecentSearches] = useState<string[]>(() => readRecentSearches());
  const [legalOnly, setLegalOnly] = useState(false);
  const [openOnly, setOpenOnly] = useState(false);
  const [freeOnly, setFreeOnly] = useState(false);
  const [showClosed, setShowClosed] = useState(false);
  const [sortBy, setSortBy] = useState<SortOption>('RECOMMENDED');
  const [mobileView, setMobileView] = useState<'LIST' | 'MAP'>('MAP');
  const [filterDrawerOpen, setFilterDrawerOpen] = useState(false);

  const [locationNotice, setLocationNotice] = useState<string | null>(null);
  const [nearestResult, setNearestResult] = useState<{
    lane: ComputedLane;
    distanceMeters: number;
    freeSpots: number;
  } | null>(null);
  const userLocation = useMemo<[number, number] | null>(
    () => (userCoords ? [userCoords.lat, userCoords.lng] : null),
    [userCoords]
  );

  const [selectedLaneId, setSelectedLaneId] = useState<string | null>(null);
  const [focusLaneId, setFocusLaneId] = useState<string | null>(null);
  const [autoFocusedCoords, setAutoFocusedCoords] = useState(false);

  // When GPS arrives (e.g. from the permission prompt), auto-sort & focus the nearest free legal lane
  useEffect(() => {
    if (!userCoords || !state || autoFocusedCoords) return;
    setAutoFocusedCoords(true);
    setSortBy('NEAREST');
    const nearest = findNearestFreeLane(state.lanes, vehicleType, userCoords.lat, userCoords.lng);
    if (nearest) {
      setSelectedLaneId(nearest.lane.id);
      setFocusLaneId(nearest.lane.id);
      setNearestResult(nearest);
      setLocationNotice(
        t('driver.nearestFoundNotice', {
          vehicle: vehicleType,
          lane: getLaneName(nearest.lane, locale),
          free: nearest.freeSpots,
          dist: formatDistance(nearest.distanceMeters),
        })
      );
    }
  }, [userCoords, state, autoFocusedCoords, vehicleType, locale, t]);
  const [detailLane, setDetailLane] = useState<ComputedLane | null>(null);
  const [reserveTarget, setReserveTarget] = useState<{
    lane: ComputedLane;
    vehicleType: VehicleType;
  } | null>(null);
  const [confirmCheckOutOpen, setConfirmCheckOutOpen] = useState(false);
  const [checkingInId, setCheckingInId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!compact) maybeAutoOpen('driver');
  }, [compact, maybeAutoOpen]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const originPoint = useMemo<[number, number]>(() => {
    if (userLocation) return userLocation;
    if (selectedArea !== 'ALL') return AREA_CENTERS[selectedArea].center;
    return AREA_CENTERS.Sitabuldi.center;
  }, [userLocation, selectedArea]);

  const recommended = useMemo(() => {
    if (!state) return null;
    const freeCandidates = state.lanes.filter((l) => l.feeType === 'free');
    return (
      recommendBestLane(freeCandidates, vehicleType, selectedArea, originPoint[0], originPoint[1]) ??
      recommendBestLane(state.lanes, vehicleType, selectedArea, originPoint[0], originPoint[1])
    );
  }, [state, vehicleType, selectedArea, originPoint]);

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

  const filteredLanes = useMemo(() => {
    if (!state) return [];
    const q = searchQuery.trim().toLowerCase();
    const list = state.lanes.filter((lane) => {
      if (selectedArea !== 'ALL' && lane.area !== selectedArea) return false;
      if (!showClosed && !lane.isLegalToday) return false;
      if (legalOnly && !lane.isLegalToday) return false;
      if (freeOnly && lane.feeType !== 'free') return false;
      const freeCount = vehicleType === '2W' ? lane.free2W : lane.free4W;
      if (openOnly && (!lane.isLegalToday || lane.status === 'RED' || freeCount <= 0)) return false;
      if (!q) return true;
      return (
        lane.name.toLowerCase().includes(q) ||
        lane.localName.toLowerCase().includes(q) ||
        lane.area.toLowerCase().includes(q) ||
        lane.landmark.toLowerCase().includes(q)
      );
    });

    return list.sort((a, b) => {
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
  }, [state, selectedArea, searchQuery, legalOnly, openOnly, freeOnly, showClosed, sortBy, vehicleType, laneDistances, originPoint, recommended]);

  const activeFilters = useMemo(() => {
    const chips: { id: string; label: string; onRemove: () => void }[] = [];
    if (selectedArea !== 'ALL') {
      chips.push({ id: 'area', label: `Area: ${selectedArea}`, onRemove: () => setSelectedArea('ALL') });
    }
    if (legalOnly) {
      chips.push({ id: 'legal', label: 'Legal Today', onRemove: () => setLegalOnly(false) });
    }
    if (openOnly) {
      chips.push({ id: 'open', label: 'Open Only', onRemove: () => setOpenOnly(false) });
    }
    if (freeOnly) {
      chips.push({ id: 'free', label: t('fee.freeOnly'), onRemove: () => setFreeOnly(false) });
    }
    if (showClosed) {
      chips.push({ id: 'closed', label: t('driver.showClosed'), onRemove: () => setShowClosed(false) });
    }
    if (searchQuery.trim()) {
      chips.push({
        id: 'search',
        label: `"${searchQuery.trim()}"`,
        onRemove: () => setSearchQuery(''),
      });
    }
    return chips;
  }, [selectedArea, legalOnly, openOnly, freeOnly, showClosed, searchQuery, t]);

  const resetFilters = () => {
    setSelectedArea('ALL');
    setSearchQuery('');
    setLegalOnly(false);
    setOpenOnly(false);
    setFreeOnly(false);
    setShowClosed(false);
    setSortBy('RECOMMENDED');
  };

  const handleFindNearest = async () => {
    setLocationNotice(null);
    setNearestResult(null);
    const coords = userCoords ?? (await requestLocation({ highAccuracy: true }));
    if (!coords) {
      return;
    }
    setSortBy('NEAREST');
    setSelectedArea('ALL');
    setOpenOnly(true);
    if (state) {
      const nearest = findNearestFreeLane(state.lanes, vehicleType, coords.lat, coords.lng);
      if (nearest) {
        setSelectedLaneId(nearest.lane.id);
        setFocusLaneId(nearest.lane.id);
        setNearestResult(nearest);
        setLocationNotice(
          t('driver.nearestFoundNotice', {
            vehicle: vehicleType,
            lane: getLaneName(nearest.lane, locale),
            free: nearest.freeSpots,
            dist: formatDistance(nearest.distanceMeters),
          })
        );
        return;
      }
      setLocationNotice(t('driver.noNearestFreeNotice', { vehicle: vehicleType }));
      return;
    }
    setLocationNotice(`Sorted by distance from your location (±${coords.accuracy}m GPS).`);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchQuery.trim()) {
      setRecentSearches((prev) => saveRecentSearch(searchQuery, prev));
    }
    setSearchFocused(false);
  };

  const handleSelectLane = (laneId: string, panToMap = false) => {
    setSelectedLaneId(laneId);
    if (panToMap) {
      setFocusLaneId(laneId);
      setMobileView('MAP');
    }
  };

  const handleMapCheckIn = async (lane: ComputedLane, vt: VehicleType) => {
    setCheckingInId(lane.id);
    await checkIn(lane.id, vt, `Driver (${vt})`);
    setCheckingInId(null);
  };

  const handleOpenReserve = (lane: ComputedLane, vt: VehicleType) => {
    setReserveTarget({ lane, vehicleType: vt });
  };

  if (!state) {
    return compact ? (
      <div className="py-8 text-center text-body-md text-[var(--pe-ink-muted)]">{t('common.loading')}</div>
    ) : (
      <DriverSkeleton />
    );
  }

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
  const tariffText = vehicleType === '2W' ? '₹10/hr' : '₹30/hr';
  const tariffShort = vehicleType === '2W' ? '₹10/h' : '₹30/h';

  const quickSuggestions = ['Sitabuldi', 'Dharampeth', 'Sadar', 'Variety Square', 'Zenda Chowk'];

  return (
    <div
      className={
        compact
          ? 'flex flex-col gap-3'
          : 'max-w-7xl mx-auto px-3 sm:px-6 py-4 sm:py-6 flex flex-col gap-5'
      }
    >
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

      {/* Mobile Ultra-Compact Live Status Strip (keeps Map & Best Match above the fold!) */}
      {!compact && (
        <div className="md:hidden flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full glass-card text-[12px] font-semibold text-[var(--pe-ink)] shrink-0">
            <span className="w-2 h-2 rounded-full bg-[#10b981]" aria-hidden="true" />
            <strong className="font-mono text-[#10b981] tabular-nums">{totalLegalFree}</strong>
            <span>{vehicleType} free</span>
          </span>
          <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full glass-card text-[12px] font-semibold text-[var(--pe-ink)] shrink-0">
            <ShieldCheck className="w-3.5 h-3.5 text-[#10b981]" aria-hidden="true" />
            <span>{t('nav.dayBadge', { parity: t(`parity.${state.effectiveParity}`) })}</span>
          </span>
          <span className="inline-flex items-center px-3 py-1.5 rounded-full glass-card font-mono text-[12px] font-semibold text-[var(--pe-ink)] shrink-0">
            {tariffShort}
          </span>
          <button
            type="button"
            onClick={handleFindNearest}
            disabled={locating}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#10b981] text-[#062118] text-[12px] font-bold shrink-0 disabled:opacity-60"
          >
            <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{locating ? t('driver.locating') : t('driver.nearest')}</span>
          </button>
          <button
            type="button"
            onClick={openPermissionsDrawer}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full glass-pill text-[12px] font-semibold text-[var(--pe-ink)] shrink-0"
          >
            <Settings2 className="w-3.5 h-3.5 text-[#10b981]" aria-hidden="true" />
            <span>{t('driver.permissions')}</span>
          </button>
          <button
            type="button"
            onClick={() => openTour('driver')}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full glass-pill text-[12px] font-semibold text-[var(--pe-ink)] shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#10b981]" aria-hidden="true" />
            <span>{t('common.guide')}</span>
          </button>
        </div>
      )}

      {/* First-load Language & Vehicle Picker */}
      {!compact && !setupDone && (
        <section
          aria-label={t('picker.chooseLang')}
          className="glass-strong rounded-[26px] p-5 sm:p-6 flex flex-col gap-4 border border-[#10b981]/30"
        >
          {pickerStep === 'LANG' ? (
            <>
              <h1 className="text-title-lg text-[var(--pe-ink)]">{t('picker.chooseLang')}</h1>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {LOCALE_OPTIONS.map((opt) => (
                  <button
                    key={opt.code}
                    type="button"
                    onClick={() => {
                      setLocale(opt.code);
                      setPickerStep('VEHICLE');
                    }}
                    className={`min-h-[56px] px-4 py-3 rounded-2xl text-base font-bold border transition-all ${
                      locale === opt.code
                        ? 'bg-[#10b981] border-[#10b981] text-[#062118]'
                        : 'glass-pill text-[var(--pe-ink)] hover:bg-[var(--pe-surface-subtle)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2">
                <h1 className="text-title-lg text-[var(--pe-ink)]">{t('picker.chooseVehicle')}</h1>
                <button
                  type="button"
                  onClick={() => setPickerStep('LANG')}
                  className="min-h-[44px] px-3 text-label-sm font-semibold text-[var(--pe-ink-muted)] underline"
                >
                  {t('common.back')}
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => completeSetup('2W')}
                  className="min-h-[56px] px-4 py-3 rounded-2xl glass-cta text-base font-bold flex items-center justify-center gap-2"
                >
                  <Bike className="w-5 h-5" aria-hidden="true" />
                  <span>{t('picker.twoWheeler')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => completeSetup('4W')}
                  className="min-h-[56px] px-4 py-3 rounded-2xl glass-pill text-base font-bold text-[var(--pe-ink)] hover:bg-[var(--pe-surface-subtle)] flex items-center justify-center gap-2"
                >
                  <Car className="w-5 h-5 text-[#10b981]" aria-hidden="true" />
                  <span>{t('picker.fourWheeler')}</span>
                </button>
              </div>
            </>
          )}
        </section>
      )}

      {/* One-Answer Hero Card */}
      {!compact && setupDone && (
        <>
        <VoiceAssistantBar
          lastSpokenAnswer={voiceAnswer}
          onApplySearch={({ area, vehicleType: nextVeh, freeOnly: nextFree, nearMe }) => {
            setSelectedArea(area);
            setVehicleType(nextVeh);
            setFreeOnly(nextFree);
            if (nearMe) void handleFindNearest();
            const freePool = state.lanes.filter((l) => l.feeType === 'free');
            const pool = nextFree ? freePool : state.lanes;
            const match =
              recommendBestLane(pool, nextVeh, area, originPoint[0], originPoint[1]) ??
              recommendBestLane(state.lanes, nextVeh, area, originPoint[0], originPoint[1]);
            if (match) {
              setSelectedLaneId(match.id);
              const spots = nextVeh === '2W' ? match.free2W : match.free4W;
              const rawDist = laneDistances.get(match.id);
              setVoiceAnswer(
                rawDist !== undefined
                  ? t('voice.answerSpoken', {
                      lane: getLaneName(match, locale),
                      dist: Math.round(rawDist),
                      spots,
                    })
                  : t('voice.answerSpokenNoDist', {
                      lane: getLaneName(match, locale),
                      spots,
                    })
              );
            }
          }}
        />
        <section
          aria-label={t('hero.parkHere')}
          className="glass-strong rounded-[26px] p-5 sm:p-6 flex flex-col gap-3.5 border border-[#10b981]/30"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-label-sm text-[var(--pe-ink-muted)]">
              <span className="font-semibold text-[var(--pe-ink)]">
                {LOCALE_OPTIONS.find((o) => o.code === locale)?.label} ·{' '}
                {vehicleType === '2W' ? t('picker.twoWheeler') : t('picker.fourWheeler')}
              </span>
              <button
                type="button"
                onClick={() => {
                  setPickerStep('LANG');
                  setSetupDone(false);
                }}
                className="min-h-[44px] px-2 text-label-sm font-semibold text-[#10b981] underline"
              >
                {t('picker.change')}
              </button>
            </div>
            {recommended && (
              <div className="flex flex-wrap items-center gap-1.5">
                <FeeBadge feeType={recommended.feeType} compact />
                {recommended.feeType === 'free' && (
                  <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                    {t('hero.freePreferred')}
                  </span>
                )}
              </div>
            )}
          </div>

          {recommended ? (
            <>
              <div>
                <p className="text-label-sm font-bold uppercase tracking-wide text-[#10b981]">
                  {t('hero.parkHere')}
                </p>
                <h1 className="font-headline text-2xl sm:text-3xl font-extrabold text-[var(--pe-ink)] mt-0.5 leading-tight">
                  {getLaneName(recommended, locale)}
                </h1>
                <p className="text-body-md text-[var(--pe-ink-muted)] mt-1.5">
                  {(() => {
                    const heroDist = laneDistances.get(recommended.id);
                    const spotsText = t('hero.aboutSpots', {
                      n: vehicleType === '2W' ? recommended.free2W : recommended.free4W,
                    });
                    const ageText = formatReportAge(recommended.minutesSinceUpdate, t);
                    return heroDist !== undefined
                      ? `${formatDistance(heroDist)} · ${spotsText} · ${ageText}`
                      : `${spotsText} · ${ageText}`;
                  })()}
                </p>
                <div className="mt-2">
                  <DataSourceBadge lane={recommended} />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <a
                  href={recommended.googleMapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 min-w-[200px] min-h-[48px] inline-flex items-center justify-center gap-2 px-5 py-3 glass-cta text-base font-bold"
                >
                  <Navigation className="w-5 h-5 shrink-0" aria-hidden="true" />
                  <span>{t('hero.navigateMaps')}</span>
                </a>
                <button
                  type="button"
                  onClick={() => {
                    setShowMore(true);
                    setMobileView('MAP');
                    window.setTimeout(() => {
                      document.getElementById('driver-map-section')?.scrollIntoView({ behavior: 'smooth' });
                    }, 80);
                  }}
                  className="min-h-[48px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-full glass-pill text-label-md font-semibold text-[var(--pe-ink)] hover:bg-[var(--pe-surface-subtle)]"
                >
                  <MapIcon className="w-4 h-4 text-[#10b981]" aria-hidden="true" />
                  <span>{t('hero.openMap')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowMore(true);
                    setMobileView('LIST');
                    window.setTimeout(() => {
                      document.getElementById('driver-lanes-section')?.scrollIntoView({ behavior: 'smooth' });
                    }, 80);
                  }}
                  className="min-h-[48px] px-3 py-2 text-label-md font-semibold text-[#10b981] underline"
                >
                  {t('hero.otherLanes')}
                </button>
              </div>
            </>
          ) : (
            <p className="text-body-md text-[var(--pe-ink-muted)]">{t('driver.noOpenLegal')}</p>
          )}

          <div className="pt-1 border-t border-[var(--pe-border)] flex flex-wrap items-center justify-between gap-2">
            <p className="text-label-sm text-[var(--pe-ink-muted)] w-full">
              <ShieldCheck className="w-3.5 h-3.5 text-[#10b981] inline mr-1.5" aria-hidden="true" />
              {state.effectiveParity === 'ODD' ? t('rule.oddToday') : t('rule.evenToday')}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowMore((v) => !v)}
                className="min-h-[44px] inline-flex items-center gap-1.5 text-label-md font-semibold text-[var(--pe-ink)] hover:text-[#10b981]"
              >
                <span>{showMore ? t('hero.less') : t('hero.more')}</span>
              </button>
              <button
                type="button"
                onClick={() => setHowItWorksOpen(true)}
                className="min-h-[44px] inline-flex items-center gap-1 text-label-sm font-semibold text-[#10b981] underline px-2"
              >
                {t('howItWorks.btn')}
              </button>
              <button
                type="button"
                aria-pressed={highContrast}
                onClick={() => setHighContrast((v) => !v)}
                className={`min-h-[44px] px-3 py-1.5 rounded-full text-label-sm font-semibold border ${
                  highContrast
                    ? 'bg-[var(--pe-cta-bg)] text-[var(--pe-cta-ink)] border-[var(--pe-cta-bg)]'
                    : 'glass-pill text-[var(--pe-ink)]'
                }`}
              >
                {t('driver.highContrast')}
              </button>
            </div>
            <button
              type="button"
              onClick={handleFindNearest}
              disabled={locating}
              className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full glass-pill text-label-sm font-semibold text-[var(--pe-ink)]"
            >
              <LocateFixed className="w-3.5 h-3.5 text-[#10b981]" aria-hidden="true" />
              <span>{locating ? t('driver.locating') : t('driver.nearest')}</span>
            </button>
          </div>
        </section>
        </>
      )}

      {/* Live Nagpur Bento Pulse Strip (Desktop & Tablet) */}
      {!compact && showMore && (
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
              title={t('nav.dayBadge', { parity: t(`parity.${state.effectiveParity}`) })}
              description={t('driver.tariffSub')}
              icon={<ShieldCheck className="w-4 h-4" aria-hidden="true" />}
              header={
                <div className="flex items-baseline gap-2">
                  <span className="font-mono text-2xl font-bold text-[var(--pe-ink)]">
                    {tariffShort}
                  </span>
                  <span className="text-label-sm text-[var(--pe-ink-muted)]">
                    {t('driver.rateLabel', { vehicle: vehicleType })}
                  </span>
                </div>
              }
            />
          </BentoGrid>
        </div>
      )}

      {/* Frosted Discovery Control Panel */}
      {!compact && (
        <section className="glass-card rounded-[24px] sm:rounded-[26px] p-3.5 sm:p-6 flex flex-col gap-3 sm:gap-4">
          <div className="hidden md:flex flex-wrap items-start justify-between gap-3">
            <div className="flex flex-col gap-1">
              <h1 className="text-headline-lg text-[var(--pe-ink)]">
                {t('driver.heroTitle')}
              </h1>
              <p className="text-body-md text-[var(--pe-ink-muted)]">
                {t('driver.spotsOpenSummary', { free: totalLegalFree, vehicle: vehicleType, lanes: openLaneCount })} ·{' '}
                <span className="font-mono font-semibold text-[var(--pe-ink)]">{tariffText}</span>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full glass-inset text-[var(--pe-ink)] text-label-sm font-semibold">
                <ShieldCheck className="w-4 h-4 text-[#10b981] shrink-0" aria-hidden="true" />
                <span>
                  {t('driver.legalBadge', { parity: state.effectiveParity })}
                  {state.parityOverride !== 'AUTO' ? ` (${t('driver.adminOverride')})` : ''}
                </span>
              </span>
              <button
                type="button"
                onClick={() => openTour('driver')}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full glass-pill text-label-sm font-semibold text-[var(--pe-ink)] hover:bg-[var(--pe-surface-subtle)] transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#10b981]" aria-hidden="true" />
                <span>{t('driver.quickTour')}</span>
              </button>
            </div>
          </div>

          <h1 className="sr-only md:hidden">Find legal parking in Nagpur</h1>

          {/* Search + Location + Vehicle Pill Toggle */}
          <div className="flex flex-col md:flex-row gap-2.5 items-stretch md:items-center">
            <form onSubmit={handleSearchSubmit} className="relative flex-1 min-w-0">
              <Search
                className="w-4 h-4 text-[var(--pe-ink-muted)] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchQuery}
                onFocus={() => setSearchFocused(true)}
                onBlur={() => window.setTimeout(() => setSearchFocused(false), 160)}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('driver.searchPlaceholder')}
                aria-label="Search parking by area, landmark, or lane name"
                className="w-full pl-11 pr-9 py-2.5 rounded-full glass-input text-body-md"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-full text-[var(--pe-ink-muted)] hover:text-[var(--pe-ink)] hover:bg-[var(--pe-surface-subtle)]"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              )}

              {searchFocused && (
                <div className="absolute left-0 right-0 top-[calc(100%+8px)] z-30 glass-strong rounded-2xl p-3 flex flex-col gap-2.5 animate-fade-up">
                  {recentSearches.length > 0 && (
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--pe-ink-muted)] px-2 pb-1">
                        {t('driver.recent')}
                      </p>
                      <div className="flex flex-wrap gap-1.5 px-1">
                        {recentSearches.map((item) => (
                          <button
                            key={item}
                            type="button"
                            onMouseDown={() => {
                              setSearchQuery(item);
                              setSearchFocused(false);
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1 rounded-full glass-inset text-label-sm text-[var(--pe-ink)] hover:bg-[var(--pe-surface-subtle)]"
                          >
                            <Clock className="w-3 h-3 text-[var(--pe-ink-muted)]" aria-hidden="true" />
                            <span>{item}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--pe-ink-muted)] px-2 pb-1">
                      {t('driver.popular')}
                    </p>
                    <div className="flex flex-wrap gap-1.5 px-1">
                      {quickSuggestions.map((term) => (
                        <button
                          key={term}
                          type="button"
                          onMouseDown={() => {
                            setSearchQuery(term);
                            setRecentSearches((prev) => saveRecentSearch(term, prev));
                            setSearchFocused(false);
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1 rounded-full glass-inset text-label-sm text-[var(--pe-ink)] hover:border-[#10b981]"
                        >
                          <MapPin className="w-3 h-3 text-[#10b981]" aria-hidden="true" />
                          <span>{term}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </form>

            <div className="flex items-center gap-2 md:contents">
              <button
                type="button"
                onClick={handleFindNearest}
                disabled={locating}
                aria-label={t('driver.findNearestFree')}
                className="hidden md:inline-flex items-center justify-center gap-1.5 min-h-[42px] px-3.5 rounded-full glass-pill text-label-sm font-semibold text-[var(--pe-ink)] hover:bg-[var(--pe-surface-subtle)] disabled:opacity-50 whitespace-nowrap transition-colors shrink-0"
              >
                <LocateFixed className="w-4 h-4 text-[#10b981] shrink-0" aria-hidden="true" />
                <span>{locating ? t('driver.locating') : t('driver.findNearest')}</span>
              </button>

              {locationPermission === 'granted' && (
                <button
                  type="button"
                  onClick={watchingLocation ? stopWatchingLocation : startWatchingLocation}
                  aria-pressed={watchingLocation}
                  title={watchingLocation ? 'Stop live GPS tracking' : 'Enable live GPS tracking'}
                  className={`hidden md:inline-flex items-center justify-center gap-1.5 min-h-[42px] px-3.5 rounded-full text-label-sm font-semibold border whitespace-nowrap transition-all shrink-0 ${watchingLocation
                    ? 'bg-[#10b981] border-[#10b981] text-[#062118]'
                    : 'glass-pill text-[var(--pe-ink)] hover:bg-[var(--pe-surface-subtle)]'
                    }`}
                >
                  <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{watchingLocation ? t('driver.liveGps') : t('driver.trackMe')}</span>
                </button>
              )}

              <button
                type="button"
                onClick={openPermissionsDrawer}
                aria-label="Manage device permissions"
                title="Manage Location, Camera, and Alert permissions"
                className="hidden md:inline-flex items-center justify-center w-[42px] h-[42px] rounded-full glass-pill text-[var(--pe-ink)] hover:bg-[var(--pe-surface-subtle)] transition-colors shrink-0"
              >
                <Settings2 className="w-4 h-4 text-[#10b981]" aria-hidden="true" />
              </button>

              <div
                className="inline-flex items-center p-1 rounded-full glass-inset flex-1 md:flex-initial shrink-0"
                role="group"
                aria-label="Vehicle type"
              >
                <button
                  type="button"
                  onClick={() => setVehicleType('2W')}
                  aria-pressed={vehicleType === '2W'}
                  className={`flex-1 md:flex-initial inline-flex items-center justify-center gap-1.5 min-h-[34px] px-3 sm:px-4 rounded-full text-label-sm sm:text-label-md whitespace-nowrap transition-all ${vehicleType === '2W'
                    ? 'bg-[var(--pe-cta-bg)] text-[var(--pe-cta-ink)] shadow-sm'
                    : 'text-[var(--pe-ink-muted)] hover:text-[var(--pe-ink)]'
                    }`}
                >
                  <Bike className="w-4 h-4" aria-hidden="true" />
                  <span>2W</span>
                  <span className="hidden sm:inline">· ₹10/h</span>
                </button>
                <button
                  type="button"
                  onClick={() => setVehicleType('4W')}
                  aria-pressed={vehicleType === '4W'}
                  className={`flex-1 md:flex-initial inline-flex items-center justify-center gap-1.5 min-h-[34px] px-3 sm:px-4 rounded-full text-label-sm sm:text-label-md whitespace-nowrap transition-all ${vehicleType === '4W'
                    ? 'bg-[var(--pe-cta-bg)] text-[var(--pe-cta-ink)] shadow-sm'
                    : 'text-[var(--pe-ink-muted)] hover:text-[var(--pe-ink)]'
                    }`}
                >
                  <Car className="w-4 h-4" aria-hidden="true" />
                  <span>4W</span>
                  <span className="hidden sm:inline">· ₹30/h</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => setFilterDrawerOpen(true)}
                className="md:hidden inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 rounded-full glass-pill text-label-sm font-semibold text-[var(--pe-ink)] shrink-0"
              >
                <SlidersHorizontal className="w-4 h-4 text-[#10b981]" aria-hidden="true" />
                <span>{t('driver.filter')}</span>
                {activeFilters.length > 0 && (
                  <span className="min-w-[18px] h-[18px] rounded-full bg-[#10b981] text-[#062118] text-[10px] font-bold flex items-center justify-center px-1 tabular-nums">
                    {activeFilters.length}
                  </span>
                )}
              </button>
            </div>

            {/* Dedicated Mobile Primary CTA: Find Nearest Free Lane */}
            <button
              type="button"
              onClick={handleFindNearest}
              disabled={locating}
              className="md:hidden w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-4 rounded-2xl glass-cta text-label-md font-bold disabled:opacity-60 active:scale-[0.99] transition-transform"
            >
              <LocateFixed className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{locating ? t('driver.locating') : t('driver.findNearestFree')}</span>
            </button>
          </div>

          {(locationNotice || locationError) && (
            <div className="flex flex-col gap-2 text-[12px] px-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p
                  className={`flex items-center gap-1.5 ${locationError && !userCoords ? 'text-[var(--pe-err-ink)]' : 'text-[#10b981]'
                    }`}
                >
                  <LocateFixed className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{locationNotice ?? locationError}</span>
                </p>
                <div className="flex items-center gap-2">
                  {locationError && !userCoords && (
                    <button
                      type="button"
                      onClick={handleFindNearest}
                      className="font-semibold underline text-[var(--pe-ink)]"
                    >
                      Try again
                    </button>
                  )}
                  {locationPermission === 'denied' && (
                    <button
                      type="button"
                      onClick={openPermissionsDrawer}
                      className="font-semibold underline text-[var(--pe-ink)]"
                    >
                      Fix permission
                    </button>
                  )}
                </div>
              </div>
              {nearestResult && (
                <div className="grid grid-cols-2 gap-2 pt-0.5">
                  {nearestResult.lane.feeType !== 'free' ? (
                    <button
                      type="button"
                      onClick={() => handleOpenReserve(nearestResult.lane, vehicleType)}
                      className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 text-label-sm glass-cta"
                    >
                      <CalendarPlus className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>{t('driver.reserveSlot')} · {tariffShort}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleMapCheckIn(nearestResult.lane, vehicleType)}
                      className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 text-label-sm glass-cta"
                    >
                      <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>{t('driver.parkedHere')}</span>
                    </button>
                  )}
                  <a
                    href={nearestResult.lane.googleMapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 rounded-full glass-pill text-label-sm font-semibold text-[var(--pe-ink)] hover:bg-[var(--pe-surface-subtle)]"
                  >
                    <ExternalLink className="w-4 h-4 text-[#10b981] shrink-0" aria-hidden="true" />
                    <span>{t('driver.openInMaps')}</span>
                  </a>
                </div>
              )}
              {locationError && !userCoords && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[var(--pe-ink-muted)] text-[11px]">Quick hub:</span>
                  {(['Sitabuldi', 'Dharampeth', 'Sadar'] as const).map((area) => (
                    <button
                      key={area}
                      type="button"
                      onClick={() => {
                        setSelectedArea(area);
                        setLocationNotice(`Showing nearest legal ${vehicleType} lanes around ${area}.`);
                        if (state) {
                          const c = AREA_CENTERS[area].center;
                          const best = recommendBestLane(state.lanes, vehicleType, area, c[0], c[1]);
                          if (best) {
                            setSelectedLaneId(best.id);
                            setFocusLaneId(best.id);
                          }
                        }
                      }}
                      className="px-2.5 py-1 rounded-full glass-pill text-[11px] font-semibold text-[var(--pe-ink)] hover:bg-[var(--pe-surface-subtle)]"
                    >
                      {area}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Filters Row (Desktop inline; mobile uses clean bottom Filter Drawer) */}
          <div className="hidden md:flex flex-wrap items-center justify-between gap-2.5 pt-3 border-t border-[var(--pe-border)]">
            <div className="flex flex-wrap items-center gap-2">
              <div
                className="flex flex-wrap items-center p-1 rounded-full glass-inset"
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
                      className={`px-3 py-1 rounded-full text-label-sm font-semibold whitespace-nowrap transition-all ${active
                        ? 'bg-[var(--pe-cta-bg)] text-[var(--pe-cta-ink)] shadow-xs'
                        : 'text-[var(--pe-ink-muted)] hover:text-[var(--pe-ink)]'
                        }`}
                    >
                      {area === 'ALL' ? t('driver.allAreas') : getAreaLabel(area, locale)}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  aria-pressed={legalOnly}
                  onClick={() => setLegalOnly((v) => !v)}
                  className={`px-3.5 py-1.5 rounded-full text-label-sm font-semibold border transition-all ${legalOnly
                    ? 'bg-[#10b981] border-[#10b981] text-[#062118]'
                    : 'glass-pill text-[var(--pe-ink)] hover:bg-[var(--pe-surface-subtle)]'
                    }`}
                >
                  {t('driver.legalToday')}
                </button>
                <button
                  type="button"
                  aria-pressed={openOnly}
                  onClick={() => setOpenOnly((v) => !v)}
                  className={`min-h-[44px] px-3.5 py-1.5 rounded-full text-label-sm font-semibold border transition-all ${openOnly
                    ? 'bg-[#10b981] border-[#10b981] text-[#062118]'
                    : 'glass-pill text-[var(--pe-ink)] hover:bg-[var(--pe-surface-subtle)]'
                    }`}
                >
                  {t('driver.openOnly')}
                </button>
                <button
                  type="button"
                  aria-pressed={freeOnly}
                  onClick={() => setFreeOnly((v) => !v)}
                  className={`min-h-[44px] px-3.5 py-1.5 rounded-full text-label-sm font-semibold border transition-all ${freeOnly
                    ? 'bg-[#10b981] border-[#10b981] text-[#062118]'
                    : 'glass-pill text-[var(--pe-ink)] hover:bg-[var(--pe-surface-subtle)]'
                    }`}
                >
                  {t('fee.freeOnly')}
                </button>
                <button
                  type="button"
                  aria-pressed={showClosed}
                  onClick={() => setShowClosed((v) => !v)}
                  className={`min-h-[44px] px-3.5 py-1.5 rounded-full text-label-sm font-semibold border transition-all ${showClosed
                    ? 'bg-[#10b981] border-[#10b981] text-[#062118]'
                    : 'glass-pill text-[var(--pe-ink)] hover:bg-[var(--pe-surface-subtle)]'
                    }`}
                >
                  {t('driver.showClosed')}
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <label htmlFor="driver-sort-select" className="text-label-sm text-[var(--pe-ink-muted)] hidden sm:inline">
                {t('driver.sort')}
              </label>
              <select
                id="driver-sort-select"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOption)}
                className="glass-input rounded-full px-3.5 py-1.5 text-label-sm font-semibold cursor-pointer"
              >
                <option value="RECOMMENDED">{t('driver.sortRecommended')}</option>
                <option value="NEAREST">{t('driver.sortNearest')}</option>
                <option value="MOST_FREE">{t('driver.sortMostFree')}</option>
                <option value="CONFIDENCE">{t('driver.sortConfidence')}</option>
              </select>
            </div>
          </div>

          {activeFilters.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              {activeFilters.map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={chip.onRemove}
                  className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[var(--pe-free-bg)] border border-[var(--pe-free-border)] text-[var(--pe-free-ink)] text-[12px] font-semibold"
                >
                  <span>{chip.label}</span>
                  <X className="w-3 h-3" aria-hidden="true" />
                </button>
              ))}
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[12px] font-semibold text-[var(--pe-ink-muted)] hover:text-[var(--pe-ink)]"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                <span>{t('driver.resetFilters')}</span>
              </button>
            </div>
          )}
        </section>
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
                    onClick={() => {
                      handleSelectLane(myCheckIn.laneId, true);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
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

      {/* Mobile 1-Tap Best Match Quick Card (zero-scroll booking on phones!) */}
      {!compact && recommended && (
        <section
          aria-label="Best nearby parking"
          className="lg:hidden glass-card rounded-[22px] p-3.5 flex flex-col gap-2.5 !border-[#10b981]/40"
        >
          <div className="flex items-start justify-between gap-2.5">
            <button
              type="button"
              onClick={() => setDetailLane(recommended)}
              className="min-w-0 flex-1 text-left"
            >
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#10b981]">
                <Sparkles className="w-3 h-3" aria-hidden="true" />
                {t('driver.bestMatchTap', { vehicle: vehicleType })}
              </span>
              <h2 className="text-title-md text-[var(--pe-ink)] truncate mt-0.5">
                {getLaneName(recommended, locale)}
              </h2>
              <p className="text-[12px] text-[var(--pe-ink-muted)] truncate tabular-nums">
                {getAreaLabel(recommended.area, locale)} · {recommended.walkMinutes} min
                {recommended.minutesSinceUpdate <= 60 ? ` · ${recommended.confidence}%` : ''}
              </p>
            </button>
            <div className="text-right shrink-0">
              <p className="font-mono text-2xl font-bold text-[#10b981] tabular-nums leading-none">
                {vehicleType === '2W' ? recommended.free2W : recommended.free4W}
              </p>
              <p className="text-[10px] text-[var(--pe-ink-muted)] mt-0.5">free</p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => handleOpenReserve(recommended, vehicleType)}
              className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 text-label-sm glass-cta"
            >
              <CalendarPlus className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Reserve · {tariffShort}</span>
            </button>
            <a
              href={recommended.googleMapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 rounded-full glass-pill text-label-sm font-semibold text-[var(--pe-ink)]"
            >
              <ExternalLink className="w-4 h-4 text-[#10b981] shrink-0" aria-hidden="true" />
              <span>{t('common.directions')}</span>
            </a>
          </div>
        </section>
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
                title={t('driver.noMatchTitle')}
                description={t('driver.noMatchDesc')}
                action={
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="px-5 py-2.5 text-label-md glass-cta"
                  >
                    {t('driver.resetFilters')}
                  </button>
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
              const ruleTag =
                lane.rule === 'all_days'
                  ? t('driver.ruleAllDays')
                  : lane.rule === 'even_only'
                    ? t('driver.ruleEvenOnly')
                    : t('driver.ruleOddOnly');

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
                      </div>
                      <h2 className="text-title-lg text-[var(--pe-ink)] leading-snug">
                        {getLaneName(lane, locale)}
                      </h2>
                      <p className="text-label-sm text-[var(--pe-ink-muted)] mt-0.5 truncate">
                        {getAreaLabel(lane.area, locale)} · {getLaneLandmark(lane, locale)}
                      </p>
                      {!lane.feeVerified && (
                        <p className="text-[11px] text-amber-700 dark:text-amber-300 mt-1">
                          {t('fee.notVerified')}
                        </p>
                      )}
                    </div>

                    <span className="px-2.5 py-1 rounded-full glass-inset font-mono text-[10px] font-bold tracking-wide text-[var(--pe-ink-soft)] shrink-0">
                      {ruleTag}
                    </span>
                  </div>

                  {/* Signature 4-Column Frosted Metric Strip */}
                  <div className="grid grid-cols-4 gap-1.5 p-2.5 rounded-2xl glass-inset text-center">
                    <div className="flex flex-col items-center gap-0.5">
                      <ParkingSquare className="w-4 h-4 text-[#10b981]" aria-hidden="true" />
                      <span className="font-mono text-label-md font-bold text-[var(--pe-ink)] tabular-nums">
                        {lane.status === 'DISABLED' ? '—' : `${freeCount}/${capCount}`}
                      </span>
                      <span className="text-[10px] text-[var(--pe-ink-muted)]">{t('driver.metricOpen')}</span>
                    </div>
                    <div className="flex flex-col items-center gap-0.5">
                      <Footprints className="w-4 h-4 text-[var(--pe-ink-muted)]" aria-hidden="true" />
                      <span className="font-mono text-label-md font-bold text-[var(--pe-ink)] tabular-nums">
                        {walkMin} min
                      </span>
                      <span className="text-[10px] text-[var(--pe-ink-muted)]">{t('driver.metricWalk')}</span>
                    </div>
                    <div className="flex flex-col items-center gap-0.5">
                      <IndianRupee className="w-4 h-4 text-[var(--pe-ink-muted)]" aria-hidden="true" />
                      <span className="font-mono text-label-md font-bold text-[var(--pe-ink)] tabular-nums">
                        {lane.feeType === 'free' ? t('fee.free') : tariffShort}
                      </span>
                      <span className="text-[10px] text-[var(--pe-ink-muted)]">{vehicleType}</span>
                    </div>
                    <div className="flex flex-col items-center gap-0.5">
                      <ShieldCheck className="w-4 h-4 text-[var(--pe-ink-muted)]" aria-hidden="true" />
                      {lane.minutesSinceUpdate <= 60 ? (
                        <>
                          <span className="font-mono text-label-md font-bold text-[var(--pe-ink)] tabular-nums">
                            {lane.confidence}%
                          </span>
                          <span className="text-[10px] text-[var(--pe-ink-muted)]">
                            {formatReportAge(lane.minutesSinceUpdate, t)}
                          </span>
                        </>
                      ) : (
                        <span className="text-[10px] font-medium text-[var(--pe-ink-muted)] leading-tight">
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

                    <button
                      type="button"
                      disabled={!canCheckIn || checkingInId === lane.id}
                      onClick={() => handleMapCheckIn(lane, vehicleType)}
                      className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-full glass-pill text-label-sm font-semibold text-[var(--pe-ink)] hover:bg-[var(--pe-surface-subtle)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#10b981] shrink-0" aria-hidden="true" />
                      <span>{checkingInId === lane.id ? '...' : t('driver.parkedHere')}</span>
                    </button>

                    {myCheckIn && myCheckIn.laneId === lane.id && (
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
            lanes={state.lanes}
            vehicleType={vehicleType}
            focusArea={selectedArea === 'ALL' ? null : selectedArea}
            focusLaneId={focusLaneId}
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
          {!compact && (
            <p className="mt-2.5 text-[12px] text-[var(--pe-ink-muted)] flex items-center gap-1.5 px-1">
              <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{t('driver.mapHint')}</span>
            </p>
          )}
        </div>
      </div>

      {/* Reservations & QR Passes */}
      {!compact && showMore && (
        <>
          <ImpactPanel state={state} />
          <DriverBookingsSection
          nowMs={nowMs}
          onShowOnMap={(laneId) => {
            handleSelectLane(laneId, true);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        />
        </>
      )}

      <ReserveSlotModal
        lane={reserveTarget?.lane ?? null}
        initialVehicleType={reserveTarget?.vehicleType ?? vehicleType}
        onClose={() => setReserveTarget(null)}
      />

      <HowItWorksModal open={howItWorksOpen} onClose={() => setHowItWorksOpen(false)} />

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
                  <span>Reserve · {tariffShort}</span>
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

              {/* Odd / Even Rules */}
              <div className="glass-inset rounded-2xl p-4 flex flex-col gap-2 text-label-sm">
                <h3 className="text-label-md font-semibold text-[var(--pe-ink)]">
                  {t('driver.altDayRules')}
                </h3>
                <p className="text-[var(--pe-ink-muted)]">
                  <strong className="text-[var(--pe-ink)]">{t('driver.evenDates')}:</strong>{' '}
                  {locale === 'en' ? detailLane.evenRuleText : detailLane.evenRuleMr}
                </p>
                <p className="text-[var(--pe-ink-muted)]">
                  <strong className="text-[var(--pe-ink)]">{t('driver.oddDates')}:</strong>{' '}
                  {locale === 'en' ? detailLane.oddRuleText : detailLane.oddRuleMr}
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
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                aria-pressed={legalOnly}
                onClick={() => setLegalOnly((v) => !v)}
                className={`min-h-[44px] rounded-2xl text-label-md font-semibold border transition-all ${legalOnly
                  ? 'bg-[#10b981] border-[#10b981] text-[#062118]'
                  : 'glass-inset text-[var(--pe-ink)]'
                  }`}
              >
                Legal Today
              </button>
              <button
                type="button"
                aria-pressed={openOnly}
                onClick={() => setOpenOnly((v) => !v)}
                className={`min-h-[44px] rounded-2xl text-label-md font-semibold border transition-all ${openOnly
                  ? 'bg-[#10b981] border-[#10b981] text-[#062118]'
                  : 'glass-inset text-[var(--pe-ink)]'
                  }`}
              >
                Open Only
              </button>
              <button
                type="button"
                aria-pressed={freeOnly}
                onClick={() => setFreeOnly((v) => !v)}
                className={`min-h-[44px] rounded-2xl text-label-md font-semibold border transition-all ${freeOnly
                  ? 'bg-[#10b981] border-[#10b981] text-[#062118]'
                  : 'glass-inset text-[var(--pe-ink)]'
                  }`}
              >
                {t('fee.freeOnly')}
              </button>
              <button
                type="button"
                aria-pressed={showClosed}
                onClick={() => setShowClosed((v) => !v)}
                className={`min-h-[44px] rounded-2xl text-label-md font-semibold border transition-all ${showClosed
                  ? 'bg-[#10b981] border-[#10b981] text-[#062118]'
                  : 'glass-inset text-[var(--pe-ink)]'
                  }`}
              >
                {t('driver.showClosed')}
              </button>
            </div>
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
