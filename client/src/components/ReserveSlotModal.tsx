import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Bike,
  Car,
  CheckCircle2,
  Clock,
  ExternalLink,
  Info,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { ComputedLane, DriverLocalBooking, VehicleType } from '../../../shared/types';
import {
  calculateBookingCharge,
  formatDurationLabel,
  normalizeVehicleReg,
} from '../../../shared/bookings';
import { useGullyPass } from '../context/GullyPassContext';
import type { AvailabilityResult } from '../context/GullyPassContext';
import { useI18n } from '../i18n';
import { getAreaLabel, getLaneName } from '../i18n/locations';
import { QrCodeDisplay } from './QrCodeDisplay';
import { BookingStatusBadge } from './BookingStatusBadge';
import { Stepper } from './ui/Stepper';

interface ReserveSlotModalProps {
  lane: ComputedLane | null;
  initialVehicleType: VehicleType;
  onClose: () => void;
  onSwitchLane: (lane: ComputedLane, vehicle: VehicleType) => void;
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

export function ReserveSlotModal({ lane, initialVehicleType, onClose, onSwitchLane }: ReserveSlotModalProps) {
  const { checkBookingAvailability, createBooking } = useGullyPass();
  const { t, locale } = useI18n();

  const defaultStart = useMemo(() => {
    const d = new Date();
    d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15, 0, 0);
    return d;
  }, []);

  const [step, setStep] = useState<'SLOT' | 'DETAILS'>('SLOT');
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
  const switchButton = useRef<HTMLButtonElement>(null);
  const [alternative, setAlternative] = useState<ComputedLane | null>(null);
  const [formError, setFormError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{
    name?: string;
    mobile?: string;
    reg?: string;
  }>({});
  const [confirmed, setConfirmed] = useState<DriverLocalBooking | null>(null);

  useEffect(() => {
    setVehicleType(initialVehicleType);
    setStep('SLOT');
    setConfirmed(null);
    setAlternative(null);
    setFormError('');
    setFieldErrors({});
  }, [lane, initialVehicleType]);

  useEffect(() => {
    if (alternative) switchButton.current?.focus();
  }, [alternative]);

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

  const blocks30m = Math.ceil(durationMinutes / 30);
  const ratePerBlock = vehicleType === '2W' ? 5 : 15;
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
    if (!lane) return;
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [lane, onClose]);

  if (!lane) return null;

  const validateDetails = (): boolean => {
    const errs: { name?: string; mobile?: string; reg?: string } = {};
    if (driverName.trim().length < 2) {
      errs.name = 'Please enter your full name (at least 2 characters).';
    }
    const cleanMobile = driverMobile.replace(/\D/g, '');
    if (!/^[6-9]\d{9}$/.test(cleanMobile)) {
      errs.mobile = 'Enter a valid 10-digit Indian mobile number.';
    }
    const cleanReg = normalizeVehicleReg(vehicleReg);
    if (cleanReg.length < 6) {
      errs.reg = 'Enter a valid vehicle plate (e.g. MH-31-AB-1234).';
    }
    setFieldErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAlternative(null);
    setFormError('');
    if (!validateDetails()) return;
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
      const options = res.alternatives ?? [];
      setAlternative(options.find(option => option.feeType !== 'free') ?? options[0] ?? null);
      setFormError(res.error ?? 'Could not complete reservation. Please try again.');
      return;
    }
    setConfirmed(res.booking);
  };

  const stepIndex = confirmed ? 2 : step === 'DETAILS' ? 1 : 0;

  return (
    <div
      className="fixed inset-0 z-[650] bg-[var(--pe-modal-overlay)] backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reserve-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg glass-strong rounded-t-[28px] sm:rounded-[26px] overflow-hidden my-auto animate-fade-up"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-[var(--pe-surface-muted)] border-b border-[var(--pe-border)] text-[var(--pe-ink)] px-5 py-4 flex items-start justify-between gap-3">
          <div>
            <h2 id="reserve-modal-title" className="text-title-lg">
              {confirmed ? t('booking.confirmedTitle') : t('booking.title')}
            </h2>
            <p className="text-label-sm text-[var(--pe-ink-muted)]">
              {getLaneName(lane, locale)} · {getAreaLabel(lane.area, locale)}
            </p>
            <p className="text-[11px] text-amber-700 dark:text-amber-300 font-medium mt-0.5">
              {t('fee.pilotSimulation')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="w-9 h-9 rounded-full glass-pill flex items-center justify-center text-[var(--pe-ink-muted)] hover:text-[var(--pe-ink)]"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Connected Stepper */}
        <div className="px-5 py-3.5 bg-[var(--pe-surface-muted)]/60 border-b border-[var(--pe-border)]">
          <Stepper
            activeIndex={stepIndex}
            onStepClick={(idx) => {
              if (!confirmed && idx === 0) setStep('SLOT');
            }}
            steps={[
              { id: 'slot', label: t('booking.stepSlot'), description: t('booking.stepSlotSub') },
              { id: 'details', label: t('booking.stepDetails'), description: t('booking.stepDetailsSub') },
              { id: 'ticket', label: t('booking.stepTicket'), description: t('booking.stepTicketSub') },
            ]}
          />
        </div>

        <div className="p-4 sm:p-6 pb-safe max-h-[76vh] overflow-y-auto">
          {confirmed ? (
            <div className="flex flex-col items-center gap-4 text-center">
              <div className="w-full bg-[#ecfdf5] border border-[#a7f3d0] text-[#065f46] rounded-xl p-3 flex flex-wrap items-center justify-center gap-2 text-label-md">
                <CheckCircle2 className="w-5 h-5 shrink-0" aria-hidden="true" />
                <span className="font-mono font-bold">{confirmed.id}</span>
                <BookingStatusBadge status={confirmed.status} />
              </div>

              <QrCodeDisplay bookingId={confirmed.id} qrToken={confirmed.qrToken} size={190} />

              <p className="text-label-sm text-[#64748b] max-w-sm leading-relaxed">
                {t('booking.qrHint')}
              </p>

              <div className="w-full bg-[#f7f9f7] border border-[#e5eae7] rounded-xl p-3.5 grid grid-cols-2 gap-3 text-left text-label-sm">
                <div>
                  <span className="text-[#64748b]">{t('booking.vehicleReg')}</span>
                  <p className="font-mono text-[#172b2a] font-semibold mt-0.5">
                    {confirmed.vehicleReg}
                  </p>
                </div>
                <div>
                  <span className="text-[#64748b]">{t('booking.demoPayment')}</span>
                  <p className="font-mono text-[#087f5b] font-semibold mt-0.5">
                    ₹{confirmed.amountInr} · {confirmed.paymentStatus}
                  </p>
                </div>
                <div>
                  <span className="text-[#64748b]">{t('booking.startTime')}</span>
                  <p className="text-[#172b2a] tabular-nums mt-0.5">
                    {formatDateTime(confirmed.startTime)}
                  </p>
                </div>
                <div>
                  <span className="text-[#64748b]">{t('booking.endTime')}</span>
                  <p className="text-[#172b2a] tabular-nums mt-0.5">
                    {formatDateTime(confirmed.endTime)}
                  </p>
                </div>
              </div>

              <div className="w-full grid grid-cols-2 gap-2.5">
                <a
                  href={lane.googleMapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl border border-[#e5eae7] bg-white text-label-md text-[#172b2a] hover:bg-[#f2f6f3]"
                >
                  <ExternalLink className="w-4 h-4 text-[#087f5b]" aria-hidden="true" />
                  <span>{t('common.directions')}</span>
                </a>
                <button
                  type="button"
                  onClick={onClose}
                  className="py-2.5 rounded-xl bg-[#087f5b] text-white text-label-md hover:bg-[#06694b]"
                >
                  {t('common.done')}
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
              {step === 'SLOT' && (
                <>
                  {/* Vehicle type */}
                  <div className="flex flex-col gap-1.5">
                    <span className="text-label-sm font-semibold text-[#172b2a]">{t('booking.vehicleType')}</span>
                    <div className="grid grid-cols-2 gap-2.5">
                      {(['2W', '4W'] as VehicleType[]).map((vt) => {
                        const active = vehicleType === vt;
                        return (
                          <button
                            key={vt}
                            type="button"
                            onClick={() => setVehicleType(vt)}
                            className={`flex items-center justify-between p-3 rounded-xl border text-left transition-all ${
                              active
                                ? 'bg-[#ecfdf5] border-[#087f5b] text-[#065f46] shadow-xs'
                                : 'bg-white border-[#e5eae7] text-[#172b2a] hover:bg-[#f7f9f7]'
                            }`}
                          >
                            <span className="inline-flex items-center gap-2 font-semibold text-label-md">
                              {vt === '2W' ? (
                                <Bike className="w-4 h-4" aria-hidden="true" />
                              ) : (
                                <Car className="w-4 h-4" aria-hidden="true" />
                              )}
                              <span>{vt === '2W' ? t('booking.twoWheeler') : t('booking.fourWheeler')}</span>
                            </span>
                            <span className="font-mono text-label-sm font-bold">
                              {vt === '2W' ? '₹10/hr' : '₹30/hr'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* 2-Day Date Picker: Today & Tomorrow only */}
                  <div className="flex flex-col gap-2">
                    <span className="text-label-sm font-semibold text-[var(--pe-ink)]">
                      {t('booking.date')}
                    </span>
                    <div className="grid grid-cols-2 gap-2.5">
                      {([
                        { key: 'today', label: 'Today', offset: 0 },
                        { key: 'tomorrow', label: 'Tomorrow', offset: 1 },
                      ] as const).map((opt) => {
                        const d = new Date();
                        d.setDate(d.getDate() + opt.offset);
                        const val = toDateInputValue(d);
                        const selected = dateStr === val;
                        const dayText = d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
                        return (
                          <button
                            key={opt.key}
                            type="button"
                            onClick={() => setDateStr(val)}
                            className={`flex flex-col items-start gap-0.5 p-3 rounded-xl border text-left transition-all ${
                              selected
                                ? 'bg-[#ecfdf5] border-[#087f5b] text-[#065f46] shadow-xs'
                                : 'bg-white border-[#e5eae7] text-[#172b2a] hover:bg-[#f7f9f7]'
                            }`}
                          >
                            <span className="font-semibold text-label-md">{opt.label}</span>
                            <span className="text-label-sm opacity-80 tabular-nums">{dayText}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex flex-col gap-1">
                    <label htmlFor="book-time" className="text-label-sm font-semibold text-[var(--pe-ink)]">
                      {t('booking.startTime')}
                    </label>
                    <input
                      id="book-time"
                      type="time"
                      required
                      value={timeStr}
                      onChange={(e) => setTimeStr(e.target.value)}
                      className="glass-input rounded-xl px-3.5 py-2.5 text-body-md tabular-nums"
                    />
                  </div>

                  {/* Duration */}
                  <div className="flex flex-col gap-1.5">
                    <span className="text-label-sm font-semibold text-[#172b2a]">
                      {t('booking.duration')}
                    </span>
                    <div className="grid grid-cols-4 gap-2">
                      {(
                        [
                          { id: '30', label: '30 min' },
                          { id: '60', label: '1 hr' },
                          { id: '120', label: '2 hrs' },
                          { id: 'CUSTOM', label: t('booking.custom') },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setDurationPreset(opt.id)}
                          className={`py-2 rounded-xl text-label-sm font-semibold border transition-colors ${
                            durationPreset === opt.id
                              ? 'bg-[#087f5b] border-[#087f5b] text-white'
                              : 'bg-[#f7f9f7] border-[#e5eae7] text-[#172b2a] hover:bg-[#edf2ee]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                    {durationPreset === 'CUSTOM' && (
                      <div className="flex items-center gap-2 mt-1">
                        <input
                          type="number"
                          min={30}
                          max={720}
                          step={15}
                          value={customMinutes}
                          onChange={(e) => setCustomMinutes(e.target.value)}
                          placeholder="Minutes (30–720)"
                          aria-label={t('booking.customDuration')}
                          className="flex-1 bg-[#f7f9f7] border border-[#e5eae7] rounded-xl px-3 py-2 text-body-md text-[#172b2a] tabular-nums"
                        />
                        <span className="text-label-sm text-[#64748b] whitespace-nowrap">
                          = {formatDurationLabel(durationMinutes)}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Live Availability Banner */}
                  <div
                    role="status"
                    className={`rounded-xl px-3.5 py-3 text-label-sm border flex items-start gap-2.5 ${
                      checking
                        ? 'bg-[#f7f9f7] border-[#e5eae7] text-[#64748b]'
                        : availability?.available
                          ? 'bg-[#ecfdf5] border-[#a7f3d0] text-[#065f46]'
                          : 'bg-[#fef2f2] border-[#fecaca] text-[#991b1b]'
                    }`}
                  >
                    {checking ? (
                      <Clock className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    ) : availability?.available ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    ) : (
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    )}
                    <div className="flex-1">
                      <p className="font-semibold">
                        {checking
                          ? t('booking.checking')
                          : availability?.available
                            ? t('booking.availableSlots', {
                                free: availability.freeSlots,
                                cap: availability.capacity,
                                vehicle: vehicleType,
                              })
                            : t('booking.unavailable')}
                      </p>
                      <p className="opacity-85 mt-0.5 tabular-nums">
                        {formatDateTime(startTime)} → {formatDateTime(endTime)} (
                        {formatDurationLabel(durationMinutes)})
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3 pt-2 border-t border-[#e5eae7]">
                    <div>
                      <span className="text-[11px] text-[#64748b] block">{t('booking.demoPayment')}</span>
                      <span className="font-mono text-title-lg font-bold text-[#102a2a] tabular-nums">
                        ₹{estimatedCharge}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={onClose}
                        className="px-4 py-2.5 rounded-xl text-label-md text-[#64748b] hover:bg-[#f2f6f3]"
                      >
                        {t('common.cancel')}
                      </button>
                      <button
                        type="button"
                        disabled={checking || (availability !== null && !availability.available)}
                        onClick={() => {
                          setAlternative(null);
                          setFormError('');
                          setStep('DETAILS');
                        }}
                        className="px-6 py-2.5 text-label-md glass-cta disabled:opacity-45"
                      >
                        {t('booking.continue')}
                      </button>
                    </div>
                  </div>
                </>
              )}

              {step === 'DETAILS' && (
                <>
                  {/* Driver & Vehicle Inputs */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="flex flex-col gap-1">
                      <label htmlFor="book-name" className="text-label-sm font-semibold text-[#172b2a]">
                        {t('booking.driverName')} *
                      </label>
                      <input
                        id="book-name"
                        type="text"
                        required
                        value={driverName}
                        onChange={(e) => {
                          setDriverName(e.target.value);
                          setFieldErrors((f) => ({ ...f, name: undefined }));
                        }}
                        placeholder="Amit Joshi"
                        aria-invalid={Boolean(fieldErrors.name)}
                        className={`bg-[#f7f9f7] border rounded-xl px-3 py-2.5 text-body-md text-[#172b2a] ${
                          fieldErrors.name ? 'border-[#dc2626]' : 'border-[#e5eae7]'
                        }`}
                      />
                      {fieldErrors.name && (
                        <span className="text-[11px] text-[#dc2626]">{fieldErrors.name}</span>
                      )}
                    </div>
                    <div className="flex flex-col gap-1">
                      <label htmlFor="book-mobile" className="text-label-sm font-semibold text-[#172b2a]">
                        {t('booking.driverMobile')} *
                      </label>
                      <input
                        id="book-mobile"
                        type="tel"
                        inputMode="numeric"
                        required
                        maxLength={10}
                        value={driverMobile}
                        onChange={(e) => {
                          setDriverMobile(e.target.value.replace(/\D/g, '').slice(0, 10));
                          setFieldErrors((f) => ({ ...f, mobile: undefined }));
                        }}
                        placeholder="98XXXXXXXX"
                        aria-invalid={Boolean(fieldErrors.mobile)}
                        className={`bg-[#f7f9f7] border rounded-xl px-3 py-2.5 text-body-md text-[#172b2a] tabular-nums ${
                          fieldErrors.mobile ? 'border-[#dc2626]' : 'border-[#e5eae7]'
                        }`}
                      />
                      {fieldErrors.mobile && (
                        <span className="text-[11px] text-[#dc2626]">{fieldErrors.mobile}</span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-col gap-1">
                    <label htmlFor="book-reg" className="text-label-sm font-semibold text-[#172b2a]">
                      {t('booking.vehicleReg')} *
                    </label>
                    <input
                      id="book-reg"
                      type="text"
                      required
                      value={vehicleReg}
                      onChange={(e) => {
                        setVehicleReg(normalizeVehicleReg(e.target.value));
                        setFieldErrors((f) => ({ ...f, reg: undefined }));
                      }}
                      placeholder="MH-31-AB-1234"
                      aria-invalid={Boolean(fieldErrors.reg)}
                      className={`bg-[#f7f9f7] border rounded-xl px-3 py-2.5 font-mono text-body-md text-[#172b2a] ${
                        fieldErrors.reg ? 'border-[#dc2626]' : 'border-[#e5eae7]'
                      }`}
                    />
                    {fieldErrors.reg && (
                      <span className="text-[11px] text-[#dc2626]">{fieldErrors.reg}</span>
                    )}
                  </div>

                  {/* Transparent Itemized Price Breakdown */}
                  <div className="rounded-xl bg-[#f7f9f7] border border-[#e5eae7] p-3.5 flex flex-col gap-2 text-label-sm">
                    <div className="flex items-center gap-1.5 text-[#172b2a] font-semibold">
                      <ShieldCheck className="w-4 h-4 text-[#087f5b]" aria-hidden="true" />
                      <span>{t('booking.priceBreakdown')}</span>
                    </div>
                    <div className="flex items-center justify-between text-[#475569]">
                      <span>
                        Parking ({vehicleType} · {blocks30m} × 30 min @ ₹{ratePerBlock})
                      </span>
                      <span className="font-mono tabular-nums">₹{estimatedCharge}</span>
                    </div>
                    <div className="flex items-center justify-between text-[#475569]">
                      <span>{t('booking.platformFee')}</span>
                      <span className="font-mono">₹0</span>
                    </div>
                    <div className="border-t border-[#e5eae7] pt-2 flex items-center justify-between text-[#102a2a] font-bold text-label-md">
                      <span>{t('booking.demoPayment')}</span>
                      <span className="font-mono tabular-nums text-[#087f5b]">
                        ₹{estimatedCharge}
                      </span>
                    </div>
                    <div className="flex items-start gap-1.5 text-[11px] text-[#64748b] pt-1 border-t border-[#e5eae7]/70">
                      <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>
                        {t('booking.demoNotice')} {t('penalty.policyNote')}
                      </span>
                    </div>
                  </div>

                  {formError && (
                    <div
                      role="alert"
                      className="bg-[#fef2f2] border border-[#fecaca] text-[#991b1b] rounded-xl px-3.5 py-2.5 text-label-sm flex items-start gap-2"
                    >
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>{formError}</span>
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5eae7]">
                    <button
                      type="button"
                      onClick={() => setStep('SLOT')}
                      className="px-4 py-2.5 rounded-xl border border-[#e5eae7] text-label-md text-[#172b2a] hover:bg-[#f2f6f3]"
                    >
                      {t('common.back')}
                    </button>
                    {alternative ? (
                      <button ref={switchButton} type="button" className="min-h-12 px-4 py-2 text-label-md glass-cta"
                        onClick={() => onSwitchLane(alternative, vehicleType)}>
                        {t('intent.switch', { lane: getLaneName(alternative, locale) })}
                        {alternative.feeType === 'free' && ` · ${t('fee.free')}`}
                      </button>
                    ) : (
                      <button
                        type="submit"
                        disabled={submitting || (availability !== null && !availability.available)}
                        className="px-6 py-2.5 text-label-md glass-cta disabled:opacity-50"
                      >
                        {submitting ? t('booking.confirming') : `${t('booking.confirmBtn')} · ₹${estimatedCharge}`}
                      </button>
                    )}
                  </div>
                </>
              )}
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
