import { useEffect, useMemo, useState } from 'react';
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
  ParkingSquare,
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
      chips.push({ id: 'open', label: 'Open Only', onRemove: () => setOpenOnly(false) });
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
      <div className="py-8 text-center text-body-md text-[var(--pe-ink-muted)]">{t('common.loading')}</div>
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
      {/* Live Nagpur Bento Pulse Strip (Aceternity-style asymmetric glass bento) */}
      {!compact && (
        <BentoGrid>
          <BentoCard
            span="sm"
            accent="emerald"
            eyebrow="Live Availability"
            title={`${openLaneCount} legal lanes open`}
            description={`Updated in real time via Captain reports & driver check-ins`}
            icon={<ParkingSquare className="w-4 h-4" aria-hidden="true" />}
            header={
              <div className="flex items-baseline gap-2">
                <span className="font-headline text-4xl font-extrabold text-[var(--pe-ink)] tabular-nums">
                  {totalLegalFree}
                </span>
                <span className="text-label-md text-[#10b981] font-semibold">
                  {vehicleType} spots free
                </span>
              </div>
            }
          />
          <BentoCard
            span="sm"
            accent={recommended ? 'neutral' : 'amber'}
            eyebrow={recommended ? 'Top Recommended' : 'Rule Notice'}
            title={recommended ? recommended.name : 'No open legal lanes'}
            description={
              recommended
                ? `${recommended.area} · ${recommended.walkMinutes} min walk · ${recommended.confidence}% confidence`
                : 'Switch area or vehicle type to check nearby pockets'
            }
            icon={<Sparkles className="w-4 h-4" aria-hidden="true" />}
            header={
              recommended ? (
                <div className="flex items-center gap-2">
                  <span className="font-mono text-2xl font-bold text-[#10b981] tabular-nums">
                    {vehicleType === '2W' ? recommended.free2W : recommended.free4W}
                  </span>
                  <span className="text-label-sm text-[var(--pe-ink-muted)]">free now</span>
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
            eyebrow="Today's Rule & Tariff"
            title={`${state.effectiveParity} Day Active`}
            description={`2W ₹10/hr · 4W ₹30/hr · 5-min grace period`}
            icon={<ShieldCheck className="w-4 h-4" aria-hidden="true" />}
            header={
              <div className="flex items-baseline gap-2">
                <span className="font-mono text-2xl font-bold text-[var(--pe-ink)]">
                  {tariffShort}
                </span>
                <span className="text-label-sm text-[var(--pe-ink-muted)]">
                  {vehicleType} rate
                </span>
              </div>
            }
          />
        </BentoGrid>
      )}

      {/* Frosted Discovery Control Panel */}
      {!compact && (
        <section className="glass-card rounded-[26px] p-4 sm:p-6 flex flex-col gap-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex flex-col gap-1">
              <h1 className="text-headline-lg text-[var(--pe-ink)]">
                Find legal parking in Nagpur
              </h1>
              <p className="text-body-md text-[var(--pe-ink-muted)]">
                <strong className="text-[#10b981] tabular-nums">{totalLegalFree}</strong>{' '}
                {vehicleType} spots open across{' '}
                <strong className="text-[var(--pe-ink)] tabular-nums">{openLaneCount}</strong> legal lanes ·{' '}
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
                <span>Quick Tour</span>
              </button>
            </div>
          </div>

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
                placeholder="Search area, landmark, or lane (e.g. Variety Square, Sadar)..."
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

            <button
              type="button"
              onClick={handleRequestLocation}
              disabled={locating}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-full glass-pill text-label-md text-[var(--pe-ink)] hover:bg-[var(--pe-surface-subtle)] disabled:opacity-50 whitespace-nowrap transition-colors"
            >
              <LocateFixed className="w-4 h-4 text-[#10b981] shrink-0" aria-hidden="true" />
              <span>{locating ? 'Locating...' : 'Use My Location'}</span>
            </button>

            <div
              className="inline-flex items-center p-1 rounded-full glass-inset shrink-0"
              role="group"
              aria-label="Vehicle type"
            >
              <button
                type="button"
                onClick={() => setVehicleType('2W')}
                aria-pressed={vehicleType === '2W'}
                className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-4 py-1.5 rounded-full text-label-md whitespace-nowrap transition-all ${
                  vehicleType === '2W'
                    ? 'bg-[var(--pe-cta-bg)] text-[var(--pe-cta-ink)] shadow-sm'
                    : 'text-[var(--pe-ink-muted)] hover:text-[var(--pe-ink)]'
                }`}
              >
                <Bike className="w-4 h-4" aria-hidden="true" />
                <span>2W · ₹10/h</span>
              </button>
              <button
                type="button"
                onClick={() => setVehicleType('4W')}
                aria-pressed={vehicleType === '4W'}
                className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-4 py-1.5 rounded-full text-label-md whitespace-nowrap transition-all ${
                  vehicleType === '4W'
                    ? 'bg-[var(--pe-cta-bg)] text-[var(--pe-cta-ink)] shadow-sm'
                    : 'text-[var(--pe-ink-muted)] hover:text-[var(--pe-ink)]'
                }`}
              >
                <Car className="w-4 h-4" aria-hidden="true" />
                <span>4W · ₹30/h</span>
              </button>
            </div>
          </div>

          {locationNotice && (
            <p className="text-[12px] text-[#10b981] flex items-center gap-1.5 px-1">
              <LocateFixed className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{locationNotice}</span>
            </p>
          )}

          {/* Filters Row */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-3 border-t border-[var(--pe-border)]">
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
                      className={`px-3 py-1 rounded-full text-label-sm font-semibold whitespace-nowrap transition-all ${
                        active
                          ? 'bg-[var(--pe-cta-bg)] text-[var(--pe-cta-ink)] shadow-xs'
                          : 'text-[var(--pe-ink-muted)] hover:text-[var(--pe-ink)]'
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
                className="sm:hidden inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full glass-pill text-label-sm font-semibold text-[var(--pe-ink)]"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-[#10b981]" aria-hidden="true" />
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
                  className={`px-3.5 py-1.5 rounded-full text-label-sm font-semibold border transition-all ${
                    legalOnly
                      ? 'bg-[#10b981] border-[#10b981] text-[#062118]'
                      : 'glass-pill text-[var(--pe-ink)] hover:bg-[var(--pe-surface-subtle)]'
                  }`}
                >
                  Legal Today
                </button>
                <button
                  type="button"
                  aria-pressed={openOnly}
                  onClick={() => setOpenOnly((v) => !v)}
                  className={`px-3.5 py-1.5 rounded-full text-label-sm font-semibold border transition-all ${
                    openOnly
                      ? 'bg-[#10b981] border-[#10b981] text-[#062118]'
                      : 'glass-pill text-[var(--pe-ink)] hover:bg-[var(--pe-surface-subtle)]'
                  }`}
                >
                  Open Only
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <label htmlFor="driver-sort-select" className="text-label-sm text-[var(--pe-ink-muted)] hidden sm:inline">
                Sort
              </label>
              <select
                id="driver-sort-select"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOption)}
                className="glass-input rounded-full px-3.5 py-1.5 text-label-sm font-semibold cursor-pointer"
              >
                <option value="RECOMMENDED">Recommended</option>
                <option value="NEAREST">Nearest</option>
                <option value="MOST_FREE">Most Available</option>
                <option value="CONFIDENCE">Highest Confidence</option>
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
                <span>Reset Filters</span>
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
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                  selectedArea === area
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
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                  vehicleType === vt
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
              <h2 className="text-title-lg text-[var(--pe-ink)] truncate">{myCheckIn.laneName}</h2>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span className="font-mono text-2xl font-bold text-[#10b981] tabular-nums">
              {formatCountdown(remainingMs)}
            </span>
            <button
              type="button"
              onClick={() => setConfirmCheckOutOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full glass-pill text-label-sm font-semibold text-[var(--pe-ink)] hover:bg-[var(--pe-surface-subtle)] transition-colors"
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
          className="lg:hidden grid grid-cols-2 p-1 rounded-full glass-inset gap-1"
          role="group"
          aria-label="Switch between map and list view"
        >
          <button
            type="button"
            onClick={() => setMobileView('MAP')}
            className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-full text-label-md transition-all ${
              mobileView === 'MAP'
                ? 'bg-[var(--pe-cta-bg)] text-[var(--pe-cta-ink)] shadow-sm'
                : 'text-[var(--pe-ink-muted)]'
            }`}
          >
            <MapIcon className="w-4 h-4" aria-hidden="true" />
            <span>Map View</span>
          </button>
          <button
            type="button"
            onClick={() => setMobileView('LIST')}
            className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-full text-label-md transition-all ${
              mobileView === 'LIST'
                ? 'bg-[var(--pe-cta-bg)] text-[var(--pe-cta-ink)] shadow-sm'
                : 'text-[var(--pe-ink-muted)]'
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
        {/* Signature Glassmorphic Lane Cards */}
        <div
          className={`${
            compact
              ? 'flex flex-col gap-2.5'
              : `lg:col-span-5 flex flex-col gap-4 lg:max-h-[650px] lg:overflow-y-auto lg:pr-1 pb-2 ${
                  mobileView === 'LIST' ? 'flex' : 'hidden lg:flex'
                }`
          }`}
        >
          {filteredLanes.length === 0 ? (
            <div className="glass-card rounded-[24px]">
              <EmptyState
                icon={<Search className="w-6 h-6" aria-hidden="true" />}
                title="No matching parking lanes"
                description="Try clearing a filter, switching vehicle type, or searching another Nagpur area."
                action={
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="px-5 py-2.5 text-label-md glass-cta"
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
              const ruleTag =
                lane.rule === 'all_days'
                  ? 'ALL DAYS'
                  : lane.rule === 'even_only'
                    ? 'EVEN ONLY'
                    : 'ODD ONLY';

              return (
                <article
                  key={lane.id}
                  onClick={() => handleSelectLane(lane.id, false)}
                  className={`glass-card rounded-[24px] p-5 transition-all cursor-pointer flex flex-col gap-3.5 ${
                    isSelected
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
                            Best Match
                          </span>
                        )}
                        <LaneStatusPill status={lane.status} compact />
                      </div>
                      <h2 className="text-title-lg text-[var(--pe-ink)] leading-snug">
                        {lane.name}
                      </h2>
                      <p className="text-label-sm text-[var(--pe-ink-muted)] mt-0.5 truncate">
                        {lane.area} · {lane.landmark}
                      </p>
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
                      <span className="text-[10px] text-[var(--pe-ink-muted)]">Open</span>
                    </div>
                    <div className="flex flex-col items-center gap-0.5">
                      <Footprints className="w-4 h-4 text-[var(--pe-ink-muted)]" aria-hidden="true" />
                      <span className="font-mono text-label-md font-bold text-[var(--pe-ink)] tabular-nums">
                        {lane.walkMinutes}m
                      </span>
                      <span className="text-[10px] text-[var(--pe-ink-muted)]">Walk</span>
                    </div>
                    <div className="flex flex-col items-center gap-0.5">
                      <IndianRupee className="w-4 h-4 text-[var(--pe-ink-muted)]" aria-hidden="true" />
                      <span className="font-mono text-label-md font-bold text-[var(--pe-ink)] tabular-nums">
                        {tariffShort}
                      </span>
                      <span className="text-[10px] text-[var(--pe-ink-muted)]">{vehicleType}</span>
                    </div>
                    <div className="flex flex-col items-center gap-0.5">
                      <ShieldCheck className="w-4 h-4 text-[var(--pe-ink-muted)]" aria-hidden="true" />
                      <span className="font-mono text-label-md font-bold text-[var(--pe-ink)] tabular-nums">
                        {lane.confidence}%
                      </span>
                      <span className="text-[10px] text-[var(--pe-ink-muted)]">
                        {lane.minutesSinceUpdate}m ago
                      </span>
                    </div>
                  </div>

                  {/* Subtle occupancy bar */}
                  <OccupancyBar free={freeCount} capacity={capCount} status={lane.status} />

                  {/* Signature dashed walking-distance connector (from reference UI) */}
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

                  {/* Crisp High-Contrast Pill CTAs */}
                  <div
                    className="flex flex-wrap items-center gap-2 pt-1"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {lane.isLegalToday && (
                      <button
                        type="button"
                        onClick={() => handleOpenReserve(lane, vehicleType)}
                        className="flex-1 min-w-[130px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-label-sm glass-cta"
                      >
                        <CalendarPlus className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>{t('driver.reserveSlot')}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={!canCheckIn || checkingInId === lane.id}
                      onClick={() => handleMapCheckIn(lane, vehicleType)}
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-full glass-pill text-label-sm font-semibold text-[var(--pe-ink)] hover:bg-[var(--pe-surface-subtle)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#10b981] shrink-0" aria-hidden="true" />
                      <span>{checkingInId === lane.id ? '...' : t('driver.parkedHere')}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setDetailLane(lane)}
                      aria-label={`View details for ${lane.name}`}
                      className="px-3.5 py-2.5 rounded-full glass-pill text-label-sm font-semibold text-[var(--pe-ink)] hover:bg-[var(--pe-surface-subtle)] transition-colors"
                    >
                      Details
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
            heightClass={compact ? 'h-[300px]' : 'h-[500px] lg:h-[630px]'}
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
      {!compact && <DriverBookingsSection nowMs={nowMs} />}

      <ReserveSlotModal
        lane={reserveTarget?.lane ?? null}
        initialVehicleType={reserveTarget?.vehicleType ?? vehicleType}
        onClose={() => setReserveTarget(null)}
      />

      {/* Lane Details Drawer (shadcn/Vaul-style sheet on mobile, right glass drawer on desktop) */}
      <Drawer
        open={Boolean(detailLane)}
        onClose={() => setDetailLane(null)}
        title={detailLane?.name ?? ''}
        subtitle={detailLane ? `${detailLane.area} · ${detailLane.landmark}` : ''}
        footer={
          detailLane ? (
            <div className="flex flex-wrap items-center gap-2">
              {detailLane.isLegalToday && (
                <button
                  type="button"
                  onClick={() => {
                    const target = detailLane;
                    setDetailLane(null);
                    handleOpenReserve(target, vehicleType);
                  }}
                  className="flex-1 min-w-[140px] inline-flex items-center justify-center gap-1.5 px-4 py-3 text-label-md glass-cta"
                >
                  <CalendarPlus className="w-4 h-4" aria-hidden="true" />
                  <span>Reserve · {tariffShort}</span>
                </button>
              )}
              <a
                href={detailLane.googleMapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 px-4 py-3 rounded-full glass-pill text-label-sm font-semibold text-[var(--pe-ink)] hover:bg-[var(--pe-surface-subtle)]"
              >
                <ExternalLink className="w-4 h-4" aria-hidden="true" />
                <span>Directions</span>
              </a>
            </div>
          ) : undefined
        }
      >
        {detailLane && (() => {
          const dFree = vehicleType === '2W' ? detailLane.free2W : detailLane.free4W;
          const dCap = vehicleType === '2W' ? detailLane.capacity2W : detailLane.capacity4W;
          const dDist = laneDistances.get(detailLane.id) ?? 0;
          return (
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center gap-2">
                <LaneStatusPill status={detailLane.status} />
                <span className="px-2.5 py-1 rounded-full glass-inset font-mono text-[11px] font-bold text-[var(--pe-ink)]">
                  {detailLane.isLegalToday ? 'Legal Today' : 'Restricted Today'}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="glass-inset rounded-2xl p-3.5">
                  <span className="text-[11px] text-[var(--pe-ink-muted)]">Two-Wheeler (2W)</span>
                  <p className="font-mono text-xl font-bold text-[#10b981] tabular-nums mt-0.5">
                    {detailLane.free2W} / {detailLane.capacity2W}
                  </p>
                  <span className="text-[11px] text-[var(--pe-ink-muted)]">₹10/hr · ₹5 / 30m</span>
                </div>
                <div className="glass-inset rounded-2xl p-3.5">
                  <span className="text-[11px] text-[var(--pe-ink-muted)]">Four-Wheeler (4W)</span>
                  <p className="font-mono text-xl font-bold text-[#10b981] tabular-nums mt-0.5">
                    {detailLane.free4W} / {detailLane.capacity4W}
                  </p>
                  <span className="text-[11px] text-[var(--pe-ink-muted)]">₹30/hr · ₹15 / 30m</span>
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between text-label-sm">
                  <span className="text-[var(--pe-ink-muted)]">Live {vehicleType} Occupancy</span>
                  <span className="font-mono font-semibold text-[var(--pe-ink)] tabular-nums">
                    {dFree} of {dCap} free
                  </span>
                </div>
                <OccupancyBar free={dFree} capacity={dCap} status={detailLane.status} />
              </div>

              {/* Dashed Distance Strip */}
              <div className="glass-inset rounded-2xl p-3.5 flex items-center gap-2 text-[12px]">
                <Footprints className="w-4 h-4 text-[#10b981] shrink-0" aria-hidden="true" />
                <span className="flex-1 border-b border-dashed border-[var(--pe-border-strong)]" />
                <span className="font-mono font-semibold text-[var(--pe-ink)] tabular-nums">
                  {formatDistance(dDist)} · {detailLane.walkMinutes} min walk
                </span>
                <span className="flex-1 border-b border-dashed border-[var(--pe-border-strong)]" />
                <ParkingSquare className="w-4 h-4 text-[#10b981] shrink-0" aria-hidden="true" />
              </div>

              {/* Odd / Even Rules */}
              <div className="glass-inset rounded-2xl p-4 flex flex-col gap-2 text-label-sm">
                <h3 className="text-label-md font-semibold text-[var(--pe-ink)]">
                  Alternate-Day Parking Rules
                </h3>
                <p className="text-[var(--pe-ink-muted)]">
                  <strong className="text-[var(--pe-ink)]">Even dates:</strong> {detailLane.evenRuleText}
                </p>
                <p className="text-[var(--pe-ink-muted)]">
                  <strong className="text-[var(--pe-ink)]">Odd dates:</strong> {detailLane.oddRuleText}
                </p>
              </div>

              <div className="glass-inset rounded-2xl p-4 flex flex-col gap-1 text-label-sm">
                <div className="flex items-center justify-between">
                  <span className="text-[var(--pe-ink-muted)]">Signal Confidence</span>
                  <span className="font-mono font-bold text-[var(--pe-ink)]">{detailLane.confidence}%</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[var(--pe-ink-muted)]">Last Captain Update</span>
                  <span className="font-mono text-[var(--pe-ink)]">{detailLane.minutesSinceUpdate} min ago</span>
                </div>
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
