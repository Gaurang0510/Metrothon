import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Award,
  Ban,
  CalendarClock,
  CheckCircle2,
  Clock,
  IdCard,
  Lock,
  LogOut,
  MessageSquarePlus,
  QrCode,
  Radio,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  BookingSummary,
  CaptainAvailability,
  CaptainReportStatus,
  ParkingRecord,
} from '../../../shared/types';
import { useGullyPass } from '../context/GullyPassContext';
import { useOnboarding } from '../context/OnboardingContext';
import { useI18n } from '../i18n';
import { formatReportAge } from '../lib/formatAge';
import { getAreaLabel, getLaneName } from '../i18n/locations';
import { ClaimRewardModal } from '../components/ClaimRewardModal';
import { CaptainQrScanner } from '../components/CaptainQrScanner';
import { BookingStatusBadge } from '../components/BookingStatusBadge';
import { EmptyState } from '../components/ui/EmptyState';
import { PanelSkeleton } from '../components/ui/Skeleton';
import { CaptainLoginPage } from './CaptainLoginPage';

const BUTTON_META: Record<
  CaptainReportStatus,
  {
    labelKey: 'captain.empty' | 'captain.half' | 'captain.full';
    subKey: 'captain.emptySub' | 'captain.halfSub' | 'captain.fullSub';
    bgClass: string;
    containerClass: string;
    focusClass: string;
    shortcut: string;
  }
> = {
  EMPTY: {
    labelKey: 'captain.empty',
    subKey: 'captain.emptySub',
    bgClass: 'bg-status-free text-on-status-free',
    containerClass: 'text-on-status-free-container bg-status-free-container',
    focusClass: 'focus-visible:outline-light-primary',
    shortcut: '1',
  },
  HALF: {
    labelKey: 'captain.half',
    subKey: 'captain.halfSub',
    bgClass: 'bg-status-filling text-on-status-filling',
    containerClass: 'text-on-status-filling-container bg-status-filling-container',
    focusClass: 'focus-visible:outline-status-filling',
    shortcut: '2',
  },
  FULL: {
    labelKey: 'captain.full',
    subKey: 'captain.fullSub',
    bgClass: 'bg-status-full text-on-status-full',
    containerClass: 'text-on-status-full-container bg-status-full-container',
    focusClass: 'focus-visible:outline-status-full',
    shortcut: '3',
  },
};

function toDevanagariDigits(value: number | string): string {
  const map: Record<string, string> = {
    '0': '०',
    '1': '१',
    '2': '२',
    '3': '३',
    '4': '४',
    '5': '५',
    '6': '६',
    '7': '७',
    '8': '८',
    '9': '९',
  };
  return String(value).replace(/[0-9]/g, (d) => map[d] ?? d);
}

function formatRecordDate(ts: number): string {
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

export function CaptainPage({ compact = false }: { compact?: boolean }) {
  const {
    state,
    captain,
    demoConfig,
    loginDemoCaptain,
    logoutCaptain,
    setCaptainAvailability,
    fetchCaptainBookings,
    startCaptainParking,
    completeBooking,
    reportStatus,
    claimReward,
    fetchParkingRecords,
  } = useGullyPass();
  const { t, locale } = useI18n();
  const { maybeAutoOpen, openTour } = useOnboarding();

  const [activeTab, setActiveTab] = useState<'STATUS' | 'QR' | 'BOOKINGS'>('STATUS');
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [justSent, setJustSent] = useState(false);
  const [claimOpen, setClaimOpen] = useState(false);
  const [records, setRecords] = useState<ParkingRecord[]>([]);
  const [retentionDays, setRetentionDays] = useState(7);
  const [laneBookings, setLaneBookings] = useState<BookingSummary[]>([]);
  const [bookingsBusy, setBookingsBusy] = useState(false);

  const loadLaneBookings = useCallback(async () => {
    if (!captain || compact) return;
    setBookingsBusy(true);
    const items = await fetchCaptainBookings();
    setLaneBookings(items);
    setBookingsBusy(false);
  }, [captain, compact, fetchCaptainBookings]);

  useEffect(() => {
    if (!captain || compact) return;
    let cancelled = false;
    fetchParkingRecords().then((res) => {
      if (!cancelled) {
        setRecords(res.records);
        setRetentionDays(res.retentionDays);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [captain, compact, fetchParkingRecords, state?.events.length]);

  useEffect(() => {
    if (!captain || compact) return;
    maybeAutoOpen('captain');
  }, [captain, compact, maybeAutoOpen]);

  useEffect(() => {
    if (!captain || compact) return;
    loadLaneBookings();
  }, [captain, compact, loadLaneBookings, state?.events.length]);

  const assignedLane = useMemo(() => {
    if (!state || !captain) return null;
    return state.lanes.find((l) => l.id === captain.assignedLaneId) ?? state.lanes[0];
  }, [state, captain]);

  const handleReport = async (status: CaptainReportStatus) => {
    if (!assignedLane || !captain) return;
    const trimmed = noteDraft.trim();
    const ok = await reportStatus(assignedLane.id, status, trimmed || undefined);
    if (ok) {
      setJustSent(true);
      if (trimmed) {
        setNoteDraft('');
        setNoteOpen(false);
      }
    }
  };

  useEffect(() => {
    if (compact || !captain || activeTab !== 'STATUS') return;
    function handleKey(e: KeyboardEvent) {
      if (claimOpen) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) return;
      if (e.key === '1') handleReport('EMPTY');
      else if (e.key === '2') handleReport('HALF');
      else if (e.key === '3') handleReport('FULL');
    }
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  });

  if (!captain) {
    if (compact) {
      return (
        <div className="flex flex-col gap-3">
          <div className="rounded-lg border border-amber-500/40 bg-amber-500/15 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
            <span className="text-label-sm font-bold text-amber-900 dark:text-amber-100">
              {t('demo.onlyBanner')}
            </span>
            <button
              type="button"
              disabled={!demoConfig.demoCaptainAvailable}
              onClick={() => void loginDemoCaptain()}
              className="min-h-[44px] px-3.5 py-2 rounded-sm bg-light-primary text-white text-label-sm font-semibold disabled:opacity-45 disabled:cursor-not-allowed"
            >
              {t('demo.captainBtn')}
            </button>
            {!demoConfig.demoCaptainAvailable && (
              <p className="w-full text-label-sm text-light-on-surface-variant">
                {t('demo.captainDisabled')}
              </p>
            )}
          </div>
          <CaptainLoginPage compact={compact} />
        </div>
      );
    }
    return <CaptainLoginPage compact={compact} />;
  }

  if (!state || !assignedLane) {
    return (
      <div className="max-w-5xl mx-auto px-4 py-8 flex flex-col gap-4">
        <PanelSkeleton height="h-28" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <PanelSkeleton height="h-44" />
          <PanelSkeleton height="h-44" />
          <PanelSkeleton height="h-44" />
        </div>
      </div>
    );
  }

  const currentMeta = BUTTON_META[assignedLane.captainStatus];
  const isUnlocked = state.weeklyUpdateCount >= state.weeklyTarget;
  const progressPct = Math.min(100, Math.round((state.weeklyUpdateCount / state.weeklyTarget) * 100));
  const latestClaim = state.claims.length > 0 ? state.claims[0] : null;
  const countDev = toDevanagariDigits(state.weeklyUpdateCount);
  const amtDev = toDevanagariDigits(state.rewardAmount);
  const laneDisplayName = getLaneName(assignedLane, locale);

  const availabilityOptions: { id: CaptainAvailability; label: string; dot: string }[] = [
    { id: 'ON_DUTY', label: t('captain.onDuty'), dot: 'bg-status-free' },
    { id: 'ON_BREAK', label: t('captain.onBreak'), dot: 'bg-status-filling' },
    { id: 'OFF_DUTY', label: t('captain.offDuty'), dot: 'bg-slate-400' },
  ];

  return (
    <div
      className={
        compact
          ? 'flex flex-col gap-4'
          : 'max-w-5xl w-full mx-auto px-4 sm:px-6 py-6 flex flex-col gap-6'
      }
    >
      {/* Captain Identity, Availability & Sign Out */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-md bg-light-secondary text-light-on-secondary flex items-center justify-center shrink-0">
            <IdCard className="w-[22px] h-[22px]" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h1 className="text-title-lg text-light-on-surface truncate">{captain.fullName}</h1>
            <p className="text-label-sm text-light-on-surface-variant truncate">
              {captain.badgeId} · {captain.shift} · {captain.mobile}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="flex items-center p-0.5 rounded-sm bg-light-surface-container-low border border-light-outline-variant"
            role="group"
            aria-label="Captain availability"
          >
            {availabilityOptions.map((opt) => {
              const active = captain.availabilityStatus === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setCaptainAvailability(opt.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-sm text-label-sm whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-light-surface-container-lowest text-light-on-surface shadow-xs'
                      : 'text-light-on-surface-variant hover:text-light-on-surface'
                  }`}
                >
                  <span className={`w-2 h-2 rounded-full ${opt.dot}`} aria-hidden="true" />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>

          {!compact && (
            <button
              type="button"
              onClick={() => openTour('captain')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#e5eae7] text-label-sm font-semibold text-[#172b2a] hover:bg-[#f2f6f3] transition-colors whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#087f5b]" aria-hidden="true" />
              <span>Guide</span>
            </button>
          )}

          <button
            type="button"
            onClick={logoutCaptain}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#e5eae7] text-label-sm text-[#172b2a] hover:bg-[#fef2f2] hover:text-[#991b1b] hover:border-[#fecaca] transition-colors whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('common.signOut')}</span>
          </button>
        </div>
      </div>

      {/* Assigned Lane Banner (strictly locked to Captain's assigned lane) */}
      <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-lg p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1 min-w-0">
          <span className="inline-flex items-center gap-1.5 text-label-sm text-light-on-surface-variant">
            <Lock className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('captain.assignedLane')}</span>
          </span>
          <h2 className={`${compact ? 'text-title-lg' : 'text-headline-lg'} text-light-on-surface`}>
            {laneDisplayName}
          </h2>
          <p className="text-label-sm text-light-on-surface-variant">
            {getAreaLabel(assignedLane.area, locale)} · {t('captain.laneRestricted')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center px-3 py-1 rounded-full bg-status-legal-container text-on-status-legal-container text-label-sm">
            {t('nav.dayBadge', { parity: state.effectiveParity })}
          </span>
          <p
            role="status"
            className={`text-label-md rounded-sm px-3 py-1 tabular-nums ${currentMeta.containerClass}`}
          >
            {justSent
              ? `${t(currentMeta.labelKey)} • ✓`
              : `${t(currentMeta.labelKey)} • ${formatReportAge(assignedLane.minutesSinceUpdate, t)}`}
          </p>
        </div>
      </section>

      {/* Workspace Tabs (horizontally scrollable on small phones) */}
      {!compact && (
        <div className="flex flex-nowrap overflow-x-auto no-scrollbar items-center gap-1 p-1 rounded-full glass-inset w-full sm:w-auto sm:self-start">
          <button
            type="button"
            onClick={() => setActiveTab('STATUS')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-sm text-label-md transition-colors whitespace-nowrap ${
              activeTab === 'STATUS'
                ? 'bg-light-surface-container-lowest text-light-on-surface shadow-xs'
                : 'text-light-on-surface-variant hover:text-light-on-surface'
            }`}
          >
            <Radio className="w-4 h-4" aria-hidden="true" />
            <span>{t('captain.consoleTab')}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('QR')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-sm text-label-md transition-colors whitespace-nowrap ${
              activeTab === 'QR'
                ? 'bg-light-surface-container-lowest text-light-on-surface shadow-xs'
                : 'text-light-on-surface-variant hover:text-light-on-surface'
            }`}
          >
            <QrCode className="w-4 h-4" aria-hidden="true" />
            <span>{t('captain.qrScanner')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('BOOKINGS');
              loadLaneBookings();
            }}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-sm text-label-md transition-colors whitespace-nowrap ${
              activeTab === 'BOOKINGS'
                ? 'bg-light-surface-container-lowest text-light-on-surface shadow-xs'
                : 'text-light-on-surface-variant hover:text-light-on-surface'
            }`}
          >
            <CalendarClock className="w-4 h-4" aria-hidden="true" />
            <span>
              {t('captain.bookingsTab')} ({laneBookings.length})
            </span>
          </button>
        </div>
      )}

      {/* TAB 1: 1-Tap Lane Status + Rewards + 7d Records */}
      {(compact || activeTab === 'STATUS') && (
        <>
          <section className="flex flex-col gap-3" aria-label="1-tap lane occupancy reporter">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-title-lg text-light-on-surface">{t('captain.tapStatus')}</p>
              {!compact && (
                <button
                  type="button"
                  onClick={() => setNoteOpen((p) => !p)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-sm text-label-sm text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container-low"
                >
                  {noteOpen ? (
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <MessageSquarePlus className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>{t('captain.addNote')}</span>
                </button>
              )}
            </div>

            {noteOpen && !compact && (
              <input
                type="text"
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
                maxLength={140}
                placeholder="Optional note..."
                className="w-full bg-light-surface-container-lowest border border-light-outline-variant rounded-md px-3.5 py-2.5 text-body-md text-light-on-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-secondary"
              />
            )}

            <div
              className={`grid ${
                compact ? 'grid-cols-1 gap-3' : 'grid-cols-1 md:grid-cols-3 gap-4'
              } items-stretch`}
            >
              {(['EMPTY', 'HALF', 'FULL'] as CaptainReportStatus[]).map((status) => {
                const meta = BUTTON_META[status];
                const isSelected = assignedLane.captainStatus === status;
                return (
                  <button
                    key={status}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => handleReport(status)}
                    className={`${
                      compact
                        ? 'min-h-[96px] p-4 flex-row items-center'
                        : 'min-h-[180px] p-6 flex-col justify-between'
                    } rounded-lg flex gap-4 text-left transition-transform duration-100 ease-out active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 ${
                      meta.bgClass
                    } ${meta.focusClass} ${
                      isSelected
                        ? 'ring-2 ring-light-on-surface ring-offset-2 ring-offset-light-surface'
                        : ''
                    }`}
                  >
                    <div
                      className={compact ? 'shrink-0' : 'w-full flex items-start justify-between'}
                    >
                      {status === 'EMPTY' && (
                        <CheckCircle2
                          className={compact ? 'w-10 h-10' : 'w-12 h-12'}
                          aria-hidden="true"
                        />
                      )}
                      {status === 'HALF' && (
                        <Clock
                          className={compact ? 'w-10 h-10' : 'w-12 h-12'}
                          aria-hidden="true"
                        />
                      )}
                      {status === 'FULL' && (
                        <Ban
                          className={compact ? 'w-10 h-10' : 'w-12 h-12'}
                          aria-hidden="true"
                        />
                      )}
                      {!compact && (
                        <span className="font-mono text-label-sm bg-black/15 px-2 py-0.5 rounded-sm tabular-nums">
                          {isSelected ? t('common.active') : `Key ${meta.shortcut}`}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-col gap-0.5">
                      <span className={compact ? 'text-title-lg' : 'text-headline-lg'}>
                        {t(meta.labelKey)}
                      </span>
                      <span className="text-title-md opacity-95">{t(meta.subKey)}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Reward Tracker Footer Card */}
          <footer className="bg-light-surface-container-lowest border border-light-outline-variant rounded-lg p-5 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Award className="w-[26px] h-[26px] text-status-free shrink-0" aria-hidden="true" />
                <span className="text-title-lg text-light-on-surface tabular-nums">
                  {state.weeklyUpdateCount} / {state.weeklyTarget} • ₹{state.rewardAmount}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                {!compact && locale !== 'en' && (
                  <span className="text-body-md text-light-on-surface-variant">
                    आठवड्याचे {countDev} अपडेट • ₹{amtDev}
                  </span>
                )}
                {isUnlocked && !compact && (
                  <button
                    type="button"
                    onClick={() => setClaimOpen(true)}
                    className="px-3.5 py-1.5 rounded-sm bg-status-free text-on-status-free text-label-sm hover:bg-light-primary transition-colors"
                  >
                    {latestClaim ? t('common.active') : `Claim ₹${state.rewardAmount}`}
                  </button>
                )}
              </div>
            </div>
            <div className="w-full h-3 rounded-full bg-light-surface-container-low overflow-hidden border border-light-outline-variant">
              <div
                className="h-full bg-status-free rounded-full transition-[width] duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </footer>

          {/* 7-Day Parking Records History */}
          {!compact && (
            <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-lg p-5 flex flex-col gap-3 overflow-x-auto">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-light-outline-variant/60">
                <h2 className="text-title-md text-light-on-surface">
                  {t('captain.recordsTitle', { days: retentionDays })}
                </h2>
                <span className="text-label-sm text-light-on-surface-variant">
                  {t('captain.autoDeleted')} · {records.length}
                </span>
              </div>
              {records.length === 0 ? (
                <EmptyState
                  icon={<Clock className="w-5 h-5" aria-hidden="true" />}
                  title="No lane records yet"
                  description="Your status updates and driver check-ins from the last 7 days will appear here."
                />
              ) : (
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-light-outline-variant/60 text-label-sm text-light-on-surface-variant">
                      <th className="py-2 pr-3 font-semibold">Date & Time</th>
                      <th className="py-2 pr-3 font-semibold">Type</th>
                      <th className="py-2 pr-3 font-semibold">Lane</th>
                      <th className="py-2 pr-3 font-semibold">Detail</th>
                      <th className="py-2 font-semibold">By</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-light-outline-variant/40">
                    {records.slice(0, 15).map((rec) => (
                      <tr key={rec.id}>
                        <td className="py-2 pr-3 text-label-sm text-light-on-surface-variant whitespace-nowrap tabular-nums">
                          {formatRecordDate(rec.createdAt)}
                        </td>
                        <td className="py-2 pr-3 text-label-sm text-light-secondary whitespace-nowrap">
                          {rec.recordType}
                        </td>
                        <td className="py-2 pr-3 text-body-md text-light-on-surface whitespace-nowrap">
                          {rec.laneName}
                        </td>
                        <td className="py-2 pr-3 text-label-sm text-light-on-surface whitespace-nowrap">
                          {rec.status ?? rec.vehicleType ?? '—'}
                          {rec.note ? ` · ${rec.note}` : ''}
                        </td>
                        <td className="py-2 text-body-md text-light-on-surface-variant whitespace-nowrap">
                          {rec.captainName ?? 'Driver'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          )}
        </>
      )}

      {/* TAB 2: QR Scanner & Verification */}
      {!compact && activeTab === 'QR' && (
        <CaptainQrScanner onVerifiedChange={loadLaneBookings} />
      )}

      {/* TAB 3: Assigned Lane Bookings */}
      {!compact && activeTab === 'BOOKINGS' && (
        <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-lg p-5 flex flex-col gap-3 overflow-x-auto">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-light-outline-variant/60">
            <div>
              <h2 className="text-title-md text-light-on-surface">
                {t('captain.bookingsTab')} · {assignedLane.name}
              </h2>
              <p className="text-label-sm text-light-on-surface-variant">
                {t('captain.laneRestricted')}
              </p>
            </div>
            <span className="text-label-sm text-light-on-surface-variant tabular-nums">
              {bookingsBusy ? '...' : laneBookings.length}
            </span>
          </div>

          {laneBookings.length === 0 ? (
            <EmptyState
              icon={<CalendarClock className="w-5 h-5" aria-hidden="true" />}
              title={`No bookings for ${assignedLane.name}`}
              description="Driver reservations assigned to your lane will appear here automatically."
            />
          ) : (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-light-outline-variant/60 text-label-sm text-light-on-surface-variant">
                  <th className="py-2 pr-3 font-semibold">ID</th>
                  <th className="py-2 pr-3 font-semibold">Vehicle / Driver</th>
                  <th className="py-2 pr-3 font-semibold">Window</th>
                  <th className="py-2 pr-3 font-semibold">Status</th>
                  <th className="py-2 text-right font-semibold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-light-outline-variant/40">
                {laneBookings.map((bkg) => (
                  <tr key={bkg.id}>
                    <td className="py-2.5 pr-3 font-mono text-label-sm text-light-on-surface whitespace-nowrap">
                      {bkg.id}
                    </td>
                    <td className="py-2.5 pr-3 whitespace-nowrap">
                      <p className="font-mono text-label-sm font-semibold text-light-on-surface">
                        {bkg.vehicleReg} ({bkg.vehicleType})
                      </p>
                      <p className="text-label-sm text-light-on-surface-variant">
                        {bkg.driverName} · {t('booking.demoPayment')} · ₹{bkg.amountInr}
                      </p>
                    </td>
                    <td className="py-2.5 pr-3 text-label-sm text-light-on-surface-variant whitespace-nowrap tabular-nums">
                      {formatRecordDate(bkg.startTime)} → {formatRecordDate(bkg.endTime)}
                    </td>
                    <td className="py-2.5 pr-3 whitespace-nowrap">
                      <BookingStatusBadge status={bkg.status} />
                    </td>
                    <td className="py-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {bkg.status === 'APPROVED' && (
                          <button
                            type="button"
                            onClick={async () => {
                              await startCaptainParking(bkg.id);
                              loadLaneBookings();
                            }}
                            className="px-2.5 py-1 rounded-sm bg-light-secondary text-light-on-secondary text-label-sm hover:opacity-95"
                          >
                            {t('captain.startParking')}
                          </button>
                        )}
                        {(bkg.status === 'APPROVED' || bkg.status === 'ACTIVE') && (
                          <button
                            type="button"
                            onClick={async () => {
                              await completeBooking(bkg.id);
                              loadLaneBookings();
                            }}
                            className="px-2.5 py-1 rounded-sm bg-status-free text-on-status-free text-label-sm hover:bg-light-primary"
                          >
                            {t('captain.completeParking')}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}

      <ClaimRewardModal
        open={claimOpen}
        rewardAmount={state.rewardAmount}
        existingClaim={latestClaim}
        onClose={() => setClaimOpen(false)}
        onSubmitClaim={(phone, operator) => {
          claimReward(phone, operator);
        }}
      />
    </div>
  );
}
