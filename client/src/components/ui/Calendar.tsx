import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { ParkingRule } from '../../../../shared/types';
import { isRuleLegalOnParity } from '../../../../shared/occupancy';

interface CalendarProps {
  value: string; // YYYY-MM-DD
  onChange: (value: string) => void;
  minDate?: Date;
  laneRule?: ParkingRule;
}

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function toIsoDate(year: number, month: number, day: number): string {
  return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function Calendar({ value, onChange, minDate, laneRule }: CalendarProps) {
  const today = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }, []);

  const minDay = useMemo(() => {
    const d = minDate ? new Date(minDate) : new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }, [minDate]);

  const initial = useMemo(() => {
    const parsed = value ? new Date(`${value}T00:00:00`) : today;
    return Number.isNaN(parsed.getTime()) ? today : parsed;
  }, [value, today]);

  const [viewYear, setViewYear] = useState(initial.getFullYear());
  const [viewMonth, setViewMonth] = useState(initial.getMonth());

  const cells = useMemo(() => {
    const firstWeekday = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const list: ({ day: number; iso: string; date: Date; parity: 'ODD' | 'EVEN'; legal: boolean; disabled: boolean; isToday: boolean } | null)[] = [];

    for (let i = 0; i < firstWeekday; i++) list.push(null);
    for (let day = 1; day <= daysInMonth; day++) {
      const date = new Date(viewYear, viewMonth, day);
      date.setHours(0, 0, 0, 0);
      const parity: 'ODD' | 'EVEN' = day % 2 === 0 ? 'EVEN' : 'ODD';
      const legal = laneRule ? isRuleLegalOnParity(laneRule, parity) : true;
      const disabled = date.getTime() < minDay.getTime();
      const isToday = date.getTime() === today.getTime();
      list.push({ day, iso: toIsoDate(viewYear, viewMonth, day), date, parity, legal, disabled, isToday });
    }
    return list;
  }, [viewYear, viewMonth, minDay, today, laneRule]);

  const canGoPrev =
    viewYear > minDay.getFullYear() ||
    (viewYear === minDay.getFullYear() && viewMonth > minDay.getMonth());

  const handlePrev = () => {
    if (!canGoPrev) return;
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNext = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  return (
    <div
      className="glass-inset rounded-2xl p-3.5 flex flex-col gap-3 select-none"
      role="application"
      aria-label="Parking date calendar"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 px-1">
        <button
          type="button"
          onClick={handlePrev}
          disabled={!canGoPrev}
          aria-label="Previous month"
          className="w-8 h-8 rounded-full glass-pill flex items-center justify-center text-[var(--pe-ink)] hover:bg-[var(--pe-surface-subtle)] disabled:opacity-30 transition-colors"
        >
          <ChevronLeft className="w-4 h-4" aria-hidden="true" />
        </button>

        <span className="text-label-md font-semibold text-[var(--pe-ink)]">
          {MONTHS[viewMonth]} {viewYear}
        </span>

        <button
          type="button"
          onClick={handleNext}
          aria-label="Next month"
          className="w-8 h-8 rounded-full glass-pill flex items-center justify-center text-[var(--pe-ink)] hover:bg-[var(--pe-surface-subtle)] transition-colors"
        >
          <ChevronRight className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {/* Weekday labels */}
      <div className="grid grid-cols-7 gap-1 text-center">
        {WEEKDAYS.map((wd) => (
          <span
            key={wd}
            className="text-[11px] font-semibold text-[var(--pe-ink-muted)] py-1"
          >
            {wd}
          </span>
        ))}
      </div>

      {/* Day cells */}
      <div className="grid grid-cols-7 gap-1">
        {cells.map((cell, idx) => {
          if (!cell) return <span key={`empty-${idx}`} />;
          const selected = cell.iso === value;
          return (
            <button
              key={cell.iso}
              type="button"
              disabled={cell.disabled}
              onClick={() => onChange(cell.iso)}
              aria-label={`${MONTHS[viewMonth]} ${cell.day}, ${viewYear} (${cell.parity} day${cell.legal ? ', legal' : ', restricted'})`}
              aria-pressed={selected}
              className={`relative h-9 rounded-xl text-label-sm font-semibold tabular-nums flex flex-col items-center justify-center transition-all ${
                selected
                  ? 'bg-[var(--pe-cta-bg)] text-[var(--pe-cta-ink)] shadow-sm scale-[1.03]'
                  : cell.disabled
                    ? 'text-[var(--pe-ink-muted)] opacity-30 cursor-not-allowed'
                    : !cell.legal
                      ? 'text-[var(--pe-err-ink)] bg-[var(--pe-err-bg)]/50 hover:bg-[var(--pe-err-bg)]'
                      : cell.isToday
                        ? 'text-[var(--pe-ink)] ring-1 ring-[#10b981] bg-[var(--pe-free-bg)]/60 hover:bg-[var(--pe-free-bg)]'
                        : 'text-[var(--pe-ink)] hover:bg-[var(--pe-surface-subtle)]'
              }`}
            >
              <span>{cell.day}</span>
              {laneRule && !cell.disabled && (
                <span
                  className={`w-1 h-1 rounded-full absolute bottom-1 ${
                    selected
                      ? 'bg-[#10b981]'
                      : cell.legal
                        ? 'bg-[#10b981]'
                        : 'bg-[#ef4444]'
                  }`}
                  aria-hidden="true"
                />
              )}
            </button>
          );
        })}
      </div>

      {/* Odd/Even Legend */}
      {laneRule && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--pe-border)] text-[11px] text-[var(--pe-ink-muted)] px-1">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[#10b981]" />
            Legal for this lane
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[#ef4444]" />
            Odd/Even restricted
          </span>
        </div>
      )}
    </div>
  );
}
