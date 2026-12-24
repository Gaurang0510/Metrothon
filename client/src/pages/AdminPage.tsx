import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  KeyRound,
  Lock,
  LogOut,
  MessageCircle,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  AreaId,
  AuditLogEntry,
  BookingStatus,
  BookingSummary,
  CaptainAvailability,
  CaptainProfile,
  CaptainShift,
  FeeType,
  ParityOverride,
  ParkingRecord,
  TelecomOperator,
  VehicleType,
  WhatsAppResponse,
} from '../../../shared/types';
import { AREA_CENTERS } from '../../../shared/types';
import { useGullyPass } from '../context/GullyPassContext';
import { useOnboarding } from '../context/OnboardingContext';
import { useI18n } from '../i18n';
import { getAreaLabel, getLaneName } from '../i18n/locations';
import { NagpurMap } from '../components/NagpurMap';
import { AdminLanePhotoPanel } from '../components/AdminLanePhotoPanel';
import { AdminPrintableQrs } from '../components/AdminPrintableQrs';
import { BookingStatusBadge } from '../components/BookingStatusBadge';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { EmptyState } from '../components/ui/EmptyState';
import { PanelSkeleton } from '../components/ui/Skeleton';
import { BentoCard, BentoGrid } from '../components/ui/BentoGrid';

const SHIFTS: CaptainShift[] = [
  'Morning (7am-2pm)',
  'Evening (2pm-9pm)',
  'Full Day (8am-8pm)',
];
const OPERATORS: TelecomOperator[] = ['Jio', 'Airtel', 'Vi', 'BSNL'];
const BOOKING_STATUS_FILTERS: ('ALL' | BookingStatus)[] = [
  'ALL',
  'CONFIRMED',
  'AWAITING_VERIFICATION',
  'APPROVED',
  'ACTIVE',
  'COMPLETED',
  'CANCELLED',
  'EXPIRED',
  'REJECTED',
];

function formatEventTime(ts: number): string {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    }).format(new Date(ts));
  } catch {
    return new Date(ts).toLocaleTimeString();
  }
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

export function AdminPage({ compact = false }: { compact?: boolean }) {
  const {
    state,
    adminAuth,
    demoConfig,
    setupAdmin,
    loginAdmin,
    loginDemoAdmin,
    logoutAdmin,
    setParityOverride,
    updateAdminLaneFee,
    checkIn,
    resetDemo,
    sendWhatsAppMock,
    fetchCaptains,
    addAdminCaptain,
    updateAdminCaptain,
    fetchAdminBookings,
    waiveAdminPenalty,
    simulateAdminBookingExpiry,
    fetchAdminAuditLogs,
    fetchParkingRecords,
  } = useGullyPass();
  const { t, locale } = useI18n();
  const { maybeAutoOpen, openTour } = useOnboarding();

  // Admin auth form state
  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [authError, setAuthError] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  // Dashboard state
  const [focusLaneId, setFocusLaneId] = useState<string | null>(null);
  const [waArea, setWaArea] = useState<AreaId>('Sitabuldi');
  const [waVehicle, setWaVehicle] = useState<VehicleType>('2W');
  const [waMessage, setWaMessage] = useState('PARK');
  const [waResponse, setWaResponse] = useState<WhatsAppResponse | null>(null);
  const [waBusy, setWaBusy] = useState(false);

  const [dataTab, setDataTab] = useState<'LANES' | 'CAPTAINS' | 'BOOKINGS' | 'RECORDS' | 'AUDIT'>(
    'LANES'
  );
  const [captains, setCaptains] = useState<CaptainProfile[]>([]);
  const [bookings, setBookings] = useState<BookingSummary[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [records, setRecords] = useState<ParkingRecord[]>([]);
  const [feeDrafts, setFeeDrafts] = useState<Record<string, { feeType: FeeType; feeNote: string; feeVerified: boolean }>>({});
  const [savingFeeId, setSavingFeeId] = useState<string | null>(null);
  const [retentionDays, setRetentionDays] = useState(7);

  // Captain filters & modals
  const [capSearch, setCapSearch] = useState('');
  const [capStatusFilter, setCapStatusFilter] = useState<'ALL' | 'ACTIVE' | 'PENDING' | 'INACTIVE'>('ALL');
  const [capLaneFilter, setCapLaneFilter] = useState('ALL');
  const [addOpen, setAddOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<CaptainProfile | null>(null);
  const [capModalError, setCapModalError] = useState('');
  const [capModalBusy, setCapModalBusy] = useState(false);

  // Add captain form
  const [newName, setNewName] = useState('');
  const [newMobile, setNewMobile] = useState('');
  const [newEmergency, setNewEmergency] = useState('');
  const [newLaneId, setNewLaneId] = useState('variety-square-2');
  const [newShift, setNewShift] = useState<CaptainShift>('Morning (7am-2pm)');
  const [newIdLast4, setNewIdLast4] = useState('');
  const [newAddress, setNewAddress] = useState('');
  const [newOperator, setNewOperator] = useState<TelecomOperator>('Jio');

  // Edit captain form
  const [editName, setEditName] = useState('');
  const [editLaneId, setEditLaneId] = useState('');
  const [editShift, setEditShift] = useState<CaptainShift>('Morning (7am-2pm)');
  const [editAddress, setEditAddress] = useState('');
  const [editOperator, setEditOperator] = useState<TelecomOperator>('Jio');
  const [editAvailability, setEditAvailability] = useState<CaptainAvailability>('ON_DUTY');
  const [editActive, setEditActive] = useState(true);

  // Booking filter & confirmation dialogs
  const [bookingStatusFilter, setBookingStatusFilter] = useState<'ALL' | BookingStatus>('ALL');
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [activationError, setActivationError] = useState('');
  const [deactivateTarget, setDeactivateTarget] = useState<CaptainProfile | null>(null);

  const refreshAdminData = useCallback(async () => {
    if (!adminAuth.authenticated || compact) return;
    const [caps, bkgList, audits, recData] = await Promise.all([
      fetchCaptains(),
      fetchAdminBookings(),
      fetchAdminAuditLogs(),
      fetchParkingRecords(),
    ]);
    setCaptains(caps);
    setBookings(bkgList);
    setAuditLogs(audits);
    setRecords(recData.records);
    setRetentionDays(recData.retentionDays);
  }, [
    adminAuth.authenticated,
    compact,
    fetchCaptains,
    fetchAdminBookings,
    fetchAdminAuditLogs,
    fetchParkingRecords,
  ]);

  useEffect(() => {
    if (!adminAuth.authenticated || compact) return;
    maybeAutoOpen('admin');
  }, [adminAuth.authenticated, compact, maybeAutoOpen]);

  useEffect(() => {
    if (!adminAuth.authenticated || compact) return;
    refreshAdminData();
  }, [adminAuth.authenticated, compact, refreshAdminData, state?.events[0]?.id]);

  const filteredCaptains = useMemo(() => {
    const q = capSearch.trim().toLowerCase();
    return captains.filter((cap) => {
      if (capStatusFilter === 'ACTIVE' && !cap.isActive) return false;
      if (capStatusFilter === 'PENDING' && !cap.approvalPending) return false;
      if (capStatusFilter === 'INACTIVE' && (cap.isActive || cap.approvalPending)) return false;
      if (capLaneFilter !== 'ALL' && cap.assignedLaneId !== capLaneFilter) return false;
      if (!q) return true;
      return (
        cap.fullName.toLowerCase().includes(q) ||
        cap.badgeId.toLowerCase().includes(q) ||
        cap.mobile.toLowerCase().includes(q)
      );
    });
  }, [captains, capSearch, capStatusFilter, capLaneFilter]);

  const filteredBookings = useMemo(() => {
    if (bookingStatusFilter === 'ALL') return bookings;
    return bookings.filter((b) => b.status === bookingStatusFilter);
  }, [bookings, bookingStatusFilter]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    if (!adminAuth.configured) {
      if (passcode.trim().length < 6) {
        setAuthError('Passcode must be at least 6 characters.');
        return;
      }
      if (passcode !== confirmPasscode) {
        setAuthError('Passcodes do not match.');
        return;
      }
      setAuthBusy(true);
      const res = await setupAdmin(passcode);
      setAuthBusy(false);
      if (!res.ok) {
        setAuthError(res.error ?? 'Setup failed.');
        return;
      }
      setPasscode('');
      setConfirmPasscode('');
      return;
    }

    setAuthBusy(true);
    const res = await loginAdmin(passcode);
    setAuthBusy(false);
    if (!res.ok) {
      setAuthError(res.error ?? 'Invalid passcode.');
      return;
    }
    setPasscode('');
  };

  const openEditModal = (cap: CaptainProfile) => {
    setEditTarget(cap);
    setEditName(cap.fullName);
    setEditLaneId(cap.assignedLaneId);
    setEditShift(cap.shift);
    setEditAddress(cap.address);
    setEditOperator(cap.upiOperator);
    setEditAvailability(cap.availabilityStatus);
    setEditActive(cap.isActive);
    setCapModalError('');
  };

  const handleAddCaptain = async (e: React.FormEvent) => {
    e.preventDefault();
    setCapModalError('');
    setCapModalBusy(true);
    const res = await addAdminCaptain({
      fullName: newName.trim(),
      mobile: newMobile.replace(/\D/g, ''),
      emergencyContact: newEmergency.replace(/\D/g, ''),
      assignedLaneId: newLaneId,
      shift: newShift,
      idProofLast4: newIdLast4.replace(/\D/g, ''),
      address: newAddress.trim(),
      upiOperator: newOperator,
    });
    setCapModalBusy(false);
    if (!res.ok) {
      setCapModalError(res.error ?? 'Could not add captain.');
      return;
    }
    setAddOpen(false);
    setNewName('');
    setNewMobile('');
    setNewEmergency('');
    setNewIdLast4('');
    setNewAddress('');
    refreshAdminData();
  };

  const handleEditCaptain = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setCapModalError('');
    setCapModalBusy(true);
    const res = await updateAdminCaptain(editTarget.id, {
      fullName: editName.trim(),
      assignedLaneId: editLaneId,
      shift: editShift,
      address: editAddress.trim(),
      upiOperator: editOperator,
      availabilityStatus: editAvailability,
      isActive: editActive,
    });
    setCapModalBusy(false);
    if (!res.ok) {
      setCapModalError(res.error ?? 'Could not update captain.');
      return;
    }
    setEditTarget(null);
    refreshAdminData();
  };

  const handleToggleActive = async (cap: CaptainProfile) => {
    setActivationError('');
    if (cap.isActive) {
      setDeactivateTarget(cap);
      return;
    }
    const result = await updateAdminCaptain(cap.id, { isActive: true });
    if (!result.ok) {
      setActivationError(result.error ?? t('admin.approvalFailed'));
      return;
    }
    refreshAdminData();
  };

  const handleParity = (override: ParityOverride) => {
    setParityOverride(override);
  };

  const handleTestWhatsApp = async (e: React.FormEvent) => {
    e.preventDefault();
    setWaBusy(true);
    const [lat, lng] = AREA_CENTERS[waArea].center;
    const resp = await sendWhatsAppMock({
      message: waMessage,
      lat,
      lng,
      vehicleType: waVehicle,
    });
    setWaResponse(resp);
    setWaBusy(false);
  };

  if (adminAuth.envManaged && !adminAuth.configured) {
    if (compact) {
      return (
        <div className="bg-light-surface-container-lowest border border-amber-500/40 rounded-lg p-5 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-title-md text-light-on-surface">{t('demo.adminTitle')}</h2>
            <span className="px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-900 dark:text-amber-100 text-label-sm font-semibold">
              {t('demo.onlyBanner')}
            </span>
          </div>
          {demoConfig.demoAdminAvailable ? (
            <>
              <p className="text-label-sm text-light-on-surface-variant">
                {t('demo.adminPasscodeHint')}{' '}
                <code className="px-2 py-0.5 rounded bg-light-surface-container font-mono font-bold text-light-on-surface">
                  {demoConfig.demoAdminPasscode}
                </code>
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={async () => {
                    if (!demoConfig.demoAdminPasscode) return;
                    setAuthError('');
                    setAuthBusy(true);
                    const res = await loginDemoAdmin(demoConfig.demoAdminPasscode);
                    setAuthBusy(false);
                    if (!res.ok) setAuthError(res.error ?? 'Invalid demo passcode.');
                  }}
                  className="ml-2 px-2.5 py-1 rounded bg-[#10b981] text-[#062118] font-semibold text-label-sm"
                >
                  {t('admin.signIn')}
                </button>
              </p>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setAuthError('');
                  setAuthBusy(true);
                  const res = await loginDemoAdmin(passcode);
                  setAuthBusy(false);
                  if (!res.ok) setAuthError(res.error ?? 'Invalid demo passcode.');
                  else setPasscode('');
                }}
                className="flex flex-col gap-2.5"
              >
                <input
                  type="password"
                  required
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  placeholder={t('admin.passcode')}
                  aria-label={t('admin.passcode')}
                  className="min-h-[44px] bg-light-surface-container-low border border-light-outline-variant rounded-sm px-3 py-2 text-body-md text-light-on-surface"
                />
                {authError && (
                  <p role="alert" className="text-label-sm text-status-full">
                    {authError}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={authBusy}
                  className="min-h-[44px] w-full rounded-sm bg-status-legal text-on-status-legal text-label-md font-semibold disabled:opacity-50"
                >
                  {authBusy ? '...' : t('admin.signIn')}
                </button>
              </form>
            </>
          ) : (
            <p className="text-label-sm text-light-on-surface-variant">{t('demo.adminNotConfigured')}</p>
          )}
        </div>
      );
    }
    return (
      <p role="alert" className="max-w-md mx-auto my-8 p-4 rounded-lg bg-status-full-container text-on-status-full-container">
        {t('admin.unavailable')}
      </p>
    );
  }

  // Require Admin Sign-In / First-Run Setup
  if (!adminAuth.authenticated) {
    return (
      <div
        className={
          compact ? 'flex flex-col gap-3' : 'max-w-md mx-auto px-4 sm:px-6 py-12 flex flex-col gap-5'
        }
      >
        <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-lg p-6 flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-md bg-status-legal text-on-status-legal flex items-center justify-center shrink-0">
              {adminAuth.configured ? (
                <Lock className="w-5 h-5" aria-hidden="true" />
              ) : (
                <KeyRound className="w-5 h-5" aria-hidden="true" />
              )}
            </div>
            <div>
              <h1 className="text-title-lg text-light-on-surface leading-tight">
                {adminAuth.configured ? t('admin.loginTitle') : t('admin.setupTitle')}
              </h1>
              <p className="text-label-sm text-light-on-surface-variant">
                {compact && adminAuth.configured
                  ? t('demo.adminConfiguredNote')
                  : adminAuth.configured
                    ? t('admin.loginDesc')
                    : t('admin.setupDesc')}
              </p>
            </div>
          </div>

          <form onSubmit={handleAuthSubmit} className="flex flex-col gap-3.5">
            <div className="flex flex-col gap-1">
              <label htmlFor="admin-passcode" className="text-label-sm text-light-on-surface">
                {t('admin.passcode')}
              </label>
              <input
                id="admin-passcode"
                type="password"
                required
                minLength={adminAuth.configured ? 1 : 6}
                value={passcode}
                onChange={(e) => {
                  setPasscode(e.target.value);
                  if (authError) setAuthError('');
                }}
                placeholder="••••••"
                className="bg-light-surface-container-low border border-light-outline-variant rounded-sm px-3 py-2.5 text-body-md text-light-on-surface"
              />
            </div>

            {!adminAuth.configured && (
              <div className="flex flex-col gap-1">
                <label
                  htmlFor="admin-passcode-confirm"
                  className="text-label-sm text-light-on-surface"
                >
                  {t('common.confirm')} {t('admin.passcode')}
                </label>
                <input
                  id="admin-passcode-confirm"
                  type="password"
                  required
                  minLength={6}
                  value={confirmPasscode}
                  onChange={(e) => {
                    setConfirmPasscode(e.target.value);
                    if (authError) setAuthError('');
                  }}
                  placeholder="••••••"
                  className="bg-light-surface-container-low border border-light-outline-variant rounded-sm px-3 py-2.5 text-body-md text-light-on-surface"
                />
              </div>
            )}

            {authError && (
              <div
                role="alert"
                className="bg-status-full-container border border-[#fecaca] text-on-status-full-container rounded-lg px-3 py-2 text-label-sm"
              >
                {authError}
              </div>
            )}

            <button
              type="submit"
              disabled={authBusy}
              className="w-full py-2.5 rounded-sm bg-status-legal text-on-status-legal text-label-md hover:opacity-95 disabled:opacity-50"
            >
              {authBusy
                ? '...'
                : adminAuth.configured
                  ? t('admin.signIn')
                  : t('admin.saveSetup')}
            </button>
          </form>
        </div>
      </div>
    );
  }

  if (!state) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 flex flex-col gap-5">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <PanelSkeleton height="h-24" />
          <PanelSkeleton height="h-24" />
          <PanelSkeleton height="h-24" />
          <PanelSkeleton height="h-24" />
        </div>
        <PanelSkeleton height="h-[460px]" />
      </div>
    );
  }

  return (
    <div
      className={
        compact
          ? 'flex flex-col gap-4'
          : 'max-w-7xl mx-auto px-4 sm:px-6 py-6 flex flex-col gap-5'
      }
    >
      {/* Header Controls: Global Odd/Even Override + Reset + Sign Out */}
      <section className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1
            className={
              compact
                ? 'text-title-lg text-light-on-surface'
                : 'text-headline-lg text-light-on-surface'
            }
          >
            {t('admin.title')}
          </h1>
          <p className="text-body-md text-light-on-surface-variant">{t('admin.subtitle')}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div
            className="flex items-center p-0.5 rounded-sm bg-light-surface-container-low border border-light-outline-variant"
            role="group"
            aria-label="Global Odd Even override"
          >
            {(['AUTO', 'ODD', 'EVEN'] as ParityOverride[]).map((mode) => {
              const active = state.parityOverride === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  onClick={() => handleParity(mode)}
                  className={`px-3 py-1.5 rounded-sm text-label-sm whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-status-legal text-on-status-legal'
                      : 'text-light-on-surface-variant hover:text-light-on-surface'
                  }`}
                >
                  {mode === 'AUTO' ? `Auto (${state.calendarParity})` : `${mode} DAY`}
                </button>
              );
            })}
          </div>

          {!compact && (
            <>
              <button
                type="button"
                onClick={() => openTour('admin')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#e5eae7] text-label-sm font-semibold text-[#172b2a] hover:bg-[#f2f6f3] transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#087f5b]" aria-hidden="true" />
                <span>Guide</span>
              </button>
              <button
                type="button"
                onClick={() => setResetConfirmOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#e5eae7] text-label-sm font-semibold text-[#172b2a] hover:bg-[#f2f6f3] transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('admin.resetDemo')}</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={logoutAdmin}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm bg-light-surface-container-lowest border border-light-outline-variant text-label-sm text-light-on-surface hover:bg-status-full-container hover:text-on-status-full-container transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('common.signOut')}</span>
          </button>
        </div>
      </section>

      {/* Glass Bento KPI Strip */}
      {compact ? (
        <section className="grid grid-cols-2 gap-3">
          <div className="glass-card rounded-2xl p-4">
            <p className="text-label-sm text-[var(--pe-ink-muted)]">{t('admin.utilization')}</p>
            <p className="font-mono text-2xl font-bold text-[var(--pe-ink)] tabular-nums mt-1">
              {state.kpis.utilizationPercent}%
            </p>
          </div>
          <div className="glass-card rounded-2xl p-4">
            <p className="text-label-sm text-[var(--pe-ink-muted)]">{t('admin.openLegal')}</p>
            <p className="font-mono text-2xl font-bold text-[#10b981] tabular-nums mt-1">
              {state.kpis.legalOpenLanes}/{state.kpis.totalLanes}
            </p>
          </div>
        </section>
      ) : (
        <BentoGrid cols={4}>
          <BentoCard
            span="auto"
            accent="emerald"
            eyebrow={t('admin.utilization')}
            title={`${state.kpis.totalCapacity} legal spots`}
            description="Across Sitabuldi, Dharampeth & Sadar"
            header={
              <p className="font-headline text-3xl font-extrabold text-[var(--pe-ink)] tabular-nums">
                {state.kpis.utilizationPercent}%
              </p>
            }
          />
          <BentoCard
            span="auto"
            accent="neutral"
            eyebrow={t('admin.activeCheckIns')}
            title={t('driver.autoRelease')}
            description="Live passive check-in count"
            header={
              <p className="font-headline text-3xl font-extrabold text-[#10b981] tabular-nums">
                {state.kpis.totalActiveCheckIns}
              </p>
            }
          />
          <BentoCard
            span="auto"
            accent="emerald"
            eyebrow={t('admin.avgConfidence')}
            title="Time-decay weighted"
            description="Freshness × active driver boost"
            header={
              <p className="font-headline text-3xl font-extrabold text-[var(--pe-ink)] tabular-nums">
                {state.kpis.avgConfidence}%
              </p>
            }
          />
          <BentoCard
            span="auto"
            accent="amber"
            eyebrow={t('admin.openLegal')}
            title={`${state.kpis.disabledLanes} ${t('common.closed')} · ${state.kpis.fullLanes} ${t('common.full')}`}
            description={`${state.effectiveParity} Day rule active`}
            header={
              <p className="font-headline text-3xl font-extrabold text-[var(--pe-ink)] tabular-nums">
                {state.kpis.legalOpenLanes}/{state.kpis.totalLanes}
              </p>
            }
          />
        </BentoGrid>
      )}

      {/* Map + Event Log */}
      <div
        className={
          compact ? 'flex flex-col gap-4' : 'grid grid-cols-1 lg:grid-cols-12 gap-5 items-start'
        }
      >
        <div className={compact ? 'w-full' : 'lg:col-span-8 w-full'}>
          <NagpurMap
            lanes={state.lanes}
            focusLaneId={focusLaneId}
            heightClass={compact ? 'h-[280px]' : 'h-[480px]'}
            onCheckIn={(lane, vt) => checkIn(lane.id, vt, `Admin check-in (${vt})`)}
            compact={compact}
          />
        </div>

        <section
          className={`${
            compact ? 'w-full' : 'lg:col-span-4 w-full'
          } bg-light-surface-container-lowest border border-light-outline-variant rounded-lg p-4 flex flex-col gap-3`}
          aria-label={t('admin.liveLog')}
        >
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-light-outline-variant/60">
            <h2 className="text-title-md text-light-on-surface">{t('admin.liveLog')}</h2>
            <span className="text-label-sm text-light-on-surface-variant tabular-nums">
              {state.events.length}
            </span>
          </div>
          <div
            className={`divide-y divide-light-outline-variant/40 overflow-y-auto ${
              compact ? 'max-h-52' : 'max-h-[410px]'
            }`}
          >
            {state.events.slice(0, 20).map((evt) => (
              <div key={evt.id} className="py-2.5 flex flex-col gap-0.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-label-sm text-light-secondary">{evt.category}</span>
                  <span className="font-mono text-[11px] text-light-on-surface-variant tabular-nums">
                    {formatEventTime(evt.timestamp)}
                  </span>
                </div>
                <p className="text-body-md text-light-on-surface leading-snug">{evt.title}</p>
                <p className="text-label-sm text-light-on-surface-variant">{evt.detail}</p>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Management Tables + WhatsApp Webhook Tester */}
      {!compact && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <section className="lg:col-span-9 bg-light-surface-container-lowest border border-light-outline-variant rounded-lg p-5 flex flex-col gap-3 overflow-x-auto">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-nowrap overflow-x-auto no-scrollbar items-center p-1 rounded-full glass-inset gap-0.5 max-w-full">
                <button
                  type="button"
                  onClick={() => setDataTab('LANES')}
                  className={`px-3 py-1 rounded-sm text-label-sm whitespace-nowrap ${
                    dataTab === 'LANES'
                      ? 'bg-light-surface-container-lowest text-light-on-surface shadow-xs'
                      : 'text-light-on-surface-variant hover:text-light-on-surface'
                  }`}
                >
                  {t('admin.tabLanes')} ({state.lanes.length})
                </button>
                <button
                  type="button"
                  onClick={() => setDataTab('CAPTAINS')}
                  className={`px-3 py-1 rounded-sm text-label-sm whitespace-nowrap ${
                    dataTab === 'CAPTAINS'
                      ? 'bg-light-surface-container-lowest text-light-on-surface shadow-xs'
                      : 'text-light-on-surface-variant hover:text-light-on-surface'
                  }`}
                >
                  {t('admin.tabCaptains')} ({captains.length})
                </button>
                <button
                  type="button"
                  onClick={() => setDataTab('BOOKINGS')}
                  className={`px-3 py-1 rounded-sm text-label-sm whitespace-nowrap ${
                    dataTab === 'BOOKINGS'
                      ? 'bg-light-surface-container-lowest text-light-on-surface shadow-xs'
                      : 'text-light-on-surface-variant hover:text-light-on-surface'
                  }`}
                >
                  {t('admin.tabBookings')} ({bookings.length})
                </button>
                <button
                  type="button"
                  onClick={() => setDataTab('RECORDS')}
                  className={`px-3 py-1 rounded-sm text-label-sm whitespace-nowrap ${
                    dataTab === 'RECORDS'
                      ? 'bg-light-surface-container-lowest text-light-on-surface shadow-xs'
                      : 'text-light-on-surface-variant hover:text-light-on-surface'
                  }`}
                >
                  {t('admin.tabRecords')} ({records.length})
                </button>
                <button
                  type="button"
                  onClick={() => setDataTab('AUDIT')}
                  className={`px-3 py-1 rounded-sm text-label-sm whitespace-nowrap ${
                    dataTab === 'AUDIT'
                      ? 'bg-light-surface-container-lowest text-light-on-surface shadow-xs'
                      : 'text-light-on-surface-variant hover:text-light-on-surface'
                  }`}
                >
                  {t('admin.tabAudit')} ({auditLogs.length})
                </button>
              </div>

              <span className="inline-flex items-center gap-1 text-label-sm text-light-on-surface-variant">
                <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                {dataTab === 'RECORDS'
                  ? `Auto-purged after ${retentionDays}d`
                  : t('nav.dayBadge', { parity: state.effectiveParity })}
              </span>
            </div>

            {/* LANES TAB */}
            {dataTab === 'LANES' && (
              <>
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-light-outline-variant/60 text-label-sm text-light-on-surface-variant">
                    <th className="py-2 pr-3 font-semibold">Lane</th>
                    <th className="py-2 pr-3 font-semibold">Area</th>
                    <th className="py-2 pr-3 font-semibold">Rule</th>
                    <th className="py-2 pr-3 font-semibold">Status</th>
                    <th className="py-2 pr-3 font-semibold text-right">2W Free</th>
                    <th className="py-2 pr-3 font-semibold text-right">4W Free</th>
                    <th className="py-2 pr-3 font-semibold">{t('admin.feeType')}</th>
                    <th className="py-2 pr-3 font-semibold">{t('admin.feeNote')}</th>
                    <th className="py-2 pr-3 font-semibold">{t('admin.feeVerified')}</th>
                    <th className="py-2 text-right font-semibold">Conf</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-light-outline-variant/40">
                  {state.lanes.map((lane) => {
                    const draft = feeDrafts[lane.id] ?? {
                      feeType: lane.feeType,
                      feeNote: lane.feeNote ?? '',
                      feeVerified: lane.feeVerified,
                    };
                    const statusTone =
                      lane.status === 'GREEN'
                        ? 'bg-status-free-container text-on-status-free-container'
                        : lane.status === 'YELLOW'
                          ? 'bg-status-filling-container text-on-status-filling-container'
                          : lane.status === 'RED'
                            ? 'bg-status-full-container text-on-status-full-container'
                            : 'bg-slate-100 text-slate-700';
                    return (
                      <tr
                        key={lane.id}
                        onClick={() => setFocusLaneId(lane.id)}
                        className="cursor-pointer hover:bg-light-surface-container-low/70 transition-colors"
                      >
                        <td className="py-2.5 pr-3 text-label-md text-light-on-surface whitespace-nowrap">
                          {getLaneName(lane, locale)}
                        </td>
                        <td className="py-2.5 pr-3 text-body-md text-light-on-surface-variant whitespace-nowrap">
                          {getAreaLabel(lane.area, locale)}
                        </td>
                        <td className="py-2.5 pr-3 text-label-sm text-light-on-surface-variant whitespace-nowrap">
                          {lane.rule === 'all_days'
                            ? 'All days'
                            : lane.rule === 'even_only'
                              ? 'Even only'
                              : 'Odd only'}
                        </td>
                        <td className="py-2.5 pr-3 whitespace-nowrap">
                          <span className={`inline-block px-2 py-0.5 rounded-sm text-label-sm ${statusTone}`}>
                            {lane.status}
                          </span>
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono text-label-md tabular-nums">
                          {lane.free2W}/{lane.capacity2W}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono text-label-md tabular-nums">
                          {lane.free4W}/{lane.capacity4W}
                        </td>
                        <td className="py-2.5 pr-3 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                          <select
                            aria-label={`${lane.name} ${t('admin.feeType')}`}
                            value={draft.feeType}
                            onChange={(e) =>
                              setFeeDrafts((prev) => ({
                                ...prev,
                                [lane.id]: { ...draft, feeType: e.target.value as FeeType },
                              }))
                            }
                            className="min-h-[44px] bg-light-surface-container-low border border-light-outline-variant rounded-sm px-2 py-1 text-label-sm text-light-on-surface"
                          >
                            <option value="free">{t('fee.free')}</option>
                            <option value="paid">{t('fee.paid')}</option>
                            <option value="reservable">{t('fee.reservable')}</option>
                          </select>
                        </td>
                        <td className="py-2.5 pr-3 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="text"
                            aria-label={`${lane.name} ${t('admin.feeNote')}`}
                            value={draft.feeNote}
                            placeholder={t('fee.needsCheck')}
                            onChange={(e) =>
                              setFeeDrafts((prev) => ({
                                ...prev,
                                [lane.id]: { ...draft, feeNote: e.target.value },
                              }))
                            }
                            className="min-h-[44px] w-40 bg-light-surface-container-low border border-light-outline-variant rounded-sm px-2 py-1 text-label-sm text-light-on-surface"
                          />
                        </td>
                        <td className="py-2.5 pr-3 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center gap-2">
                            <label className="inline-flex items-center gap-1.5 min-h-[44px] cursor-pointer text-label-sm">
                              <input
                                type="checkbox"
                                checked={draft.feeVerified}
                                onChange={(e) =>
                                  setFeeDrafts((prev) => ({
                                    ...prev,
                                    [lane.id]: { ...draft, feeVerified: e.target.checked },
                                  }))
                                }
                                className="w-4 h-4 accent-emerald-600"
                              />
                              <span>{draft.feeVerified ? '✓' : '—'}</span>
                            </label>
                            <button
                              type="button"
                              disabled={savingFeeId === lane.id}
                              onClick={async () => {
                                setSavingFeeId(lane.id);
                                await updateAdminLaneFee(lane.id, {
                                  feeType: draft.feeType,
                                  feeNote: draft.feeNote.trim() || undefined,
                                  feeVerified: draft.feeVerified,
                                });
                                setSavingFeeId(null);
                              }}
                              className="min-h-[44px] px-3 py-1 rounded-sm bg-light-primary text-white text-label-sm font-semibold hover:opacity-90 disabled:opacity-50"
                            >
                              {t('common.save')}
                            </button>
                          </div>
                        </td>
                        <td className="py-2.5 text-right font-mono text-label-md tabular-nums text-light-on-surface-variant">
                          {lane.confidence}%
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <AdminLanePhotoPanel lanes={state.lanes} />
              <AdminPrintableQrs lanes={state.lanes} />
              </>
            )}

            {/* CAPTAINS MANAGEMENT TAB */}
            {dataTab === 'CAPTAINS' && (
              <div className="flex flex-col gap-3">
                {activationError && <p role="alert" className="text-status-full text-label-sm">{activationError}</p>}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
                    <div className="relative flex-1 min-w-[180px]">
                      <Search
                        className="w-4 h-4 text-light-on-surface-variant absolute left-2.5 top-1/2 -translate-y-1/2"
                        aria-hidden="true"
                      />
                      <input
                        type="text"
                        value={capSearch}
                        onChange={(e) => setCapSearch(e.target.value)}
                        placeholder={`${t('common.search')} (name, badge, mobile)...`}
                        className="w-full pl-8 pr-3 py-1.5 bg-light-surface-container-low border border-light-outline-variant rounded-sm text-label-sm text-light-on-surface"
                      />
                    </div>
                    <select
                      value={capStatusFilter}
                      onChange={(e) =>
                        setCapStatusFilter(e.target.value as 'ALL' | 'ACTIVE' | 'PENDING' | 'INACTIVE')
                      }
                      aria-label="Filter captain status"
                      className="bg-light-surface-container-low border border-light-outline-variant rounded-sm px-2.5 py-1.5 text-label-sm text-light-on-surface"
                    >
                      <option value="ALL">{t('common.all')}</option>
                      <option value="ACTIVE">{t('common.active')}</option>
                      <option value="PENDING">{t('admin.pending')}</option>
                      <option value="INACTIVE">{t('common.inactive')}</option>
                    </select>
                    <select
                      value={capLaneFilter}
                      onChange={(e) => setCapLaneFilter(e.target.value)}
                      aria-label="Filter captain lane"
                      className="bg-light-surface-container-low border border-light-outline-variant rounded-sm px-2.5 py-1.5 text-label-sm text-light-on-surface"
                    >
                      <option value="ALL">{t('common.all')} Lanes</option>
                      {state.lanes.map((lane) => (
                        <option key={lane.id} value={lane.id}>
                          {lane.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setCapModalError('');
                      setAddOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm bg-status-free text-on-status-free text-label-sm hover:bg-light-primary whitespace-nowrap"
                  >
                    <Plus className="w-4 h-4" aria-hidden="true" />
                    <span>{t('admin.addCaptain')}</span>
                  </button>
                </div>

                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-light-outline-variant/60 text-label-sm text-light-on-surface-variant">
                      <th className="py-2 pr-3 font-semibold">Captain</th>
                      <th className="py-2 pr-3 font-semibold">Assigned Lane</th>
                      <th className="py-2 pr-3 font-semibold">Shift & Status</th>
                      <th className="py-2 pr-3 font-semibold text-right">Appr / Rej</th>
                      <th className="py-2 text-right font-semibold">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-light-outline-variant/40">
                    {filteredCaptains.map((cap) => (
                      <tr key={cap.id}>
                        <td className="py-2.5 pr-3 whitespace-nowrap">
                          <p className="text-label-md text-light-on-surface">{cap.fullName}</p>
                          <p className="font-mono text-[11px] text-light-on-surface-variant">
                            {cap.badgeId} · {cap.mobile}
                          </p>
                        </td>
                        <td className="py-2.5 pr-3 text-body-md text-light-on-surface whitespace-nowrap">
                          {cap.assignedLaneName}
                        </td>
                        <td className="py-2.5 pr-3 whitespace-nowrap">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`px-2 py-0.5 rounded-sm text-[11px] font-medium ${
                                cap.isActive
                                  ? 'bg-status-free-container text-on-status-free-container'
                                  : 'bg-status-full-container text-on-status-full-container'
                              }`}
                            >
                              {cap.approvalPending ? t('admin.pending') : cap.isActive ? t('common.active') : t('common.inactive')}
                            </span>
                            <span className="text-[11px] text-light-on-surface-variant">
                              {cap.availabilityStatus.replace('_', ' ')}
                            </span>
                          </div>
                          <p className="text-[11px] text-light-on-surface-variant mt-0.5">
                            {cap.shift}
                          </p>
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono text-label-sm tabular-nums whitespace-nowrap">
                          <span className="text-status-free">{cap.approvalsCount ?? 0}</span> /{' '}
                          <span className="text-status-full">{cap.rejectionsCount ?? 0}</span>
                        </td>
                        <td className="py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditModal(cap)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-sm border border-light-outline-variant text-label-sm text-light-on-surface hover:bg-light-surface-container-low"
                            >
                              <Pencil className="w-3 h-3" aria-hidden="true" />
                              <span>{t('common.edit')}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleActive(cap)}
                              className={`px-2 py-1 rounded-sm text-label-sm ${
                                cap.isActive
                                  ? 'border border-status-full/30 text-status-full hover:bg-status-full-container'
                                  : 'bg-status-free text-on-status-free hover:bg-light-primary'
                              }`}
                            >
                              {cap.approvalPending ? t('admin.approve') : cap.isActive ? t('admin.deactivate') : t('admin.activate')}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* BOOKINGS HISTORY TAB */}
            {dataTab === 'BOOKINGS' && (
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <select
                    value={bookingStatusFilter}
                    onChange={(e) =>
                      setBookingStatusFilter(e.target.value as 'ALL' | BookingStatus)
                    }
                    aria-label="Filter booking status"
                    className="bg-light-surface-container-low border border-light-outline-variant rounded-sm px-2.5 py-1.5 text-label-sm text-light-on-surface"
                  >
                    {BOOKING_STATUS_FILTERS.map((st) => (
                      <option key={st} value={st}>
                        {st === 'ALL' ? t('common.all') : t(`status.${st}`)}
                      </option>
                    ))}
                  </select>
                  <span className="text-label-sm text-light-on-surface-variant tabular-nums">
                    {filteredBookings.length}
                  </span>
                </div>

                {filteredBookings.length === 0 ? (
                  <EmptyState
                    icon={<Search className="w-5 h-5" aria-hidden="true" />}
                    title="No bookings match this filter"
                    description="Try selecting All statuses or create a reservation from the Driver page."
                  />
                ) : (
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-light-outline-variant/60 text-label-sm text-light-on-surface-variant">
                        <th className="py-2 pr-3 font-semibold">Booking</th>
                        <th className="py-2 pr-3 font-semibold">Lane</th>
                        <th className="py-2 pr-3 font-semibold">Window</th>
                        <th className="py-2 pr-3 font-semibold">Status</th>
                        <th className="py-2 pr-3 font-semibold">{t('penalty.colHeader')}</th>
                        <th className="py-2 font-semibold">Verified By</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-light-outline-variant/40">
                      {filteredBookings.map((bkg) => (
                        <tr key={bkg.id}>
                          <td className="py-2.5 pr-3 whitespace-nowrap">
                            <p className="font-mono text-label-sm font-semibold text-light-on-surface">
                              {bkg.id} · {bkg.vehicleReg}
                            </p>
                            <p className="text-[11px] text-light-on-surface-variant">
                              {bkg.driverName} · {t('booking.demoPayment')} · ₹{bkg.amountInr} ({bkg.paymentStatus})
                            </p>
                          </td>
                          <td className="py-2.5 pr-3 text-body-md text-light-on-surface whitespace-nowrap">
                            {bkg.laneName}
                          </td>
                          <td className="py-2.5 pr-3 text-label-sm text-light-on-surface-variant whitespace-nowrap tabular-nums">
                            {formatRecordDate(bkg.startTime)} → {formatRecordDate(bkg.endTime)}
                          </td>
                          <td className="py-2.5 pr-3 whitespace-nowrap">
                            <BookingStatusBadge status={bkg.status} />
                          </td>
                          <td className="py-2.5 pr-3 whitespace-nowrap">
                            {bkg.penaltyStatus !== 'NONE' && bkg.penaltyInr > 0 ? (
                              <div className="flex items-center gap-1.5">
                                <span
                                  className={`px-2 py-0.5 rounded-sm text-[11px] font-mono tabular-nums ${
                                    bkg.penaltyStatus === 'UNPAID'
                                      ? 'bg-status-full-container text-on-status-full-container'
                                      : bkg.penaltyStatus === 'PAID'
                                        ? 'bg-status-free-container text-on-status-free-container'
                                        : 'bg-slate-100 text-slate-700'
                                  }`}
                                >
                                  ₹{bkg.penaltyInr} · {bkg.penaltyStatus}
                                </span>
                                {bkg.penaltyStatus === 'UNPAID' && (
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      await waiveAdminPenalty(bkg.id);
                                      refreshAdminData();
                                    }}
                                    className="px-2 py-0.5 rounded-sm border border-light-outline-variant text-[11px] text-light-on-surface hover:bg-light-surface-container-low"
                                  >
                                    {t('penalty.waiveBtn')}
                                  </button>
                                )}
                              </div>
                            ) : bkg.status === 'CONFIRMED' ||
                              bkg.status === 'AWAITING_VERIFICATION' ||
                              bkg.status === 'APPROVED' ||
                              bkg.status === 'ACTIVE' ? (
                              <button
                                type="button"
                                onClick={async () => {
                                  await simulateAdminBookingExpiry(bkg.id);
                                  refreshAdminData();
                                }}
                                className="px-2 py-0.5 rounded-sm border border-status-filling/40 text-[11px] text-on-status-filling-container bg-status-filling-container/60 hover:bg-status-filling-container"
                              >
                                {t('penalty.expireTestBtn')}
                              </button>
                            ) : (
                              <span className="text-label-sm text-light-on-surface-variant">—</span>
                            )}
                          </td>
                          <td className="py-2.5 text-label-sm text-light-on-surface-variant whitespace-nowrap">
                            {bkg.verifiedByCaptainName ? (
                              <span>
                                {bkg.verifiedByCaptainName}
                                {bkg.verifiedAt ? ` · ${formatRecordDate(bkg.verifiedAt)}` : ''}
                              </span>
                            ) : (
                              '—'
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}

            {/* 7-DAY RECORDS TAB */}
            {dataTab === 'RECORDS' && (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-light-outline-variant/60 text-label-sm text-light-on-surface-variant">
                    <th className="py-2 pr-3 font-semibold">Time</th>
                    <th className="py-2 pr-3 font-semibold">Type</th>
                    <th className="py-2 pr-3 font-semibold">Lane</th>
                    <th className="py-2 pr-3 font-semibold">Status / Vehicle</th>
                    <th className="py-2 font-semibold">Source</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-light-outline-variant/40">
                  {records.slice(0, 30).map((rec) => (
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
                      </td>
                      <td className="py-2 text-body-md text-light-on-surface-variant whitespace-nowrap">
                        {rec.captainName ?? 'Driver'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {/* AUDIT LOG TAB */}
            {dataTab === 'AUDIT' && (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-light-outline-variant/60 text-label-sm text-light-on-surface-variant">
                    <th className="py-2 pr-3 font-semibold">Time</th>
                    <th className="py-2 pr-3 font-semibold">Actor</th>
                    <th className="py-2 pr-3 font-semibold">Action</th>
                    <th className="py-2 pr-3 font-semibold">Target</th>
                    <th className="py-2 font-semibold">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-light-outline-variant/40">
                  {auditLogs.slice(0, 40).map((log) => (
                    <tr key={log.id}>
                      <td className="py-2 pr-3 text-label-sm text-light-on-surface-variant whitespace-nowrap tabular-nums">
                        {formatRecordDate(log.createdAt)}
                      </td>
                      <td className="py-2 pr-3 text-label-sm text-light-on-surface whitespace-nowrap">
                        {log.actorRole}
                        {log.actorName ? ` · ${log.actorName}` : ''}
                      </td>
                      <td className="py-2 pr-3 font-mono text-[11px] text-light-secondary whitespace-nowrap">
                        {log.action}
                      </td>
                      <td className="py-2 pr-3 font-mono text-[11px] text-light-on-surface-variant whitespace-nowrap">
                        {log.targetId ?? '—'}
                      </td>
                      <td className="py-2 text-label-sm text-light-on-surface-variant">
                        {log.details || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <section className="lg:col-span-3 bg-light-surface-container-lowest border border-light-outline-variant rounded-lg p-5 flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <MessageCircle className="w-5 h-5 text-status-free shrink-0" aria-hidden="true" />
              <h2 className="text-title-md text-light-on-surface">{t('admin.waTitle')}</h2>
            </div>
            <p className="text-label-sm text-light-on-surface-variant">
              <span className="font-mono">POST /api/whatsapp</span>
            </p>
            <form onSubmit={handleTestWhatsApp} className="flex flex-col gap-3">
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={waArea}
                  onChange={(e) => setWaArea(e.target.value as AreaId)}
                  className="bg-light-surface-container-low border border-light-outline-variant rounded-sm px-2.5 py-2 text-label-sm text-light-on-surface"
                  aria-label="Origin area"
                >
                  <option value="Sitabuldi">Sitabuldi</option>
                  <option value="Dharampeth">Dharampeth</option>
                  <option value="Sadar">Sadar</option>
                </select>
                <select
                  value={waVehicle}
                  onChange={(e) => setWaVehicle(e.target.value as VehicleType)}
                  className="bg-light-surface-container-low border border-light-outline-variant rounded-sm px-2.5 py-2 text-label-sm text-light-on-surface"
                  aria-label="Vehicle type"
                >
                  <option value="2W">2W</option>
                  <option value="4W">4W</option>
                </select>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={waMessage}
                  onChange={(e) => setWaMessage(e.target.value)}
                  className="flex-1 min-w-0 bg-light-surface-container-low border border-light-outline-variant rounded-sm px-3 py-2 text-body-md text-light-on-surface"
                  aria-label="WhatsApp message"
                />
                <button
                  type="submit"
                  disabled={waBusy}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-sm bg-status-free text-on-status-free text-label-sm hover:bg-light-primary disabled:opacity-50 shrink-0"
                >
                  <Send className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t('admin.waSend')}</span>
                </button>
              </div>
            </form>

            {waResponse && (
              <div className="bg-status-free-container text-on-status-free-container rounded-md p-3 font-mono text-[12px] whitespace-pre-wrap leading-relaxed break-all">
                {waResponse.reply}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ADD CAPTAIN MODAL */}
      {addOpen && (
        <div
          className="fixed inset-0 z-[500] bg-light-on-surface/45 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setAddOpen(false)}
        >
          <div
            className="w-full max-w-md bg-light-surface-container-lowest border border-light-outline-variant rounded-lg p-5 flex flex-col gap-3.5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-title-lg text-light-on-surface">{t('admin.addCaptain')}</h2>
              <button
                type="button"
                onClick={() => setAddOpen(false)}
                aria-label={t('common.close')}
                className="p-1 text-light-on-surface-variant hover:text-light-on-surface"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleAddCaptain} className="flex flex-col gap-3">
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder={t('captainLogin.fullName')}
                className="bg-light-surface-container-low border border-light-outline-variant rounded-sm px-3 py-2 text-body-md text-light-on-surface"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="tel"
                  required
                  maxLength={10}
                  value={newMobile}
                  onChange={(e) => setNewMobile(e.target.value.replace(/\D/g, '').slice(0, 10))}
                  placeholder={t('captainLogin.mobileLabel')}
                  className="bg-light-surface-container-low border border-light-outline-variant rounded-sm px-3 py-2 text-body-md text-light-on-surface tabular-nums"
                />
                <input
                  type="tel"
                  required
                  maxLength={10}
                  value={newEmergency}
                  onChange={(e) => setNewEmergency(e.target.value.replace(/\D/g, '').slice(0, 10))}
                  placeholder={t('captainLogin.emergency')}
                  className="bg-light-surface-container-low border border-light-outline-variant rounded-sm px-3 py-2 text-body-md text-light-on-surface tabular-nums"
                />
              </div>
              <select
                value={newLaneId}
                onChange={(e) => setNewLaneId(e.target.value)}
                className="bg-light-surface-container-low border border-light-outline-variant rounded-sm px-3 py-2 text-body-md text-light-on-surface"
              >
                {state.lanes.map((lane) => (
                  <option key={lane.id} value={lane.id}>
                    {lane.name} ({lane.area})
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={newShift}
                  onChange={(e) => setNewShift(e.target.value as CaptainShift)}
                  className="bg-light-surface-container-low border border-light-outline-variant rounded-sm px-3 py-2 text-label-sm text-light-on-surface"
                >
                  {SHIFTS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  required
                  maxLength={4}
                  value={newIdLast4}
                  onChange={(e) => setNewIdLast4(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder={t('captainLogin.idLast4')}
                  className="bg-light-surface-container-low border border-light-outline-variant rounded-sm px-3 py-2 font-mono text-body-md text-light-on-surface"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  required
                  value={newAddress}
                  onChange={(e) => setNewAddress(e.target.value)}
                  placeholder={t('captainLogin.address')}
                  className="bg-light-surface-container-low border border-light-outline-variant rounded-sm px-3 py-2 text-body-md text-light-on-surface"
                />
                <select
                  value={newOperator}
                  onChange={(e) => setNewOperator(e.target.value as TelecomOperator)}
                  className="bg-light-surface-container-low border border-light-outline-variant rounded-sm px-3 py-2 text-label-sm text-light-on-surface"
                >
                  {OPERATORS.map((op) => (
                    <option key={op} value={op}>
                      {op}
                    </option>
                  ))}
                </select>
              </div>

              {capModalError && (
                <p className="bg-status-full-container text-on-status-full-container rounded-sm px-3 py-2 text-label-sm">
                  {capModalError}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setAddOpen(false)}
                  className="px-3 py-2 rounded-sm text-label-sm text-light-on-surface-variant"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={capModalBusy}
                  className="px-4 py-2 rounded-sm bg-status-free text-on-status-free text-label-sm hover:bg-light-primary disabled:opacity-50"
                >
                  {capModalBusy ? '...' : t('common.save')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EDIT CAPTAIN MODAL */}
      {editTarget && (
        <div
          className="fixed inset-0 z-[500] bg-light-on-surface/45 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setEditTarget(null)}
        >
          <div
            className="w-full max-w-md bg-light-surface-container-lowest border border-light-outline-variant rounded-lg p-5 flex flex-col gap-3.5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-title-lg text-light-on-surface">{t('admin.editCaptain')}</h2>
                <p className="font-mono text-label-sm text-light-on-surface-variant">
                  {editTarget.badgeId} · {editTarget.mobile}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                aria-label={t('common.close')}
                className="p-1 text-light-on-surface-variant hover:text-light-on-surface"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleEditCaptain} className="flex flex-col gap-3">
              <input
                type="text"
                required
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="bg-light-surface-container-low border border-light-outline-variant rounded-sm px-3 py-2 text-body-md text-light-on-surface"
              />
              <select
                value={editLaneId}
                onChange={(e) => setEditLaneId(e.target.value)}
                className="bg-light-surface-container-low border border-light-outline-variant rounded-sm px-3 py-2 text-body-md text-light-on-surface"
              >
                {state.lanes.map((lane) => (
                  <option key={lane.id} value={lane.id}>
                    {lane.name} ({lane.area})
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={editShift}
                  onChange={(e) => setEditShift(e.target.value as CaptainShift)}
                  className="bg-light-surface-container-low border border-light-outline-variant rounded-sm px-3 py-2 text-label-sm text-light-on-surface"
                >
                  {SHIFTS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
                <select
                  value={editAvailability}
                  onChange={(e) => setEditAvailability(e.target.value as CaptainAvailability)}
                  className="bg-light-surface-container-low border border-light-outline-variant rounded-sm px-3 py-2 text-label-sm text-light-on-surface"
                >
                  <option value="ON_DUTY">{t('captain.onDuty')}</option>
                  <option value="ON_BREAK">{t('captain.onBreak')}</option>
                  <option value="OFF_DUTY">{t('captain.offDuty')}</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  required
                  value={editAddress}
                  onChange={(e) => setEditAddress(e.target.value)}
                  className="bg-light-surface-container-low border border-light-outline-variant rounded-sm px-3 py-2 text-body-md text-light-on-surface"
                />
                <select
                  value={editOperator}
                  onChange={(e) => setEditOperator(e.target.value as TelecomOperator)}
                  className="bg-light-surface-container-low border border-light-outline-variant rounded-sm px-3 py-2 text-label-sm text-light-on-surface"
                >
                  {OPERATORS.map((op) => (
                    <option key={op} value={op}>
                      {op}
                    </option>
                  ))}
                </select>
              </div>

              <label className="inline-flex items-center gap-2 text-label-sm text-light-on-surface">
                <input
                  type="checkbox"
                  checked={editActive}
                  onChange={(e) => setEditActive(e.target.checked)}
                />
                <span>{editTarget.approvalPending ? t('admin.approve') : t('common.active')}</span>
              </label>

              {capModalError && (
                <p className="bg-status-full-container text-on-status-full-container rounded-sm px-3 py-2 text-label-sm">
                  {capModalError}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setEditTarget(null)}
                  className="px-3 py-2 rounded-sm text-label-sm text-light-on-surface-variant"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={capModalBusy}
                  className="px-4 py-2 rounded-sm bg-light-secondary text-light-on-secondary text-label-sm hover:opacity-95 disabled:opacity-50"
                >
                  {capModalBusy ? '...' : t('common.save')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <ConfirmDialog
        open={resetConfirmOpen}
        title="Reset live demo lanes?"
        description="This resets the live lane occupancy JSON state to its default baseline. SQLite captains, bookings, and audit logs are preserved."
        confirmLabel="Reset Lanes"
        cancelLabel="Cancel"
        tone="primary"
        onCancel={() => setResetConfirmOpen(false)}
        onConfirm={async () => {
          await resetDemo();
          setResetConfirmOpen(false);
        }}
      />

      <ConfirmDialog
        open={Boolean(deactivateTarget)}
        title="Deactivate this Lane Captain?"
        description={
          deactivateTarget
            ? `${deactivateTarget.fullName} (${deactivateTarget.badgeId}) will immediately be signed out and blocked from logging in until reactivated.`
            : ''
        }
        confirmLabel="Deactivate Captain"
        cancelLabel="Keep Active"
        tone="danger"
        onCancel={() => setDeactivateTarget(null)}
        onConfirm={async () => {
          if (deactivateTarget) {
            await updateAdminCaptain(deactivateTarget.id, { isActive: false });
            refreshAdminData();
          }
          setDeactivateTarget(null);
        }}
      />
    </div>
  );
}
