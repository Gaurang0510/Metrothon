import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Ban,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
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
import { CaptainQrScanner } from '../components/CaptainQrScanner';
import { BookingStatusBadge } from '../components/BookingStatusBadge';
import { EmptyState } from '../components/ui/EmptyState';
import { PanelSkeleton } from '../components/ui/Skeleton';
import { CaptainLoginPage } from './CaptainLoginPage';
import './CaptainPage.css';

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

function getAutoLaneStatus(openSpots: number): CaptainReportStatus {
  if (openSpots >= 6) return 'EMPTY';
  if (openSpots >= 1) return 'HALF';
  return 'FULL';
}

function getRecordTypeMeta(recordType: ParkingRecord['recordType']): {
  label: string;
  badgeClass: string;
} {
  switch (recordType) {
    case 'REPORT':
      return { label: 'Status Report', badgeClass: 'captain-type-report' };
    case 'CHECKIN':
      return { label: 'Check-In', badgeClass: 'captain-type-checkin' };
    case 'CHECKOUT':
      return { label: 'Check-Out', badgeClass: 'captain-type-checkout' };
    case 'AUTO_EXPIRE':
      return { label: 'Auto-Expired', badgeClass: 'captain-type-expire' };
    default:
      return { label: recordType, badgeClass: 'captain-type-checkout' };
  }
}

function getStatusPillClass(status: CaptainReportStatus): string {
  if (status === 'EMPTY') return 'captain-status-pill captain-status-empty';
  if (status === 'HALF') return 'captain-status-pill captain-status-half';
  return 'captain-status-pill captain-status-full';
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
    fetchParkingRecords,
  } = useGullyPass();
  const { t, locale } = useI18n();
  const { maybeAutoOpen, openTour } = useOnboarding();

  const [activeTab, setActiveTab] = useState<'QR' | 'STATUS' | 'BOOKINGS'>('QR');
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [justSent, setJustSent] = useState(false);
  const [records, setRecords] = useState<ParkingRecord[]>([]);
  const [retentionDays, setRetentionDays] = useState(7);
  const [laneBookings, setLaneBookings] = useState<BookingSummary[]>([]);
  const [bookingsBusy, setBookingsBusy] = useState(false);

  const lastAutoSyncKeyRef = useRef<string | null>(null);
  const autoSyncInFlightRef = useRef(false);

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

  const openSpots = useMemo(() => {
    if (!assignedLane || !assignedLane.isLegalToday) return 0;
    return Math.max(0, assignedLane.totalCapacity - assignedLane.totalActive);
  }, [assignedLane]);

  const autoStatus = useMemo(() => getAutoLaneStatus(openSpots), [openSpots]);

  useEffect(() => {
    if (compact || !captain || !assignedLane || autoSyncInFlightRef.current) return;
    const syncKey = `${assignedLane.id}:${openSpots}`;
    if (lastAutoSyncKeyRef.current === syncKey) return;
    lastAutoSyncKeyRef.current = syncKey;
    if (assignedLane.captainStatus === autoStatus) return;

    autoSyncInFlightRef.current = true;
    void reportStatus(assignedLane.id, autoStatus).finally(() => {
      autoSyncInFlightRef.current = false;
    });
  }, [compact, captain, assignedLane, openSpots, autoStatus, reportStatus]);

  const handleReport = async (status: CaptainReportStatus) => {
    if (!assignedLane || !captain) return;
    lastAutoSyncKeyRef.current = `${assignedLane.id}:${openSpots}`;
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
  const incoming = (assignedLane.enRoute2W ?? 0) + (assignedLane.enRoute4W ?? 0);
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
          <div className="captain-identity-avatar">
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
            className="captain-availability-track"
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
                  className={`captain-availability-btn ${active ? 'is-active' : ''}`}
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
              className="captain-btn-secondary py-1.5 px-3"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#087f5b]" aria-hidden="true" />
              <span>Guide</span>
            </button>
          )}

          <button
            type="button"
            onClick={logoutCaptain}
            className="captain-btn-secondary py-1.5 px-3 hover:text-[#991b1b] hover:border-[#fecaca]"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('common.signOut')}</span>
          </button>
        </div>
      </div>

      {/* Assigned Lane Banner (strictly locked to Captain's assigned lane) */}
      <section className="captain-panel-card sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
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
            <span className="glass-pill inline-flex items-center px-3 py-1 rounded-full text-[var(--pe-ink)] text-label-sm font-semibold tabular-nums">
              {t(incoming === 1 ? 'intent.captainOne' : 'intent.captain', { count: incoming })}
            </span>
            <p
              role="status"
              className={`text-label-md rounded-full px-3.5 py-1 tabular-nums border border-transparent ${currentMeta.containerClass}`}
            >
              {justSent
                ? `${t(currentMeta.labelKey)} • ✓`
                : `${t(currentMeta.labelKey)} • ${formatReportAge(assignedLane.minutesSinceUpdate, t)}`}
            </p>
          </div>
        </div>
      </section>

      {/* Workspace Tabs (horizontally scrollable on small phones) */}
      {!compact && (
        <div className="captain-tabs-track no-scrollbar w-full sm:w-auto sm:self-start">
          <button
            type="button"
            onClick={() => setActiveTab('QR')}
            className={`captain-tab-btn ${activeTab === 'QR' ? 'is-active' : ''}`}
          >
            <QrCode className="w-4 h-4" aria-hidden="true" />
            <span>{t('captain.qrScanner')}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('STATUS')}
            className={`captain-tab-btn ${activeTab === 'STATUS' ? 'is-active' : ''}`}
          >
            <Radio className="w-4 h-4" aria-hidden="true" />
            <span>{t('captain.consoleTab')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('BOOKINGS');
              loadLaneBookings();
            }}
            className={`captain-tab-btn ${activeTab === 'BOOKINGS' ? 'is-active' : ''}`}
          >
            <CalendarClock className="w-4 h-4" aria-hidden="true" />
            <span>{t('captain.bookingsTab')}</span>
            <span className="captain-tab-count">{laneBookings.length}</span>
          </button>
        </div>
      )}

      {/* TAB 1 (Default): QR Scanner & Verification */}
      {!compact && activeTab === 'QR' && (
        <CaptainQrScanner onVerifiedChange={loadLaneBookings} />
      )}

      {/* TAB 2: 1-Tap Lane Status + 7d Records */}
      {(compact || activeTab === 'STATUS') && (
        <>
          <section className="captain-panel-card" aria-label="1-tap lane occupancy reporter">
            <div className="captain-panel-header">
              <div className="flex flex-wrap items-center gap-2.5">
                <p className="text-title-lg text-light-on-surface">{t('captain.tapStatus')}</p>
                {!compact && (
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-label-sm tabular-nums ${BUTTON_META[autoStatus].containerClass}`}
                  >
                    <span
                      className={`w-2 h-2 rounded-full ${
                        autoStatus === 'EMPTY'
                          ? 'bg-status-free'
                          : autoStatus === 'HALF'
                            ? 'bg-status-filling'
                            : 'bg-status-full'
                      }`}
                      aria-hidden="true"
                    />
                    <span>
                      Auto · {openSpots} {openSpots === 1 ? 'spot' : 'spots'} open
                    </span>
                  </span>
                )}
              </div>
              {!compact && (
                <button
                  type="button"
                  onClick={() => setNoteOpen((p) => !p)}
                  className="captain-btn-secondary py-1.5 px-3"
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
                className="w-full glass-input rounded-xl px-3.5 py-2.5 text-body-md"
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

          {/* 7-Day Parking Records History */}
          {!compact && (
            <section className="captain-records-card">
              <div className="captain-records-header">
                <div className="captain-records-title-group">
                  <div className="captain-records-icon-box">
                    <ClipboardList className="w-[18px] h-[18px]" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-title-md text-light-on-surface">
                      {t('captain.recordsTitle', { days: retentionDays })}
                    </h2>
                    <p className="text-label-sm text-light-on-surface-variant">
                      {t('captain.autoDeleted')}
                    </p>
                  </div>
                </div>
                <div className="captain-records-meta">
                  <span className="captain-records-retention-pill">
                    Showing {Math.min(15, records.length)} of {records.length}
                  </span>
                  <span className="captain-records-count-pill">
                    {records.length} {records.length === 1 ? 'record' : 'records'}
                  </span>
                </div>
              </div>

              {records.length === 0 ? (
                <EmptyState
                  icon={<Clock className="w-5 h-5" aria-hidden="true" />}
                  title="No lane records yet"
                  description="Your status updates and driver check-ins from the last 7 days will appear here."
                />
              ) : (
                <div className="captain-records-table-shell">
                  <table className="captain-records-table">
                    <thead>
                      <tr>
                        <th>Date &amp; Time</th>
                        <th>Type</th>
                        <th>Lane</th>
                        <th>Detail</th>
                        <th>By</th>
                      </tr>
                    </thead>
                    <tbody>
                      {records.slice(0, 15).map((rec) => {
                        const typeMeta = getRecordTypeMeta(rec.recordType);
                        const actor = rec.captainName ?? 'Driver';
                        const isCaptainActor = Boolean(rec.captainName);
                        return (
                          <tr key={rec.id}>
                            <td className="captain-records-time">
                              {formatRecordDate(rec.createdAt)}
                            </td>
                            <td>
                              <span className={`captain-type-badge ${typeMeta.badgeClass}`}>
                                <span className="captain-type-dot" aria-hidden="true" />
                                <span>{typeMeta.label}</span>
                              </span>
                            </td>
                            <td className="captain-records-lane">{rec.laneName}</td>
                            <td>
                              <div className="captain-records-detail-cell">
                                {rec.status ? (
                                  <span className={getStatusPillClass(rec.status)}>
                                    {rec.status === 'HALF' ? 'HALF FULL' : rec.status}
                                  </span>
                                ) : rec.vehicleType ? (
                                  <span className="captain-vehicle-pill">{rec.vehicleType}</span>
                                ) : (
                                  <span className="text-label-sm text-light-on-surface-variant">—</span>
                                )}
                                {rec.note && (
                                  <span className="captain-records-note" title={rec.note}>
                                    {rec.note}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td>
                              <span className="captain-actor-chip">
                                <span
                                  className={`captain-actor-avatar ${isCaptainActor ? 'is-captain' : ''}`}
                                  aria-hidden="true"
                                >
                                  {actor.charAt(0).toUpperCase()}
                                </span>
                                <span>{actor}</span>
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
        </>
      )}

      {/* TAB 3: Assigned Lane Bookings */}
      {!compact && activeTab === 'BOOKINGS' && (
        <section className="captain-panel-card">
          <div className="captain-panel-header">
            <div className="captain-records-title-group">
              <div className="captain-records-icon-box">
                <CalendarClock className="w-[18px] h-[18px]" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h2 className="text-title-md text-light-on-surface">
                  {t('captain.bookingsTab')} · {assignedLane.name}
                </h2>
                <p className="text-label-sm text-light-on-surface-variant">
                  {t('captain.laneRestricted')}
                </p>
              </div>
            </div>
            <div className="captain-records-meta">
              <span className="captain-records-count-pill">
                {bookingsBusy
                  ? '...'
                  : `${laneBookings.length} ${laneBookings.length === 1 ? 'booking' : 'bookings'}`}
              </span>
            </div>
          </div>

          {laneBookings.length === 0 ? (
            <EmptyState
              icon={<CalendarClock className="w-5 h-5" aria-hidden="true" />}
              title={`No bookings for ${assignedLane.name}`}
              description="Driver reservations assigned to your lane will appear here automatically."
            />
          ) : (
            <div className="captain-records-table-shell">
              <table className="captain-records-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Vehicle / Driver</th>
                    <th>Window</th>
                    <th>Status</th>
                    <th className="text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {laneBookings.map((bkg) => (
                    <tr key={bkg.id}>
                      <td>
                        <span className="captain-booking-id">{bkg.id}</span>
                      </td>
                      <td>
                        <div className="captain-booking-vehicle">
                          <span>{bkg.vehicleReg}</span>
                          <span className="captain-vehicle-pill">{bkg.vehicleType}</span>
                        </div>
                        <p className="captain-booking-driver flex items-center gap-1.5">
                          <span>{bkg.driverName}</span>
                          <span>·</span>
                          <span>{t('booking.demoPayment')}</span>
                          <span className="captain-booking-amount">₹{bkg.amountInr}</span>
                        </p>
                      </td>
                      <td className="captain-records-time">
                        {formatRecordDate(bkg.startTime)} → {formatRecordDate(bkg.endTime)}
                      </td>
                      <td>
                        <BookingStatusBadge status={bkg.status} />
                      </td>
                      <td className="text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {bkg.status === 'APPROVED' && (
                            <button
                              type="button"
                              onClick={async () => {
                                await startCaptainParking(bkg.id);
                                loadLaneBookings();
                              }}
                              className="captain-action-btn captain-action-start"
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
                              className="captain-action-btn captain-action-complete"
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
            </div>
          )}
        </section>
      )}
    </div>
  );
}
