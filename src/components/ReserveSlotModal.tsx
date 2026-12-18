import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, X } from 'lucide-react';
import type { ComputedLane, DriverLocalBooking, VehicleType } from '../types';
import { calculateBookingCharge, formatDurationLabel, normalizeVehicleReg } from '../lib/bookings';
import { useGullyPass } from '../context/GullyPassContext';
import type { AvailabilityResult } from '../context/GullyPassContext';
import { useI18n } from '../i18n';
import { QrCodeDisplay } from './QrCodeDisplay';
import { BookingStatusBadge } from './BookingStatusBadge';

interface ReserveSlotModalProps {
  lane: ComputedLane | null;
  initialVehicleType: VehicleType;
  onClose: () => void;
}

function toDateInputValue(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function toTimeInputValue(d: Date): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function formatDateTime(ts: number): string {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(ts));
  } catch {
    return new Date(ts).toLocaleString();
  }
}

export function ReserveSlotModal({ lane, initialVehicleType, onClose }: ReserveSlotModalProps) {
  const { checkBookingAvailability, createBooking } = useGullyPass();
  const { t } = useI18n();

  const defaultStart = useMemo(() => {
    const d = new Date();
    d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15, 0, 0);
    return d;
  }, []);

  const [vehicleType, setVehicleType] = useState<VehicleType>(initialVehicleType);
  const [dateStr, setDateStr] = useState(() => toDateInputValue(defaultStart));
  const [timeStr, setTimeStr] = useState(() => toTimeInputValue(defaultStart));
  const [durationPreset, setDurationPreset] = useState<'30' | '60' | '120' | 'CUSTOM'>('60');
  const [customMinutes, setCustomMinutes] = useState('90');
  const [driverName, setDriverName] = useState('');
  const [driverMobile, setDriverMobile] = useState('');
  const [vehicleReg, setVehicleReg] = useState('');

  const [availability, setAvailability] = useState<AvailabilityResult | null>(null);
  const [checking, setChecking] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [confirmed, setConfirmed] = useState<DriverLocalBooking | null>(null);

  useEffect(() => {
    setVehicleType(initialVehicleType);
  }, [initialVehicleType]);

  const durationMinutes = useMemo(() => {
    if (durationPreset === 'CUSTOM') {
      const parsed = Number(customMinutes);
      return Number.isFinite(parsed) ? Math.max(30, Math.min(720, Math.round(parsed))) : 60;
    }
    return Number(durationPreset);
  }, [durationPreset, customMinutes]);

  const { startTime, endTime } = useMemo(() => {
    const start = new Date(`${dateStr}T${timeStr}:00`).getTime();
    const safeStart = Number.isFinite(start) ? start : Date.now();
    return {
      startTime: safeStart,
      endTime: safeStart + durationMinutes * 60 * 1000,
    };
  }, [dateStr, timeStr, durationMinutes]);

  const estimatedCharge = calculateBookingCharge(vehicleType, durationMinutes);

  useEffect(() => {
    if (!lane || confirmed) return;
    let cancelled = false;
    setChecking(true);
    checkBookingAvailability(lane.id, vehicleType, startTime, endTime).then((res) => {
      if (!cancelled) {
        setAvailability(res);
        setChecking(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [lane, vehicleType, startTime, endTime, confirmed, checkBookingAvailability]);

  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [onClose]);

  if (!lane) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    setSubmitting(true);
    const res = await createBooking({
      laneId: lane.id,
      vehicleType,
      vehicleReg: normalizeVehicleReg(vehicleReg),
      driverName: driverName.trim(),
      driverMobile: driverMobile.replace(/\D/g, ''),
      startTime,
      endTime,
    });
    setSubmitting(false);
    if (!res.ok || !res.booking) {
      setFormError(res.error ?? 'Could not complete reservation.');
      return;
    }
    setConfirmed(res.booking);
  };

  return (
    <div
      className="fixed inset-0 z-[500] bg-light-on-surface/45 flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-light-surface-container-lowest border border-light-outline-variant rounded-lg p-5 sm:p-6 flex flex-col gap-4 my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-title-lg text-light-on-surface">
              {confirmed ? t('booking.confirmedTitle') : t('booking.title')}
            </h2>
            <p className="text-label-sm text-light-on-surface-variant">
              {lane.name} · {lane.area}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="p-1 rounded-sm text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container-low"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {confirmed ? (
          <div className="flex flex-col items-center gap-4 text-center">
            <div className="w-full bg-status-free-container text-on-status-free-container rounded-md p-3 flex items-center justify-center gap-2 text-label-md">
              <CheckCircle2 className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span className="font-mono">{confirmed.id}</span>
              <BookingStatusBadge status={confirmed.status} />
            </div>

            <QrCodeDisplay bookingId={confirmed.id} qrToken={confirmed.qrToken} size={196} />

            <p className="text-label-sm text-light-on-surface-variant max-w-sm">
              {t('booking.qrHint')}
            </p>

            <div className="w-full border-t border-light-outline-variant/60 pt-3 grid grid-cols-2 gap-2 text-left text-label-sm">
              <div>
                <span className="text-light-on-surface-variant">{t('booking.vehicleReg')}</span>
                <p className="font-mono text-light-on-surface font-semibold">{confirmed.vehicleReg}</p>
              </div>
              <div>
                <span className="text-light-on-surface-variant">{t('booking.totalCharge')}</span>
                <p className="font-mono text-light-on-surface font-semibold">
                  ₹{confirmed.amountInr} · {t('booking.paymentPaid')}
                </p>
              </div>
              <div>
                <span className="text-light-on-surface-variant">{t('booking.startTime')}</span>
                <p className="text-light-on-surface tabular-nums">{formatDateTime(confirmed.startTime)}</p>
              </div>
              <div>
                <span className="text-light-on-surface-variant">{t('booking.endTime')}</span>
                <p className="text-light-on-surface tabular-nums">{formatDateTime(confirmed.endTime)}</p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="w-full py-2.5 rounded-sm bg-light-secondary text-light-on-secondary text-label-md hover:opacity-95"
            >
              {t('common.close')}
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
            {/* Vehicle type toggle */}
            <div className="grid grid-cols-2 gap-2">
              {(['2W', '4W'] as VehicleType[]).map((vt) => (
                <button
                  key={vt}
                  type="button"
                  onClick={() => setVehicleType(vt)}
                  className={`py-2 rounded-sm text-label-md border transition-colors ${
                    vehicleType === vt
                      ? 'bg-status-legal-container border-status-legal text-on-status-legal-container'
                      : 'bg-light-surface-container-low border-light-outline-variant text-light-on-surface'
                  }`}
                >
                  {vt === '2W' ? '2W · ₹10/hr' : '4W · ₹30/hr'}
                </button>
              ))}
            </div>

            {/* Date & Start Time */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="flex flex-col gap-1">
                <label htmlFor="book-date" className="text-label-sm text-light-on-surface">
                  {t('booking.date')}
                </label>
                <input
                  id="book-date"
                  type="date"
                  required
                  value={dateStr}
                  min={toDateInputValue(new Date())}
                  onChange={(e) => setDateStr(e.target.value)}
                  className="bg-light-surface-container-low border border-light-outline-variant rounded-sm px-3 py-2 text-body-md text-light-on-surface"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="book-time" className="text-label-sm text-light-on-surface">
                  {t('booking.startTime')}
                </label>
                <input
                  id="book-time"
                  type="time"
                  required
                  value={timeStr}
                  onChange={(e) => setTimeStr(e.target.value)}
                  className="bg-light-surface-container-low border border-light-outline-variant rounded-sm px-3 py-2 text-body-md text-light-on-surface"
                />
              </div>
            </div>

            {/* Duration Presets */}
            <div className="flex flex-col gap-1.5">
              <span className="text-label-sm text-light-on-surface">{t('booking.duration')}</span>
              <div className="grid grid-cols-4 gap-2">
                {(
                  [
                    { id: '30', label: '30m' },
                    { id: '60', label: '1h' },
                    { id: '120', label: '2h' },
                    { id: 'CUSTOM', label: 'Custom' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setDurationPreset(opt.id)}
                    className={`py-2 rounded-sm text-label-sm border transition-colors ${
                      durationPreset === opt.id
                        ? 'bg-light-secondary border-light-secondary text-light-on-secondary'
                        : 'bg-light-surface-container-low border-light-outline-variant text-light-on-surface'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              {durationPreset === 'CUSTOM' && (
                <input
                  type="number"
                  min={30}
                  max={720}
                  step={15}
                  value={customMinutes}
                  onChange={(e) => setCustomMinutes(e.target.value)}
                  placeholder={t('booking.customDuration')}
                  aria-label={t('booking.customDuration')}
                  className="mt-1 bg-light-surface-container-low border border-light-outline-variant rounded-sm px-3 py-2 text-body-md text-light-on-surface tabular-nums"
                />
              )}
            </div>

            {/* Live Availability & Charge Summary */}
            <div
              className={`rounded-md px-3.5 py-2.5 text-label-sm border ${
                checking
                  ? 'bg-light-surface-container-low border-light-outline-variant text-light-on-surface-variant'
                  : availability?.available
                    ? 'bg-status-free-container border-status-free/30 text-on-status-free-container'
                    : 'bg-status-full-container border-status-full/30 text-on-status-full-container'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span>
                  {checking
                    ? t('booking.checking')
                    : availability?.available
                      ? t('booking.availableSlots', {
                          free: availability.freeSlots,
                          cap: availability.capacity,
                          vehicle: vehicleType,
                        })
                      : availability && !availability.isLegalForDate
                        ? `Closed on ${availability.slotParity} dates (Odd/Even rule)`
                        : t('booking.unavailable')}
                </span>
                <span className="font-mono text-title-md tabular-nums shrink-0">
                  ₹{estimatedCharge}
                </span>
              </div>
              <p className="opacity-85 mt-0.5 tabular-nums">
                {formatDurationLabel(durationMinutes)} · {t('booking.endTime')}:{' '}
                {formatDateTime(endTime)}
              </p>
              <p className="mt-1.5 pt-1.5 border-t border-current/15 text-[11px] opacity-90 leading-snug">
                {t('penalty.policyNote')}
              </p>
            </div>

            {/* Driver & Vehicle Details */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="flex flex-col gap-1">
                <label htmlFor="book-name" className="text-label-sm text-light-on-surface">
                  {t('booking.driverName')} *
                </label>
                <input
                  id="book-name"
                  type="text"
                  required
                  value={driverName}
                  onChange={(e) => setDriverName(e.target.value)}
                  placeholder="Amit Joshi"
                  className="bg-light-surface-container-low border border-light-outline-variant rounded-sm px-3 py-2 text-body-md text-light-on-surface"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="book-mobile" className="text-label-sm text-light-on-surface">
                  {t('booking.driverMobile')} *
                </label>
                <input
                  id="book-mobile"
                  type="tel"
                  inputMode="numeric"
                  required
                  maxLength={10}
                  value={driverMobile}
                  onChange={(e) => setDriverMobile(e.target.value.replace(/\D/g, '').slice(0, 10))}
                  placeholder="98XXXXXXXX"
                  className="bg-light-surface-container-low border border-light-outline-variant rounded-sm px-3 py-2 text-body-md text-light-on-surface tabular-nums"
                />
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="book-reg" className="text-label-sm text-light-on-surface">
                {t('booking.vehicleReg')} *
              </label>
              <input
                id="book-reg"
                type="text"
                required
                value={vehicleReg}
                onChange={(e) => setVehicleReg(normalizeVehicleReg(e.target.value))}
                placeholder="MH-31-AB-1234"
                className="bg-light-surface-container-low border border-light-outline-variant rounded-sm px-3 py-2 font-mono text-body-md text-light-on-surface"
              />
            </div>

            {formError && (
              <div className="bg-status-full-container text-on-status-full-container rounded-sm px-3 py-2 text-label-sm">
                {formError}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-sm text-label-md text-light-on-surface-variant hover:bg-light-surface-container-low"
              >
                {t('common.cancel')}
              </button>
              <button
                type="submit"
                disabled={submitting || (availability !== null && !availability.available)}
                className="px-4 py-2 rounded-sm bg-status-free text-on-status-free text-label-md hover:bg-light-primary disabled:opacity-50 transition-colors"
              >
                {submitting ? '...' : `${t('booking.confirmBtn')} · ₹${estimatedCharge}`}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
