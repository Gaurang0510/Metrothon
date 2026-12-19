import { useEffect, useMemo, useState } from 'react';
import {
  Bike,
  CalendarPlus,
  Car,
  CheckCircle2,
  Clock,
  ExternalLink,
  Footprints,
  List,
  LocateFixed,
  LogOut,
  Map as MapIcon,
  MapPin,
  RotateCcw,
  Search,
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
import { useI18n } from '../i18n';
import { NagpurMap } from '../components/NagpurMap';
import { ReserveSlotModal } from '../components/ReserveSlotModal';
import { DriverBookingsSection } from '../components/DriverBookingsSection';
import { LaneStatusPill, OccupancyBar } from '../components/ui/StatusPill';
import { DriverSkeleton } from '../components/ui/Skeleton';
import { EmptyState } from '../components/ui/EmptyState';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';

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

export function DriverPage({ compact = false }: { compact?: boolean }) {
  const { state, myCheckIn, checkIn, checkOut } = useGullyPass();
  const { maybeAutoOpen, openTour } = useOnboarding();
  const { t } = useI18n();

  const [selectedArea, setSelectedArea] = useState<'ALL' | AreaId>('ALL');
  const [vehicleType, setVehicleType] = useState<VehicleType>('2W');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [recentSearches, setRecentSearches] = useState<string[]>(() => readRecentSearches());
  const [legalOnly, setLegalOnly] = useState(false);
  const [openOnly, setOpenOnly] = useState(false);
  const [sortBy, setSortBy] = useState<SortOption>('RECOMMENDED');
  const [mobileView, setMobileView] = useState<'LIST' | 'MAP'>('MAP');
  const [filtersExpanded, setFiltersExpanded] = useState(false);

  const [userLocation, setUserLocation] = useState<[number, number] | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationNotice, setLocationNotice] = useState<string | null>(null);

  const [selectedLaneId, setSelectedLaneId] = useState<string | null>(null);
  const [focusLaneId, setFocusLaneId] = useState<string | null>(null);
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
    return recommendBestLane(state.lanes, vehicleType, selectedArea, originPoint[0], originPoint[1]);
  }, [state, vehicleType, selectedArea, originPoint]);

  const laneDistances = useMemo(() => {
    const map = new Map<string, number>();
    if (!state) return map;
    for (const lane of state.lanes) {
      map.set(
        lane.id,
        haversineDistanceMeters(originPoint[0], originPoint[1], lane.center[0], lane.center[1])
      );
    }
    return map;
  }, [state, originPoint]);

  const filteredLanes = useMemo(() => {
    if (!state) return [];
    const q = searchQuery.trim().toLowerCase();
    const list = state.lanes.filter((lane) => {
      if (selectedArea !== 'ALL' && lane.area !== selectedArea) return false;
      if (legalOnly && !lane.isLegalToday) return false;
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
      if (sortBy === 'NEAREST') {
        return (laneDistances.get(a.id) ?? 0) - (laneDistances.get(b.id) ?? 0);
      }
      if (sortBy === 'MOST_FREE') {
        return Number(b.isLegalToday) - Number(a.isLegalToday) || bFree - aFree;
      }
      if (sortBy === 'CONFIDENCE') {
        return Number(b.isLegalToday) - Number(a.isLegalToday) || b.confidence - a.confidence;
      }
      // RECOMMENDED: put recommended lane first, then legal & open spots
      if (recommended) {
        if (a.id === recommended.id) return -1;
        if (b.id === recommended.id) return 1;
      }
      return Number(b.isLegalToday) - Number(a.isLegalToday) || bFree - aFree;
    });
  }, [state, selectedArea, searchQuery, legalOnly, openOnly, sortBy, vehicleType, laneDistances, recommended]);

  const activeFilters = useMemo(() => {
    const chips: { id: string; label: string; onRemove: () => void }[] = [];
    if (selectedArea !== 'ALL') {
      chips.push({ id: 'area', label: `Area: ${selectedArea}`, onRemove: () => setSelectedArea('ALL') });
    }
    if (legalOnly) {
      chips.push({ id: 'legal', label: 'Legal Today', onRemove: () => setLegalOnly(false) });
    }
    if (openOnly) {
      chips.push({ id: 'open', label: 'Open Spots Only', onRemove: () => setOpenOnly(false) });
    }
    if (searchQuery.trim()) {
      chips.push({
        id: 'search',
        label: `"${searchQuery.trim()}"`,
        onRemove: () => setSearchQuery(''),
      });
    }
    return chips;
  }, [selectedArea, legalOnly, openOnly, searchQuery]);

  const resetFilters = () => {
    setSelectedArea('ALL');
    setSearchQuery('');
    setLegalOnly(false);
    setOpenOnly(false);
    setSortBy('RECOMMENDED');
  };

  const handleRequestLocation = () => {
    if (!navigator.geolocation) {
      setLocationNotice('Location is unavailable in this browser. Search manually instead.');
      return;
    }
    setLocating(true);
    setLocationNotice(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserLocation([pos.coords.latitude, pos.coords.longitude]);
        setSortBy('NEAREST');
        setLocating(false);
        setLocationNotice('Sorted by distance from your current location.');
      },
      () => {
        setLocating(false);
        setLocationNotice('Location permission skipped. You can search any Nagpur area manually.');
      },
      { enableHighAccuracy: false, timeout: 7000 }
    );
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
      <div className="py-8 text-center text-body-md text-[#64748b]">{t('common.loading')}</div>
    ) : (
      <DriverSkeleton />
    );
  }

  const remainingMs = myCheckIn ? Math.max(0, myCheckIn.expiresAt - nowMs) : 0;
  const openLaneCount = state.lanes.filter(
    (l) => l.isLegalToday && (vehicleType === '2W' ? l.free2W : l.free4W) > 0
  ).length;
  const totalLegalFree = state.lanes
    .filter((l) => l.isLegalToday)
    .reduce((sum, l) => sum + (vehicleType === '2W' ? l.free2W : l.free4W), 0);
  const tariffText = vehicleType === '2W' ? '₹10/hr' : '₹30/hr';

  const quickSuggestions = ['Sitabuldi', 'Dharampeth', 'Sadar', 'Variety Square', 'Zenda Chowk'];

  return (
    <div
      className={
        compact
          ? 'flex flex-col gap-3'
          : 'max-w-7xl mx-auto px-3 sm:px-6 py-4 sm:py-6 flex flex-col gap-5'
      }
    >
      {/* Compact Hero / Discovery Header (full view) */}
      {!compact && (
        <section className="card-surface rounded-2xl p-4 sm:p-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex flex-col gap-0.5">
              <h1 className="text-headline-lg text-[#102a2a]">
                Find legal parking in Nagpur
              </h1>
              <p className="text-body-md text-[#64748b]">
                <strong className="text-[#087f5b] tabular-nums">{totalLegalFree}</strong>{' '}
                {vehicleType} spots open across{' '}
                <strong className="text-[#172b2a] tabular-nums">{openLaneCount}</strong> legal lanes ·{' '}
                <span className="font-mono font-semibold text-[#172b2a]">{tariffText}</span>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#e8f3ef] border border-[#cde3dc] text-[#0f3f32] text-label-sm font-semibold">
                <ShieldCheck className="w-4 h-4 text-[#087f5b] shrink-0" aria-hidden="true" />
                <span>
                  {t('driver.legalBadge', { parity: state.effectiveParity })}
                  {state.parityOverride !== 'AUTO' ? ` (${t('driver.adminOverride')})` : ''}
                </span>
              </span>
              <button
                type="button"
                onClick={() => openTour('driver')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-[#e5eae7] text-label-sm font-semibold text-[#172b2a] hover:bg-[#f2f6f3] transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#087f5b]" aria-hidden="true" />
                <span>Quick Tour</span>
              </button>
            </div>
          </div>

          {/* Search + Location + Vehicle Switcher */}
          <div className="flex flex-col md:flex-row gap-2.5 items-stretch md:items-center">
            <form onSubmit={handleSearchSubmit} className="relative flex-1 min-w-0">
              <Search
                className="w-4 h-4 text-[#64748b] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchQuery}
                onFocus={() => setSearchFocused(true)}
                onBlur={() => window.setTimeout(() => setSearchFocused(false), 160)}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search area, landmark, or lane (e.g. Variety Square, Sadar)..."
                aria-label="Search parking by area, landmark, or lane name"
                className="w-full pl-10 pr-9 py-2.5 rounded-xl bg-[#f7f9f7] border border-[#e5eae7] text-body-md text-[#172b2a] placeholder:text-[#94a3b8] focus:bg-white focus:border-[#087f5b] transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-[#64748b] hover:text-[#172b2a] hover:bg-[#e9efeb]"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              )}

              {/* Suggestions & Recent Searches Dropdown */}
              {searchFocused && (
                <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-30 bg-white border border-[#e5eae7] rounded-xl shadow-[var(--shadow-elevated)] p-2.5 flex flex-col gap-2">
                  {recentSearches.length > 0 && (
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-[#64748b] px-2 pb-1">
                        Recent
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
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#f2f6f3] text-label-sm text-[#172b2a] hover:bg-[#e8f3ef]"
                          >
                            <Clock className="w-3 h-3 text-[#64748b]" aria-hidden="true" />
                            <span>{item}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-[#64748b] px-2 pb-1">
                      Popular in Nagpur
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
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#f7f9f7] border border-[#e5eae7] text-label-sm text-[#172b2a] hover:border-[#087f5b] hover:bg-[#ecfdf5]"
                        >
                          <MapPin className="w-3 h-3 text-[#087f5b]" aria-hidden="true" />
                          <span>{term}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </form>

            <button
              type="button"
              onClick={handleRequestLocation}
              disabled={locating}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white border border-[#e5eae7] text-label-md text-[#172b2a] hover:bg-[#f2f6f3] disabled:opacity-50 whitespace-nowrap transition-colors"
            >
              <LocateFixed className="w-4 h-4 text-[#087f5b] shrink-0" aria-hidden="true" />
              <span>{locating ? 'Locating...' : 'Use My Location'}</span>
            </button>

            <div
              className="inline-flex items-center p-1 rounded-xl bg-[#f2f6f3] border border-[#e5eae7] shrink-0"
              role="group"
              aria-label="Vehicle type"
            >
              <button
                type="button"
                onClick={() => setVehicleType('2W')}
                aria-pressed={vehicleType === '2W'}
                className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-lg text-label-md whitespace-nowrap transition-all ${
                  vehicleType === '2W'
                    ? 'bg-[#087f5b] text-white shadow-xs'
                    : 'text-[#64748b] hover:text-[#172b2a]'
                }`}
              >
                <Bike className="w-4 h-4" aria-hidden="true" />
                <span>2W · ₹10/h</span>
              </button>
              <button
                type="button"
                onClick={() => setVehicleType('4W')}
                aria-pressed={vehicleType === '4W'}
                className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-lg text-label-md whitespace-nowrap transition-all ${
                  vehicleType === '4W'
                    ? 'bg-[#087f5b] text-white shadow-xs'
                    : 'text-[#64748b] hover:text-[#172b2a]'
                }`}
              >
                <Car className="w-4 h-4" aria-hidden="true" />
                <span>4W · ₹30/h</span>
              </button>
            </div>
          </div>

          {locationNotice && (
            <p className="text-[12px] text-[#0f766e] flex items-center gap-1.5">
              <LocateFixed className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{locationNotice}</span>
            </p>
          )}

          {/* Filters Row */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-[#e5eae7]">
            <div className="flex flex-wrap items-center gap-2">
              <div
                className="flex flex-wrap items-center p-0.5 rounded-xl bg-[#f2f6f3] border border-[#e5eae7]"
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
                      className={`px-2.5 py-1 rounded-lg text-label-sm font-semibold whitespace-nowrap transition-colors ${
                        active
                          ? 'bg-white text-[#102a2a] shadow-xs'
                          : 'text-[#64748b] hover:text-[#172b2a]'
                      }`}
                    >
                      {area === 'ALL' ? 'All Areas' : area}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => setFiltersExpanded((f) => !f)}
                className="sm:hidden inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#e5eae7] text-label-sm font-semibold text-[#172b2a] bg-white"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-[#087f5b]" aria-hidden="true" />
                <span>Filters</span>
              </button>

              <div
                className={`${
                  filtersExpanded ? 'flex' : 'hidden sm:flex'
                } flex-wrap items-center gap-2`}
              >
                <button
                  type="button"
                  aria-pressed={legalOnly}
                  onClick={() => setLegalOnly((v) => !v)}
                  className={`px-3 py-1.5 rounded-full text-label-sm font-semibold border transition-colors ${
                    legalOnly
                      ? 'bg-[#087f5b] border-[#087f5b] text-white'
                      : 'bg-white border-[#e5eae7] text-[#172b2a] hover:bg-[#f2f6f3]'
                  }`}
                >
                  Legal Today
                </button>
                <button
                  type="button"
                  aria-pressed={openOnly}
                  onClick={() => setOpenOnly((v) => !v)}
                  className={`px-3 py-1.5 rounded-full text-label-sm font-semibold border transition-colors ${
                    openOnly
                      ? 'bg-[#087f5b] border-[#087f5b] text-white'
                      : 'bg-white border-[#e5eae7] text-[#172b2a] hover:bg-[#f2f6f3]'
                  }`}
                >
                  Open Only
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <label htmlFor="driver-sort-select" className="text-label-sm text-[#64748b] hidden sm:inline">
                Sort
              </label>
              <select
                id="driver-sort-select"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOption)}
                className="bg-[#f7f9f7] border border-[#e5eae7] rounded-lg px-2.5 py-1.5 text-label-sm font-semibold text-[#172b2a]"
              >
                <option value="RECOMMENDED">Recommended</option>
                <option value="NEAREST">Nearest</option>
                <option value="MOST_FREE">Most Available</option>
                <option value="CONFIDENCE">Highest Confidence</option>
              </select>
            </div>
          </div>

          {/* Active Filter Chips + Reset */}
          {activeFilters.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              {activeFilters.map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={chip.onRemove}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#ecfdf5] border border-[#a7f3d0] text-[#065f46] text-[12px] font-semibold hover:bg-[#d1fae5]"
                >
                  <span>{chip.label}</span>
                  <X className="w-3 h-3" aria-hidden="true" />
                </button>
              ))}
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1 px-2 py-1 text-[12px] font-semibold text-[#64748b] hover:text-[#172b2a]"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                <span>Reset Filters</span>
              </button>
            </div>
          )}
        </section>
      )}

      {/* Compact mode quick controls (for /demo split view) */}
      {compact && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center p-0.5 rounded-lg bg-[#f2f6f3] border border-[#e5eae7]">
            {(['ALL', 'Sitabuldi', 'Dharampeth', 'Sadar'] as const).map((area) => (
              <button
                key={area}
                type="button"
                onClick={() => setSelectedArea(area)}
                className={`px-2 py-1 rounded-md text-[11px] font-semibold ${
                  selectedArea === area ? 'bg-white text-[#102a2a] shadow-xs' : 'text-[#64748b]'
                }`}
              >
                {area === 'ALL' ? 'All' : area}
              </button>
            ))}
          </div>
          <div className="flex items-center p-0.5 rounded-lg bg-[#f2f6f3] border border-[#e5eae7]">
            {(['2W', '4W'] as VehicleType[]).map((vt) => (
              <button
                key={vt}
                type="button"
                onClick={() => setVehicleType(vt)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold ${
                  vehicleType === vt ? 'bg-[#087f5b] text-white' : 'text-[#64748b]'
                }`}
              >
                {vt}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Active Instant 60-min Pass Banner */}
      {myCheckIn && (
        <section
          className="bg-[#102a2a] text-white rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4 shadow-[var(--shadow-card)]"
          aria-label={t('driver.activePass')}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-[#087f5b] flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-6 h-6 text-white" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <p className="text-label-sm text-[#a7f3d0]">
                {t('driver.activePass')} · {myCheckIn.vehicleType} · {t('driver.autoRelease')}
              </p>
              <h2 className="text-title-lg truncate">{myCheckIn.laneName}</h2>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span className="font-mono text-2xl font-bold text-[#10b981] tabular-nums">
              {formatCountdown(remainingMs)}
            </span>
            <button
              type="button"
              onClick={() => setConfirmCheckOutOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-label-sm font-semibold text-white transition-colors"
            >
              <LogOut className="w-4 h-4" aria-hidden="true" />
              <span>{t('driver.checkOut')}</span>
            </button>
          </div>
        </section>
      )}

      {/* Mobile Map / List Switcher */}
      {!compact && (
        <div
          className="lg:hidden grid grid-cols-2 p-1 rounded-xl bg-[#f0f4f1] border border-[#e5eae7] gap-1"
          role="group"
          aria-label="Switch between map and list view"
        >
          <button
            type="button"
            onClick={() => setMobileView('MAP')}
            className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-lg text-label-md transition-colors ${
              mobileView === 'MAP'
                ? 'bg-white text-[#087f5b] shadow-xs border border-[#e5eae7]'
                : 'text-[#64748b]'
            }`}
          >
            <MapIcon className="w-4 h-4" aria-hidden="true" />
            <span>Map View</span>
          </button>
          <button
            type="button"
            onClick={() => setMobileView('LIST')}
            className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-lg text-label-md transition-colors ${
              mobileView === 'LIST'
                ? 'bg-white text-[#087f5b] shadow-xs border border-[#e5eae7]'
                : 'text-[#64748b]'
            }`}
          >
            <List className="w-4 h-4" aria-hidden="true" />
            <span>List ({filteredLanes.length})</span>
          </button>
        </div>
      )}

      {/* Main Split Discovery Area */}
      <div
        className={
          compact ? 'flex flex-col gap-3' : 'grid grid-cols-1 lg:grid-cols-12 gap-5 items-start'
        }
      >
        {/* Results Panel */}
        <div
          className={`${
            compact
              ? 'flex flex-col gap-2.5'
              : `lg:col-span-5 flex flex-col gap-3 lg:max-h-[640px] lg:overflow-y-auto lg:pr-1 ${
                  mobileView === 'LIST' ? 'flex' : 'hidden lg:flex'
                }`
          }`}
        >
          {filteredLanes.length === 0 ? (
            <div className="card-surface rounded-2xl">
              <EmptyState
                icon={<Search className="w-6 h-6" aria-hidden="true" />}
                title="No matching parking lanes"
                description="Try clearing a filter, switching vehicle type, or searching another Nagpur area."
                action={
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="px-4 py-2 rounded-xl bg-[#087f5b] text-white text-label-md hover:bg-[#06694b]"
                  >
                    Reset Filters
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
              const distM = laneDistances.get(lane.id) ?? 0;
              const canCheckIn = lane.isLegalToday && lane.status !== 'RED' && freeCount > 0;
              const ruleLabel =
                lane.rule === 'all_days'
                  ? 'All days'
                  : lane.rule === 'even_only'
                    ? 'Even dates'
                    : 'Odd dates';

              return (
                <article
                  key={lane.id}
                  onClick={() => handleSelectLane(lane.id, false)}
                  className={`bg-white rounded-2xl p-4 border transition-all cursor-pointer flex flex-col gap-3 ${
                    isSelected
                      ? 'border-[#087f5b] ring-2 ring-[#087f5b]/20 shadow-[var(--shadow-elevated)]'
                      : isBest
                        ? 'border-[#087f5b]/50 shadow-[var(--shadow-card)]'
                        : 'border-[#e5eae7] shadow-[var(--shadow-card)] hover:border-[#cdd7d1]'
                  }`}
                >
                  {/* Top row */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5 mb-1">
                        {isBest && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#102a2a] text-white text-[11px] font-semibold">
                            <Sparkles className="w-3 h-3 text-[#10b981]" aria-hidden="true" />
                            Best Match
                          </span>
                        )}
                        <LaneStatusPill status={lane.status} compact />
                      </div>
                      <h2 className="text-title-md text-[#172b2a] leading-snug">{lane.name}</h2>
                      <p className="text-label-sm text-[#64748b] mt-0.5 flex items-center gap-1 truncate">
                        <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span className="truncate">
                          {lane.area} · {lane.landmark}
                        </span>
                      </p>
                    </div>

                    <div className="text-right shrink-0">
                      <p className="font-mono text-2xl font-bold text-[#087f5b] tabular-nums leading-none">
                        {lane.status === 'DISABLED' ? '—' : freeCount}
                      </p>
                      <p className="text-[11px] text-[#64748b] mt-1 tabular-nums">
                        {lane.status === 'DISABLED' ? 'Restricted' : `of ${capCount} free`}
                      </p>
                    </div>
                  </div>

                  {/* Occupancy bar */}
                  <OccupancyBar free={freeCount} capacity={capCount} status={lane.status} />

                  {/* Meta facts */}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-[#64748b]">
                    <span className="inline-flex items-center gap-1 text-[#172b2a] font-medium tabular-nums">
                      <Footprints className="w-3.5 h-3.5 text-[#087f5b]" aria-hidden="true" />
                      {lane.walkMinutes} min walk ({formatDistance(distM)})
                    </span>
                    <span className="font-mono font-semibold text-[#172b2a]">{tariffText}</span>
                    <span>{ruleLabel}</span>
                    <span className="tabular-nums">
                      {lane.confidence}% conf · {lane.minutesSinceUpdate}m ago
                    </span>
                  </div>

                  {/* Actions */}
                  <div
                    className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#e5eae7]"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {lane.isLegalToday && (
                      <button
                        type="button"
                        onClick={() => handleOpenReserve(lane, vehicleType)}
                        className="flex-1 min-w-[130px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#087f5b] text-white text-label-sm font-semibold hover:bg-[#06694b] transition-colors"
                      >
                        <CalendarPlus className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>{t('driver.reserveSlot')}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={!canCheckIn || checkingInId === lane.id}
                      onClick={() => handleMapCheckIn(lane, vehicleType)}
                      className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl bg-[#102a2a] text-white text-label-sm font-semibold hover:bg-[#172b2a] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{checkingInId === lane.id ? '...' : t('driver.parkedHere')}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleSelectLane(lane.id, true)}
                      aria-label={`Show ${lane.name} on map`}
                      className="p-2 rounded-xl border border-[#e5eae7] bg-[#f7f9f7] text-[#172b2a] hover:bg-[#e8f3ef] hover:text-[#087f5b] transition-colors"
                      title="Show on map"
                    >
                      <MapIcon className="w-4 h-4" aria-hidden="true" />
                    </button>

                    <a
                      href={lane.googleMapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Open ${lane.name} in Google Maps`}
                      title="Open in Google Maps"
                      className="p-2 rounded-xl border border-[#e5eae7] bg-[#f7f9f7] text-[#172b2a] hover:bg-[#e8f3ef] hover:text-[#087f5b] transition-colors"
                    >
                      <ExternalLink className="w-4 h-4" aria-hidden="true" />
                    </a>
                  </div>
                </article>
              );
            })
          )}
        </div>

        {/* Map Panel */}
        <div
          className={
            compact
              ? 'w-full'
              : `lg:col-span-7 w-full lg:sticky lg:top-20 ${
                  mobileView === 'MAP' ? 'block' : 'hidden lg:block'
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
            onRequestLocation={handleRequestLocation}
            locatingUser={locating}
            onSelectLane={(id) => setSelectedLaneId(id)}
            heightClass={compact ? 'h-[300px]' : 'h-[500px] lg:h-[620px]'}
            onCheckIn={handleMapCheckIn}
            onReserveLane={handleOpenReserve}
            compact={compact}
          />
          {!compact && (
            <p className="mt-2 text-[12px] text-[#64748b] flex items-center gap-1.5 px-1">
              <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{t('driver.mapHint')}</span>
            </p>
          )}
        </div>
      </div>

      {/* Reservations & QR Passes */}
      {!compact && <DriverBookingsSection nowMs={nowMs} />}

      <ReserveSlotModal
        lane={reserveTarget?.lane ?? null}
        initialVehicleType={reserveTarget?.vehicleType ?? vehicleType}
        onClose={() => setReserveTarget(null)}
      />

      <ConfirmDialog
        open={confirmCheckOutOpen}
        title="Release your active parking spot?"
        description={
          myCheckIn
            ? `Checking out from ${myCheckIn.laneName} immediately frees your spot for other drivers.`
            : ''
        }
        confirmLabel="Check Out Now"
        cancelLabel="Stay Checked In"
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
