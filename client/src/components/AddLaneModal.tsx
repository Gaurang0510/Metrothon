import { useEffect, useMemo, useState } from 'react';
import L from 'leaflet';
import { MapContainer, Marker, Polyline, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import {
  ArrowLeft,
  ArrowRight,
  Bike,
  Car,
  Check,
  LocateFixed,
  MapPin,
  Plus,
  RotateCcw,
  X,
} from 'lucide-react';
import type {
  AreaId,
  CaptainReportStatus,
  CreateLaneInput,
  FeeType,
  ParkingRule,
} from '../../../shared/types';
import { AREA_CENTERS } from '../../../shared/types';
import { useI18n } from '../i18n';
import { getAreaLabel } from '../i18n/locations';

interface AddLaneModalProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (input: CreateLaneInput) => Promise<{ ok: boolean; laneId?: string; error?: string }>;
  onCreated?: (laneId?: string) => void;
}

const AREAS: AreaId[] = ['Sitabuldi', 'Dharampeth', 'Sadar'];
const RULES: { id: ParkingRule; label: string; desc: string }[] = [
  { id: 'all_days', label: 'All days', desc: 'Open every day' },
  { id: 'even_only', label: 'Even only', desc: 'Even dates only' },
  { id: 'odd_only', label: 'Odd only', desc: 'Odd dates only' },
];
const FEE_TYPES: { id: FeeType; label: string; desc: string }[] = [
  { id: 'free', label: 'Free', desc: 'Public curb' },
  { id: 'paid', label: 'Paid', desc: 'Pay on site' },
  { id: 'reservable', label: 'Reservable', desc: 'QR booking' },
];

const STEPS = [
  { id: 1, label: 'Details' },
  { id: 2, label: 'Location & Capacity' },
  { id: 3, label: 'Review' },
] as const;

function createPinIcon(): L.DivIcon {
  return L.divIcon({
    className: 'gullypass-div-icon',
    iconSize: [0, 0],
    iconAnchor: [0, 0],
    html: `<div style="transform:translate(-50%,-100%);display:flex;flex-direction:column;align-items:center;pointer-events:none;">
      <div style="width:18px;height:18px;border-radius:9999px;background:#087f5b;border:3px solid #ffffff;box-shadow:0 4px 14px rgba(0,0,0,0.45);"></div>
      <div style="width:3px;height:10px;background:#087f5b;border-radius:0 0 4px 4px;margin-top:-2px;"></div>
    </div>`,
  });
}

function PickerMapController({ center }: { center: [number, number] }) {
  const map = useMap();
  useEffect(() => {
    map.invalidateSize();
    const timer = window.setTimeout(() => map.invalidateSize(), 180);
    map.setView(center, map.getZoom(), { animate: true });
    return () => window.clearTimeout(timer);
  }, [center, map]);
  return null;
}

function PickerClickHandler({ onPick }: { onPick: (lat: number, lng: number) => void }) {
  useMapEvents({
    click(e) {
      onPick(Number(e.latlng.lat.toFixed(6)), Number(e.latlng.lng.toFixed(6)));
    },
  });
  return null;
}

function buildSegment(center: [number, number]): [number, number][] {
  const dLng = 0.00038;
  return [
    [center[0], Number((center[1] - dLng).toFixed(6))],
    center,
    [center[0], Number((center[1] + dLng).toFixed(6))],
  ];
}

export function AddLaneModal({ open, onClose, onSubmit, onCreated }: AddLaneModalProps) {
  const { t, locale } = useI18n();

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [name, setName] = useState('');
  const [localName, setLocalName] = useState('');
  const [area, setArea] = useState<AreaId>('Sitabuldi');
  const [landmark, setLandmark] = useState('');
  const [rule, setRule] = useState<ParkingRule>('all_days');
  const [feeType, setFeeType] = useState<FeeType>('free');
  const [feeNote, setFeeNote] = useState('');
  const [feeVerified, setFeeVerified] = useState(false);

  const [capacity2W, setCapacity2W] = useState('16');
  const [capacity4W, setCapacity4W] = useState('8');
  const [walkMinutes, setWalkMinutes] = useState('3');
  const [center, setCenter] = useState<[number, number]>(AREA_CENTERS.Sitabuldi.center);
  const [streetViewUrl, setStreetViewUrl] = useState('');

  const [statusMode, setStatusMode] = useState<'ESTIMATE' | CaptainReportStatus>('ESTIMATE');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const pinIcon = useMemo(() => createPinIcon(), []);
  const previewSegment = useMemo(() => buildSegment(center), [center]);

  const resetForm = () => {
    setStep(1);
    setName('');
    setLocalName('');
    setArea('Sitabuldi');
    setLandmark('');
    setRule('all_days');
    setFeeType('free');
    setFeeNote('');
    setFeeVerified(false);
    setCapacity2W('16');
    setCapacity4W('8');
    setWalkMinutes('3');
    setCenter(AREA_CENTERS.Sitabuldi.center);
    setStreetViewUrl('');
    setStatusMode('ESTIMATE');
    setError('');
    setBusy(false);
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onClose]);

  if (!open) return null;

  const cap2WNum = Math.floor(Number(capacity2W) || 0);
  const cap4WNum = Math.floor(Number(capacity4W) || 0);
  const walkNum = Math.floor(Number(walkMinutes) || 0);
  const totalSpots = Math.max(0, cap2WNum) + Math.max(0, cap4WNum);

  const handleAreaChange = (nextArea: AreaId) => {
    setArea(nextArea);
    setCenter(AREA_CENTERS[nextArea].center);
  };

  const validateStep1 = (): string | null => {
    if (name.trim().length < 3) return 'Please enter a lane name (at least 3 characters).';
    if (landmark.trim().length < 3) return 'Please enter a nearby landmark (at least 3 characters).';
    return null;
  };

  const validateStep2 = (): string | null => {
    if (cap2WNum < 0 || cap2WNum > 500) return '2W capacity must be between 0 and 500.';
    if (cap4WNum < 0 || cap4WNum > 500) return '4W capacity must be between 0 and 500.';
    if (totalSpots <= 0) return 'Add at least 1 total parking spot (2W or 4W).';
    if (walkNum < 0 || walkNum > 60) return 'Walk time must be between 0 and 60 minutes.';
    const [lat, lng] = center;
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < 20.8 || lat > 21.5 || lng < 78.7 || lng > 79.5) {
      return 'Pin coordinates must be within Nagpur (lat 20.8–21.5, lng 78.7–79.5).';
    }
    if (streetViewUrl.trim()) {
      try {
        const u = new URL(streetViewUrl.trim());
        if (u.protocol !== 'https:' && u.protocol !== 'http:') {
          return 'Street View URL must start with https://';
        }
      } catch {
        return 'Street View URL is not a valid link.';
      }
    }
    return null;
  };

  const goNext = () => {
    setError('');
    if (step === 1) {
      const msg = validateStep1();
      if (msg) {
        setError(msg);
        return;
      }
      setStep(2);
    } else if (step === 2) {
      const msg = validateStep2();
      if (msg) {
        setError(msg);
        return;
      }
      setStep(3);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (step < 3) {
      goNext();
      return;
    }
    const err1 = validateStep1();
    if (err1) {
      setStep(1);
      setError(err1);
      return;
    }
    const err2 = validateStep2();
    if (err2) {
      setStep(2);
      setError(err2);
      return;
    }

    setError('');
    setBusy(true);
    const res = await onSubmit({
      name: name.trim(),
      localName: localName.trim() || undefined,
      area,
      landmark: landmark.trim(),
      center,
      coordinates: previewSegment,
      capacity2W: cap2WNum,
      capacity4W: cap4WNum,
      walkMinutes: walkNum,
      rule,
      feeType,
      feeNote: feeNote.trim() || undefined,
      feeVerified,
      useTimePrior: statusMode === 'ESTIMATE',
      captainStatus: statusMode === 'ESTIMATE' ? 'EMPTY' : statusMode,
      streetViewUrl: streetViewUrl.trim() || undefined,
    });
    setBusy(false);

    if (!res.ok) {
      setError(res.error ?? 'Could not create lane.');
      return;
    }

    const createdId = res.laneId;
    resetForm();
    onClose();
    onCreated?.(createdId);
  };

  return (
    <div
      className="fixed inset-0 z-[500] bg-[var(--pe-modal-overlay)] backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-lane-title"
      onClick={() => {
        if (!busy) onClose();
      }}
    >
      <div
        className="w-full max-w-2xl glass-strong rounded-3xl p-5 sm:p-6 flex flex-col gap-4 animate-fade-up my-auto max-h-[90vh] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Pinned Header + Stepper */}
        <div className="shrink-0 flex flex-col gap-3.5 pb-1">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-[var(--pe-cta-bg)] text-[var(--pe-cta-ink)] flex items-center justify-center shrink-0">
                <Plus className="w-5 h-5" aria-hidden="true" />
              </div>
              <div>
                <h2 id="add-lane-title" className="text-title-lg text-[var(--pe-ink)] leading-tight">
                  Add New Side Lane
                </h2>
                <p className="text-xs sm:text-sm text-[var(--pe-ink-muted)]">
                  Published live to Driver, Captain, and Map views immediately.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                if (!busy) onClose();
              }}
              aria-label={t('common.close')}
              className="p-2 rounded-full text-[var(--pe-ink-muted)] hover:text-[var(--pe-ink)] hover:bg-[var(--pe-surface-muted)] transition-colors shrink-0"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>

          {/* Pill Stepper */}
          <div
            className="inline-flex flex-nowrap overflow-x-auto no-scrollbar items-center p-1 rounded-full border border-[var(--pe-border-strong)] bg-[var(--pe-surface)]/80 gap-1 self-start max-w-full"
            role="tablist"
            aria-label="Add lane steps"
          >
            {STEPS.map((s) => {
              const active = step === s.id;
              const completed = step > s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  disabled={s.id > step}
                  onClick={() => {
                    if (s.id <= step) {
                      setError('');
                      setStep(s.id);
                    }
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs sm:text-sm whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'bg-[var(--pe-cta-bg)] text-[var(--pe-cta-ink)] font-semibold shadow-sm'
                      : completed
                        ? 'text-emerald-700 dark:text-emerald-300 font-semibold hover:bg-[var(--pe-surface-muted)]'
                        : 'text-[var(--pe-ink-muted)] opacity-75 cursor-not-allowed font-medium'
                  }`}
                >
                  <span className="inline-flex items-center justify-center w-4 h-4 rounded-full text-[11px] font-bold">
                    {completed ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : `${s.id}.`}
                  </span>
                  <span>{s.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0 overflow-hidden gap-4">
          <div className="flex-1 min-h-0 overflow-y-auto pr-1 flex flex-col gap-4">
          {/* STEP 1: Basics, Rule & Fee */}
          {step === 1 && (
            <div className="flex flex-col gap-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="lane-name" className="text-sm font-semibold text-[var(--pe-ink)]">
                    Lane Name <span className="text-status-full">*</span>
                  </label>
                  <input
                    id="lane-name"
                    type="text"
                    required
                    maxLength={80}
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      if (error) setError('');
                    }}
                    placeholder="e.g. Temple Road East Lane"
                    className="h-11 glass-input rounded-xl px-3.5 text-sm"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="lane-local-name" className="text-sm font-semibold text-[var(--pe-ink)]">
                    Local Name <span className="text-xs font-normal text-[var(--pe-ink-muted)]">(optional)</span>
                  </label>
                  <input
                    id="lane-local-name"
                    type="text"
                    maxLength={100}
                    value={localName}
                    onChange={(e) => setLocalName(e.target.value)}
                    placeholder="e.g. मंदिर रोड पूर्व लेन"
                    className="h-11 glass-input rounded-xl px-3.5 text-sm"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <span className="text-sm font-semibold text-[var(--pe-ink)]">
                  Area <span className="text-status-full">*</span>
                </span>
                <div className="inline-flex items-center p-1 rounded-full border border-[var(--pe-border-strong)] bg-[var(--pe-surface)]/80 gap-1 w-full sm:w-auto self-start">
                  {AREAS.map((a) => {
                    const active = area === a;
                    return (
                      <button
                        key={a}
                        type="button"
                        aria-pressed={active}
                        onClick={() => handleAreaChange(a)}
                        className={`flex-1 sm:flex-none rounded-full px-4 py-2 text-sm whitespace-nowrap transition-colors ${
                          active
                            ? 'bg-[var(--pe-cta-bg)] text-[var(--pe-cta-ink)] font-semibold shadow-sm'
                            : 'text-[var(--pe-ink-muted)] hover:text-[var(--pe-ink)] font-medium'
                        }`}
                      >
                        {getAreaLabel(a, locale)}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="lane-landmark" className="text-sm font-semibold text-[var(--pe-ink)]">
                  Nearby Landmark <span className="text-status-full">*</span>
                </label>
                <input
                  id="lane-landmark"
                  type="text"
                  required
                  maxLength={120}
                  value={landmark}
                  onChange={(e) => {
                    setLandmark(e.target.value);
                    if (error) setError('');
                  }}
                  placeholder="e.g. Behind Variety Square bus stop"
                  className="h-11 glass-input rounded-xl px-3.5 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="flex flex-col gap-1.5">
                  <span className="text-sm font-semibold text-[var(--pe-ink)]">Parking Schedule</span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {RULES.map((item) => {
                      const active = rule === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setRule(item.id)}
                          className={`flex flex-col items-center justify-center rounded-xl border px-2 py-2.5 text-center transition-colors ${
                            active
                              ? 'bg-[var(--pe-cta-bg)] text-[var(--pe-cta-ink)] border-transparent shadow-sm'
                              : 'border-[var(--pe-border-strong)] text-[var(--pe-ink)] hover:bg-[var(--pe-surface-muted)]'
                          }`}
                        >
                          <span className="text-xs font-semibold">{item.label}</span>
                          <span className={`text-[10px] mt-0.5 ${active ? 'opacity-80' : 'text-[var(--pe-ink-muted)]'}`}>
                            {item.desc}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-col gap-1.5">
                  <span className="text-sm font-semibold text-[var(--pe-ink)]">{t('admin.feeType')}</span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {FEE_TYPES.map((item) => {
                      const active = feeType === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setFeeType(item.id)}
                          className={`flex flex-col items-center justify-center rounded-xl border px-2 py-2.5 text-center transition-colors ${
                            active
                              ? 'bg-[var(--pe-cta-bg)] text-[var(--pe-cta-ink)] border-transparent shadow-sm'
                              : 'border-[var(--pe-border-strong)] text-[var(--pe-ink)] hover:bg-[var(--pe-surface-muted)]'
                          }`}
                        >
                          <span className="text-xs font-semibold">{item.label}</span>
                          <span className={`text-[10px] mt-0.5 ${active ? 'opacity-80' : 'text-[var(--pe-ink-muted)]'}`}>
                            {item.desc}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-3 items-end">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="lane-fee-note" className="text-sm font-semibold text-[var(--pe-ink)]">
                    {t('admin.feeNote')}{' '}
                    <span className="text-xs font-normal text-[var(--pe-ink-muted)]">(optional)</span>
                  </label>
                  <input
                    id="lane-fee-note"
                    type="text"
                    maxLength={160}
                    value={feeNote}
                    onChange={(e) => setFeeNote(e.target.value)}
                    placeholder={feeType === 'free' ? 'e.g. Check NMC sign on site' : 'e.g. Standard municipal tariff'}
                    className="h-11 glass-input rounded-xl px-3.5 text-sm"
                  />
                </div>

                <label
                  className="h-11 inline-flex items-center justify-center gap-2 px-4 rounded-xl border cursor-pointer select-none text-sm font-semibold transition-colors"
                  style={{
                    borderColor: feeVerified ? 'rgba(16, 185, 129, 0.45)' : 'var(--pe-border-strong)',
                    backgroundColor: feeVerified ? 'rgba(16, 185, 129, 0.12)' : 'transparent',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={feeVerified}
                    onChange={(e) => setFeeVerified(e.target.checked)}
                    className="w-4 h-4 accent-emerald-600 rounded cursor-pointer"
                  />
                  <span className={feeVerified ? 'text-emerald-800 dark:text-emerald-200' : 'text-[var(--pe-ink)]'}>
                    Fee verified
                  </span>
                </label>
              </div>
            </div>
          )}

          {/* STEP 2: Capacity & Interactive Map Pin Picker */}
          {step === 2 && (
            <div className="flex flex-col gap-4">
              <div className="grid grid-cols-3 gap-3">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="lane-cap-2w" className="text-xs sm:text-sm font-semibold text-[var(--pe-ink)] inline-flex items-center gap-1.5">
                    <Bike className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                    2W Spots
                  </label>
                  <input
                    id="lane-cap-2w"
                    type="number"
                    min={0}
                    max={500}
                    value={capacity2W}
                    onChange={(e) => setCapacity2W(e.target.value)}
                    className="h-11 glass-input rounded-xl px-3 text-sm font-mono tabular-nums"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="lane-cap-4w" className="text-xs sm:text-sm font-semibold text-[var(--pe-ink)] inline-flex items-center gap-1.5">
                    <Car className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                    4W Spots
                  </label>
                  <input
                    id="lane-cap-4w"
                    type="number"
                    min={0}
                    max={500}
                    value={capacity4W}
                    onChange={(e) => setCapacity4W(e.target.value)}
                    className="h-11 glass-input rounded-xl px-3 text-sm font-mono tabular-nums"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="lane-walk" className="text-xs sm:text-sm font-semibold text-[var(--pe-ink)]">
                    Walk (min)
                  </label>
                  <input
                    id="lane-walk"
                    type="number"
                    min={0}
                    max={60}
                    value={walkMinutes}
                    onChange={(e) => setWalkMinutes(e.target.value)}
                    className="h-11 glass-input rounded-xl px-3 text-sm font-mono tabular-nums"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-[var(--pe-ink)] inline-flex items-center gap-1.5">
                    <MapPin className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                    Click map to place lane pin
                  </span>
                  <button
                    type="button"
                    onClick={() => setCenter(AREA_CENTERS[area].center)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-[var(--pe-border-strong)] text-xs font-medium text-[var(--pe-ink-muted)] hover:text-[var(--pe-ink)]"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                    Reset to {area} center
                  </button>
                </div>

                <div className="h-[220px] w-full rounded-2xl overflow-hidden border border-[var(--pe-border-strong)]">
                  <MapContainer
                    center={center}
                    zoom={16}
                    className="h-full w-full"
                    scrollWheelZoom
                  >
                    <TileLayer
                      attribution='&copy; OpenStreetMap'
                      url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                    />
                    <PickerMapController center={center} />
                    <PickerClickHandler onPick={(lat, lng) => setCenter([lat, lng])} />
                    <Polyline
                      positions={previewSegment}
                      pathOptions={{ color: '#059669', weight: 6, opacity: 0.9, lineCap: 'round' }}
                    />
                    <Marker
                      position={center}
                      icon={pinIcon}
                      draggable
                      eventHandlers={{
                        dragend(e) {
                          const ll = (e.target as L.Marker).getLatLng();
                          setCenter([Number(ll.lat.toFixed(6)), Number(ll.lng.toFixed(6))]);
                        },
                      }}
                    />
                  </MapContainer>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="flex flex-col gap-1">
                    <label htmlFor="lane-lat" className="text-xs font-medium text-[var(--pe-ink-muted)] inline-flex items-center gap-1">
                      <LocateFixed className="w-3 h-3" aria-hidden="true" />
                      Latitude
                    </label>
                    <input
                      id="lane-lat"
                      type="number"
                      step="0.00001"
                      value={center[0]}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v)) setCenter([v, center[1]]);
                      }}
                      className="h-9 glass-input rounded-lg px-2.5 text-xs font-mono tabular-nums"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label htmlFor="lane-lng" className="text-xs font-medium text-[var(--pe-ink-muted)]">
                      Longitude
                    </label>
                    <input
                      id="lane-lng"
                      type="number"
                      step="0.00001"
                      value={center[1]}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v)) setCenter([center[0], v]);
                      }}
                      className="h-9 glass-input rounded-lg px-2.5 text-xs font-mono tabular-nums"
                    />
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="lane-street-view" className="text-xs sm:text-sm font-semibold text-[var(--pe-ink)]">
                  Street View URL <span className="text-xs font-normal text-[var(--pe-ink-muted)]">(optional)</span>
                </label>
                <input
                  id="lane-street-view"
                  type="url"
                  maxLength={400}
                  value={streetViewUrl}
                  onChange={(e) => setStreetViewUrl(e.target.value)}
                  placeholder="https://maps.google.com/..."
                  className="h-10 glass-input rounded-xl px-3.5 text-sm"
                />
              </div>
            </div>
          )}

          {/* STEP 3: Review & Initial Status */}
          {step === 3 && (
            <div className="flex flex-col gap-4">
              <div className="rounded-2xl border border-[var(--pe-border-strong)] bg-[var(--pe-surface-muted)]/60 p-4 flex flex-col gap-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-title-md text-[var(--pe-ink)]">{name.trim()}</p>
                    <p className="text-xs text-[var(--pe-ink-muted)]">
                      {getAreaLabel(area, locale)} · {landmark.trim()}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-500/15 text-emerald-800 dark:text-emerald-200 border border-emerald-500/25 capitalize">
                      {feeType}
                    </span>
                    <span className="px-2.5 py-1 rounded-full text-xs font-semibold border border-[var(--pe-border-strong)] text-[var(--pe-ink)]">
                      {RULES.find((r) => r.id === rule)?.label}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[var(--pe-border)] text-center">
                  <div>
                    <p className="text-[11px] text-[var(--pe-ink-muted)]">2W / 4W</p>
                    <p className="font-mono text-sm font-bold text-[var(--pe-ink)] tabular-nums">
                      {cap2WNum} / {cap4WNum}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-[var(--pe-ink-muted)]">Walk time</p>
                    <p className="font-mono text-sm font-bold text-[var(--pe-ink)] tabular-nums">
                      {walkNum} min
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-[var(--pe-ink-muted)]">Fee status</p>
                    <p className="text-sm font-bold text-[var(--pe-ink)]">
                      {feeVerified ? 'Verified' : 'Unverified'}
                    </p>
                  </div>
                </div>

                <p className="font-mono text-[11px] text-[var(--pe-ink-muted)]">
                  Pin: {center[0].toFixed(5)}, {center[1].toFixed(5)}
                  {feeNote.trim() ? ` · Note: ${feeNote.trim()}` : ''}
                </p>
              </div>

              <div className="flex flex-col gap-2">
                <span className="text-sm font-semibold text-[var(--pe-ink)]">Initial Occupancy Status</span>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(
                    [
                      { id: 'ESTIMATE', label: 'Estimate', sub: 'Time-of-day' },
                      { id: 'EMPTY', label: 'Empty', sub: 'Plenty open' },
                      { id: 'HALF', label: 'Half Full', sub: 'Filling up' },
                      { id: 'FULL', label: 'Full', sub: 'No spots' },
                    ] as const
                  ).map((opt) => {
                    const active = statusMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setStatusMode(opt.id)}
                        className={`flex flex-col items-center justify-center rounded-xl border px-3 py-2.5 transition-colors ${
                          active
                            ? 'bg-[var(--pe-cta-bg)] text-[var(--pe-cta-ink)] border-transparent shadow-sm'
                            : 'border-[var(--pe-border-strong)] text-[var(--pe-ink)] hover:bg-[var(--pe-surface-muted)]'
                        }`}
                      >
                        <span className="text-xs font-semibold">{opt.label}</span>
                        <span className={`text-[10px] mt-0.5 ${active ? 'opacity-80' : 'text-[var(--pe-ink-muted)]'}`}>
                          {opt.sub}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          </div>

          {error && (
            <p
              role="alert"
              className="shrink-0 rounded-xl bg-status-full-container text-on-status-full-container border border-[#fecaca] px-3.5 py-2.5 text-sm font-medium"
            >
              {error}
            </p>
          )}

          {/* Pinned Footer Navigation */}
          <div className="shrink-0 flex items-center justify-between gap-3 pt-3 border-t border-[var(--pe-border)]">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setError('');
                if (step === 1) {
                  onClose();
                } else {
                  setStep((prev) => (prev === 3 ? 2 : 1));
                }
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full border border-[var(--pe-border-strong)] text-sm font-semibold text-[var(--pe-ink)] hover:bg-[var(--pe-surface-muted)] transition-colors disabled:opacity-50"
            >
              {step === 1 ? (
                <span>{t('common.cancel')}</span>
              ) : (
                <>
                  <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                  <span>{t('common.back')}</span>
                </>
              )}
            </button>

            {step < 3 ? (
              <button
                type="button"
                onClick={goNext}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-[var(--pe-cta-bg)] text-[var(--pe-cta-ink)] text-sm font-semibold shadow-sm hover:opacity-90 transition-opacity"
              >
                <span>{t('common.next')}</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold shadow-sm transition-colors disabled:opacity-50"
              >
                <Check className="w-4 h-4" aria-hidden="true" />
                <span>{busy ? 'Creating...' : 'Create Lane'}</span>
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
