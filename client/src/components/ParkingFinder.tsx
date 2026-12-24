import { useState, type ReactNode } from 'react';
import { ArrowRight, Bike, Car, MapPin, Search, X } from 'lucide-react';
import type { AreaId, VehicleType } from '../../../shared/types';
import { useI18n } from '../i18n';
import { getAreaLabel } from '../i18n/locations';
import type { ParkingType } from '../lib/parkingType';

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

interface LaneSuggestion {
  id: string;
  name: string;
  area: string;
}

interface FinderProps {
  area: AreaId | 'ALL';
  onAreaChange: (area: AreaId | 'ALL') => void;
  vehicle: VehicleType;
  onVehicleChange: (vehicle: VehicleType) => void;
  parkingType: ParkingType;
  onParkingChange: (type: ParkingType) => void;
  hourlyRate: string;
  query: string;
  onQueryChange: (value: string) => void;
  laneSuggestions: LaneSuggestion[];
  onSelectLaneSuggestion?: (lane: LaneSuggestion) => void;
  onFind: () => void;
  children: ReactNode;
}

const choiceClass = 'inline-flex flex-1 items-center justify-center gap-1 sm:gap-2 rounded-full px-1 min-h-11 font-semibold text-[var(--pe-ink-muted)] transition-colors hover:text-[var(--pe-ink)] aria-pressed:bg-[var(--pe-cta-bg)] aria-pressed:text-[var(--pe-cta-ink)] aria-pressed:shadow-sm';
const groupClass = 'flex gap-1 rounded-full glass-inset p-1 text-sm sm:text-base';
const legendClass = 'text-sm font-semibold text-[var(--pe-ink-muted)] mb-2 px-1';

export function ParkingFinder({
  area, onAreaChange, vehicle, onVehicleChange, parkingType, onParkingChange,
  hourlyRate, query, onQueryChange, laneSuggestions, onSelectLaneSuggestion, onFind, children,
}: FinderProps) {
  const { t, locale } = useI18n();
  const [, setRecentSearches] = useState(readRecentSearches);
  const [searchFocused, setSearchFocused] = useState(false);

  const matchingSuggestions = laneSuggestions.filter((item) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return item.name.toLowerCase().includes(q) || item.area.toLowerCase().includes(q);
  });

  return (
    <section
      aria-label={t('driver.searchAndFilters')}
      className="glass-card relative z-30 rounded-[26px] sm:rounded-[32px] p-4 sm:p-7 lg:p-9 flex flex-col gap-5 sm:gap-7 text-[var(--pe-ink)]"
    >
      <div className="flex items-start sm:items-center justify-between gap-3">
        <h1 className="font-headline font-extrabold text-[26px] sm:text-[34px] lg:text-[40px] leading-[1.16] tracking-tight">
          {t('driver.heroTitle')}
        </h1>
        {children}
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-[1.8fr_1fr_1.1fr] gap-4 lg:gap-7">
        <fieldset className="col-span-2 lg:col-span-1 min-w-0">
          <legend className={legendClass}>
            <MapPin className="size-4 inline mr-1 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            {t('driver.area')}
          </legend>
          <div className="flex p-1 rounded-full glass-inset text-xs sm:text-base">
            {(['ALL', 'Sitabuldi', 'Dharampeth', 'Sadar'] as const).map((id) => (
              <button
                key={id}
                type="button"
                aria-pressed={area === id}
                onClick={() => onAreaChange(id)}
                className={choiceClass + ' whitespace-nowrap'}
              >
                {id === 'ALL' ? t('common.all') : getAreaLabel(id, locale)}
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset className="min-w-0">
          <legend className={legendClass}>{t('booking.vehicleType')}</legend>
          <div className={groupClass}>
            {(['2W', '4W'] as const).map((id) => {
              const Icon = id === '2W' ? Bike : Car;
              return (
                <button key={id} type="button" aria-pressed={vehicle === id} onClick={() => onVehicleChange(id)} className={choiceClass}>
                  <Icon className="size-4 sm:size-5" aria-hidden="true" />
                  {id}
                </button>
              );
            })}
          </div>
        </fieldset>
        <fieldset className="min-w-0">
          <legend className={legendClass}>{t('driver.parkingType')}</legend>
          <div className={groupClass}>
            {(['free', 'paid'] as const).map((id) => (
              <button key={id} type="button" aria-pressed={parkingType === id} onClick={() => onParkingChange(id)} className={choiceClass}>
                {t(id === 'free' ? 'fee.free' : 'fee.paid')}
              </button>
            ))}
          </div>
        </fieldset>
      </div>
      <form
        className="grid sm:grid-cols-[1fr_auto] items-center gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (query.trim()) setRecentSearches((prev) => saveRecentSearch(query, prev));
          setSearchFocused(false);
          onFind();
        }}
      >
        <div className="relative min-w-0" onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setSearchFocused(false);
        }}>
          <Search className="size-5 absolute left-4 sm:left-5 top-1/2 -translate-y-1/2 text-[var(--pe-ink-muted)]" aria-hidden="true" />
          <input
            type="text"
            value={query}
            onFocus={() => setSearchFocused(true)}
            onKeyDown={(event) => { if (event.key === 'Escape') setSearchFocused(false); }}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder={t('driver.searchPlaceholder')}
            aria-label={t('driver.searchPlaceholder')}
            className="w-full h-14 sm:h-16 pl-12 sm:pl-14 pr-10 rounded-full glass-input text-base sm:text-lg"
          />
          {query && (
            <button
              type="button"
              onClick={() => onQueryChange('')}
              aria-label={t('driver.clearSearch')}
              className="absolute right-1 top-1/2 -translate-y-1/2 p-3 text-[var(--pe-ink-muted)]"
            >
              <X className="size-5" aria-hidden="true" />
            </button>
          )}
          {searchFocused && matchingSuggestions.length > 0 && (
            <div className="absolute left-0 right-0 top-full mt-2 rounded-2xl p-3 max-h-64 overflow-y-auto z-50 bg-[var(--pe-canvas)] border border-[var(--pe-ink)] shadow-[0_18px_40px_rgba(0,0,0,0.22)]">
              <p className="text-xs font-semibold uppercase tracking-wide text-[var(--pe-ink-muted)] px-2 mb-1.5">
                {t('driver.results', { count: matchingSuggestions.length })}
              </p>
              <div className="flex flex-col gap-1">
                {matchingSuggestions.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-[var(--pe-surface-subtle)] flex items-center justify-between gap-2 text-sm font-medium text-[var(--pe-ink)] transition-colors"
                    onClick={() => {
                      onQueryChange(item.name);
                      setSearchFocused(false);
                      onSelectLaneSuggestion?.(item);
                    }}
                  >
                    <span className="truncate">{item.name}</span>
                    <span className="text-xs text-[var(--pe-ink-muted)] shrink-0">{item.area}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
        <button type="submit" className="glass-cta h-14 sm:h-16 rounded-full px-6 sm:px-9 inline-flex items-center justify-center gap-3 text-base sm:text-lg font-bold">
          {t('driver.findParking')}
          <span aria-live="polite" className="empty:hidden">{parkingType === 'paid' && hourlyRate}</span>
          <ArrowRight className="size-5" aria-hidden="true" />
        </button>
      </form>
    </section>
  );
}
