import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type {
  ActiveCheckIn,
  AdminAuthStatus,
  AuditLogEntry,
  BookingSummary,
  CaptainAvailability,
  CaptainProfile,
  CaptainRegistrationInput,
  CaptainReportStatus,
  CaptainShift,
  ComputedLane,
  CreateLaneInput,
  DriverLocalBooking,
  FeeType,
  ParityOverride,
  ParkingRecord,
  PublicCheckIn,
  ServerStateSnapshot,
  TelecomOperator,
  VehicleType,
  WhatsAppRequest,
  WhatsAppResponse,
} from '../../../shared/types';
import { useI18n } from '../i18n';
import { getDeviceId } from '../lib/deviceId';

// Only the public pass ID belongs in storage. The browser sends the HttpOnly
// checkout credential automatically, scoped to /api/checkout.
const MY_CHECKIN_KEY = 'gullypass_my_checkin_id_v2';
const MY_BOOKINGS_KEY = 'gullypass_driver_bookings_v1';
const LAST_STATE_KEY = 'gullypass_last_state_v1';

function readLastState(): ServerStateSnapshot | null {
  try {
    const raw = window.localStorage.getItem(LAST_STATE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ServerStateSnapshot;
    return parsed && Array.isArray(parsed.lanes) ? parsed : null;
  } catch {
    return null;
  }
}

function writeLastState(snapshot: ServerStateSnapshot): void {
  try {
    window.localStorage.setItem(LAST_STATE_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage errors
  }
}

export interface SendOtpResult {
  ok: boolean;
  error?: string;
  notRegistered?: boolean;
  maskedMobile?: string;
  expiresAt?: number;
  deliveryMode?: 'sms_gateway' | 'preview';
  previewOtp?: string;
}

export interface VerifyOtpResult {
  ok: boolean;
  error?: string;
  captain?: CaptainProfile;
}

export interface RegisterCaptainResult {
  ok: boolean;
  error?: string;
  captain?: CaptainProfile;
  message?: string;
}

export interface AvailabilityResult {
  ok: boolean;
  available: boolean;
  isLegalForDate: boolean;
  slotParity: 'ODD' | 'EVEN';
  capacity: number;
  overlapping: number;
  freeSlots: number;
  durationMinutes: number;
  amountInr: number;
  error?: string;
}

export interface QrVerifyResult {
  ok: boolean;
  canApprove?: boolean;
  warning?: string | null;
  booking?: BookingSummary;
  code?: string;
  error?: string;
}

interface ActiveIntent {
  laneId: string;
  vehicleType: VehicleType;
  expiresAt: number;
}

interface IntentResponse {
  lane: ComputedLane;
  expiresAt: number;
  alternatives: ComputedLane[];
}

const INTENT_KEY = 'gullypass_active_intent_v1';

function readIntent(): ActiveIntent | null {
  try {
    const intent = JSON.parse(sessionStorage.getItem(INTENT_KEY) ?? 'null');
    return intent?.expiresAt > Date.now() ? intent : null;
  } catch {
    return null;
  }
}

interface GullyPassContextValue {
  myActiveIntent: ActiveIntent | null;
  registerLaneIntent: (laneId: string, vehicleType: VehicleType) => Promise<IntentResponse | null>;
  cancelLaneIntent: (laneId: string) => Promise<void>;
  rememberIntent: (intent: ActiveIntent) => void;
  state: ServerStateSnapshot | null;
  connected: boolean;
  lastUpdatedAt: number | null;
  loading: boolean;
  error: string | null;
  myCheckIn: PublicCheckIn | null;
  myBookings: DriverLocalBooking[];
  captain: CaptainProfile | null;
  adminAuth: AdminAuthStatus;
  demoConfig: {
    demoAdminAvailable: boolean;
    demoAdminPasscode: string | null;
    demoCaptainAvailable: boolean;
  };
  toast: { message: string; tone: 'success' | 'error' | 'info' } | null;
  clearToast: () => void;

  // Captain auth & lane actions
  sendCaptainOtp: (mobile: string) => Promise<SendOtpResult>;
  verifyCaptainOtp: (mobile: string, otp: string) => Promise<VerifyOtpResult>;
  checkCaptainMobile: (mobile: string) => Promise<{ ok: boolean; registered: boolean; active: boolean; approvalPending?: boolean; error?: string }>;
  verifyCaptainFirebaseToken: (idToken: string) => Promise<VerifyOtpResult & { notRegistered?: boolean }>;
  registerCaptain: (input: CaptainRegistrationInput) => Promise<RegisterCaptainResult>;
  logoutCaptain: () => Promise<void>;
  setCaptainAvailability: (status: CaptainAvailability) => Promise<boolean>;
  fetchCaptainBookings: () => Promise<BookingSummary[]>;
  verifyCaptainQr: (qrToken: string) => Promise<QrVerifyResult>;
  approveCaptainQr: (bookingId: string, qrToken: string) => Promise<{ ok: boolean; error?: string; booking?: BookingSummary }>;
  startCaptainParking: (bookingId: string) => Promise<{ ok: boolean; error?: string; booking?: BookingSummary }>;
  rejectCaptainQr: (bookingId: string, qrToken: string, reason?: string) => Promise<{ ok: boolean; error?: string; booking?: BookingSummary }>;
  reportStatus: (laneId: string, status: CaptainReportStatus, note?: string) => Promise<boolean>;
  claimReward: (phone: string, operator: string) => Promise<boolean>;

  // Driver check-in & reservation actions
  checkIn: (laneId: string, vehicleType: VehicleType, driverLabel?: string) => Promise<ActiveCheckIn | null>;
  checkOut: (checkInId: string) => Promise<boolean>;
  checkBookingAvailability: (laneId: string, vehicleType: VehicleType, startTime: number, endTime: number) => Promise<AvailabilityResult>;
  createBooking: (input: {
    laneId: string;
    vehicleType: VehicleType;
    vehicleReg: string;
    driverName: string;
    driverMobile: string;
    startTime: number;
    endTime: number;
  }) => Promise<{ ok: boolean; booking?: DriverLocalBooking; error?: string; alternatives?: ComputedLane[] }>;
  markBookingArrived: (bookingId: string, qrToken: string) => Promise<boolean>;
  cancelBooking: (bookingId: string, qrToken: string) => Promise<boolean>;
  completeBooking: (bookingId: string, qrToken?: string) => Promise<boolean>;
  payBookingPenalty: (bookingId: string, qrToken: string) => Promise<boolean>;

  // Admin auth & management
  refreshAdminAuth: () => Promise<void>;
  setupAdmin: (passcode: string) => Promise<{ ok: boolean; error?: string }>;
  loginAdmin: (passcode: string) => Promise<{ ok: boolean; error?: string }>;
  loginDemoAdmin: (passcode: string) => Promise<{ ok: boolean; error?: string }>;
  loginDemoCaptain: () => Promise<{ ok: boolean; error?: string }>;
  refreshDemoConfig: () => Promise<void>;
  logoutAdmin: () => Promise<void>;
  fetchCaptains: () => Promise<CaptainProfile[]>;
  addAdminCaptain: (input: CaptainRegistrationInput) => Promise<{ ok: boolean; error?: string }>;
  updateAdminCaptain: (
    id: string,
    patch: Partial<{
      fullName: string;
      assignedLaneId: string;
      shift: CaptainShift;
      address: string;
      upiOperator: TelecomOperator;
      isActive: boolean;
      availabilityStatus: CaptainAvailability;
    }>
  ) => Promise<{ ok: boolean; error?: string }>;
  fetchAdminBookings: () => Promise<BookingSummary[]>;
  waiveAdminPenalty: (bookingId: string) => Promise<boolean>;
  simulateAdminBookingExpiry: (bookingId: string) => Promise<boolean>;
  fetchAdminAuditLogs: () => Promise<AuditLogEntry[]>;
  fetchParkingRecords: () => Promise<{ retentionDays: number; records: ParkingRecord[] }>;
  setParityOverride: (override: ParityOverride) => Promise<boolean>;
  createAdminLane: (
    input: CreateLaneInput
  ) => Promise<{ ok: boolean; laneId?: string; error?: string }>;
  updateAdminLaneFee: (
    laneId: string,
    patch: { feeType: FeeType; feeNote?: string; feeVerified: boolean }
  ) => Promise<boolean>;
  uploadAdminLanePhoto: (
    laneId: string,
    file: Blob,
    caption: string
  ) => Promise<{ ok: boolean; error?: string }>;
  deleteAdminLanePhoto: (laneId: string, photoUrl: string) => Promise<boolean>;
  resetDemo: () => Promise<boolean>;
  sendWhatsAppMock: (payload: WhatsAppRequest) => Promise<WhatsAppResponse | null>;
}

const GullyPassContext = createContext<GullyPassContextValue | null>(null);

function readStoredCheckInId(): string | null {
  try {
    window.localStorage.removeItem(MY_CHECKIN_KEY);
    return window.sessionStorage.getItem(MY_CHECKIN_KEY);
  } catch {
    return null;
  }
}

function writeStoredCheckInId(id: string | null): void {
  try {
    if (id) window.sessionStorage.setItem(MY_CHECKIN_KEY, id);
    else window.sessionStorage.removeItem(MY_CHECKIN_KEY);
  } catch {
    // Ignore storage errors
  }
}

function readStoredBookings(): DriverLocalBooking[] {
  try {
    window.localStorage.removeItem(MY_BOOKINGS_KEY);
    const raw = window.sessionStorage.getItem(MY_BOOKINGS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeStoredBookings(bookings: DriverLocalBooking[]): void {
  try {
    window.sessionStorage.setItem(MY_BOOKINGS_KEY, JSON.stringify(bookings.slice(0, 30)));
  } catch {
    // Ignore storage errors
  }
}

export function GullyPassProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const authError = useCallback((data: { approvalPending?: boolean; code?: string; retryAfterSec?: number; error?: string }) => {
    if (data.approvalPending) return t('captainLogin.pending');
    if (data.code === 'SMS_UNAVAILABLE') return t('captainLogin.smsUnavailable');
    if (data.code === 'FREE_LANE_NO_BOOKING') return t('fee.freeNoBooking');
    if (data.retryAfterSec) return t('common.rateLimit', { sec: data.retryAfterSec });
    return data.error;
  }, [t]);

  const [state, setState] = useState<ServerStateSnapshot | null>(() => readLastState());
  const [connected, setConnected] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(() => (readLastState() ? Date.now() : null));
  const [loading, setLoading] = useState(() => readLastState() === null);
  const [error, setError] = useState<string | null>(null);
  const [myCheckInId, setMyCheckInId] = useState<string | null>(() => readStoredCheckInId());
  const [myBookings, setMyBookings] = useState<DriverLocalBooking[]>(() => readStoredBookings());

  // Role session tokens stay strictly in React memory (never localStorage)
  const [captain, setCaptain] = useState<CaptainProfile | null>(null);
  const [captainToken, setCaptainToken] = useState<string | null>(null);
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [adminAuth, setAdminAuth] = useState<AdminAuthStatus>({
    // Never offer setup until the server explicitly allows it.
    configured: true,
    envManaged: true,
    authenticated: false,
  });
  const [demoConfig, setDemoConfig] = useState<{
    demoAdminAvailable: boolean;
    demoAdminPasscode: string | null;
    demoCaptainAvailable: boolean;
  }>({
    demoAdminAvailable: false,
    demoAdminPasscode: null,
    demoCaptainAvailable: false,
  });

  const [toast, setToast] = useState<{ message: string; tone: 'success' | 'error' | 'info' } | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const bookingsRef = useRef<DriverLocalBooking[]>(myBookings);
  bookingsRef.current = myBookings;

  const showToast = useCallback((message: string, tone: 'success' | 'error' | 'info' = 'success') => {
    setToast({ message, tone });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 3600);
  }, []);

  const clearToast = useCallback(() => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToast(null);
  }, []);

  const [myActiveIntent, setMyActiveIntent] = useState<ActiveIntent | null>(readIntent);
  const rememberIntent = useCallback((intent: ActiveIntent) => {
    // Persist before Maps can navigate the current tab away from the app.
    try {
      sessionStorage.setItem(INTENT_KEY, JSON.stringify(intent));
    } catch {
      // The current tab can still track a trip without storage.
    }
    setMyActiveIntent(intent);
  }, []);

  useEffect(() => {
    if (!myActiveIntent) {
      try { sessionStorage.removeItem(INTENT_KEY); } catch { /* storage unavailable */ }
      return;
    }
    const timer = window.setTimeout(() => setMyActiveIntent(null), myActiveIntent.expiresAt - Date.now());
    return () => window.clearTimeout(timer);
  }, [myActiveIntent]);

  const registerLaneIntent = useCallback(async (laneId: string, vehicleType: VehicleType) => {
    try {
      const res = await fetch('/api/lanes/' + encodeURIComponent(laneId) + '/intent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-device-id': getDeviceId() },
        body: JSON.stringify({ vehicleType, source: 'WEB' }),
        signal: AbortSignal.timeout(6000),
      });
      if (!res.ok) throw new Error();
      const result: IntentResponse = await res.json();
      rememberIntent({ laneId, vehicleType, expiresAt: result.expiresAt });
      setState(prev => prev && ({
        ...prev, lanes: prev.lanes.map(lane => lane.id === laneId ? result.lane : lane),
      }));
      return result;
    } catch {
      showToast(t('intent.unavailable'), 'error');
      return null;
    }
  }, [rememberIntent, showToast, t]);

  const cancelLaneIntent = useCallback(async (laneId: string) => {
    try {
      const res = await fetch('/api/lanes/' + encodeURIComponent(laneId) + '/intent', {
        method: 'DELETE',
        headers: { 'x-device-id': getDeviceId() },
      });
      if (!res.ok) throw new Error();
      setMyActiveIntent(prev => prev?.laneId === laneId ? null : prev);
    } catch {
      showToast(t('intent.cancelError'), 'error');
    }
  }, [showToast, t]);

  const syncDriverBookings = useCallback(async () => {
    const current = bookingsRef.current;
    if (current.length === 0) return;
    try {
      const res = await fetch('/api/bookings/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: current.map((b) => ({ id: b.id, qrToken: b.qrToken })) }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as { bookings?: BookingSummary[] };
      if (!Array.isArray(data.bookings)) return;
      const map = new Map(data.bookings.map((b) => [b.id, b]));
      setMyBookings((prev) => {
        const next = prev.map((item) => {
          const fresh = map.get(item.id);
          return fresh ? { ...fresh, qrToken: item.qrToken } : item;
        });
        writeStoredBookings(next);
        return next;
      });
    } catch {
      // Non-fatal background sync
    }
  }, []);

  const refreshAdminAuth = useCallback(async () => {
    try {
      const headers: Record<string, string> = {};
      if (adminToken) headers.Authorization = `Bearer ${adminToken}`;
      const res = await fetch('/api/admin/auth/status', { headers });
      if (!res.ok) return;
      const data = (await res.json()) as AdminAuthStatus;
      setAdminAuth(data);
      if (!data.authenticated && adminToken) {
        setAdminToken(null);
      }
    } catch {
      // Ignore transient network errors
    }
  }, [adminToken]);

  useEffect(() => {
    refreshAdminAuth();
  }, [refreshAdminAuth]);

  const refreshDemoConfig = useCallback(async () => {
    try {
      const res = await fetch('/api/demo/config');
      if (!res.ok) return;
      const data = await res.json();
      setDemoConfig({
        demoAdminAvailable: Boolean(data.demoAdminAvailable),
        demoAdminPasscode: typeof data.demoAdminPasscode === 'string' ? data.demoAdminPasscode : null,
        demoCaptainAvailable: Boolean(data.demoCaptainAvailable),
      });
    } catch {
      // Ignore transient errors
    }
  }, []);

  useEffect(() => {
    refreshDemoConfig();
  }, [refreshDemoConfig]);

  useEffect(() => {
    let isCancelled = false;
    let eventSource: EventSource | null = null;
    let reconnectTimer: number | null = null;
    let pollTimer: number | null = null;
    let sseFailures = 0;

    async function fetchStateSnapshot(markConnectedOnSuccess: boolean = false) {
      try {
        const res = await fetch('/api/state');
        if (!res.ok) throw new Error('Unable to load live lane data');
        const data = (await res.json()) as ServerStateSnapshot;
        if (!isCancelled) {
          setState(data);
          writeLastState(data);
          setLastUpdatedAt(Date.now());
          if (markConnectedOnSuccess) setConnected(true);
          setLoading(false);
          setError(null);
          syncDriverBookings();
        }
      } catch (err) {
        if (!isCancelled) {
          setConnected(false);
          setError(err instanceof Error ? err.message : 'Network error');
          setLoading(false);
        }
      }
    }

    function startPollingFallback() {
      if (pollTimer !== null || isCancelled) return;
      pollTimer = window.setInterval(() => {
        void fetchStateSnapshot(true);
      }, 30000);
    }

    function connectStream() {
      if (isCancelled) return;
      eventSource = new EventSource('/api/stream');
      eventSource.addEventListener('state', (event) => {
        try {
          const parsed = JSON.parse((event as MessageEvent).data) as ServerStateSnapshot;
          if (!isCancelled) {
            sseFailures = 0;
            setState(parsed);
            writeLastState(parsed);
            setLastUpdatedAt(Date.now());
            setConnected(true);
            setLoading(false);
            setError(null);
            syncDriverBookings();
          }
        } catch {
          // Ignore malformed payload
        }
      });
      eventSource.onopen = () => {
        if (!isCancelled) setConnected(true);
      };
      eventSource.onerror = () => {
        if (isCancelled) return;
        sseFailures += 1;
        eventSource?.close();
        if (sseFailures >= 2) {
          // Serverless deployments (e.g. Vercel) close SSE streams; fall back to 5s polling
          startPollingFallback();
          return;
        }
        setConnected(false);
        if (reconnectTimer) window.clearTimeout(reconnectTimer);
        reconnectTimer = window.setTimeout(connectStream, 2500);
      };
    }

    fetchStateSnapshot();
    connectStream();
    const refreshOnReturn = () => {
      if (!document.hidden && readIntent()) void fetchStateSnapshot(true);
    };
    document.addEventListener('visibilitychange', refreshOnReturn);
    const retryTimer = window.setInterval(() => {
      if (!navigator.onLine) return;
      void fetchStateSnapshot(true);
    }, 30000);

    return () => {
      isCancelled = true;
      eventSource?.close();
      document.removeEventListener('visibilitychange', refreshOnReturn);
      window.clearInterval(retryTimer);
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (pollTimer) window.clearInterval(pollTimer);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, [syncDriverBookings]);

  const myCheckIn = useMemo(() => {
    if (!state || !myCheckInId) return null;
    return state.checkIns.find((c) => c.id === myCheckInId) ?? null;
  }, [state, myCheckInId]);

  useEffect(() => {
    if (state && myCheckInId && !state.checkIns.some((c) => c.id === myCheckInId)) {
      setMyCheckInId(null);
      writeStoredCheckInId(null);
    }
  }, [state, myCheckInId]);

  // ---------------- Captain Actions ----------------
  const sendCaptainOtp = useCallback(async (mobile: string): Promise<SendOtpResult> => {
    try {
      const res = await fetch('/api/captain/otp/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-device-id': getDeviceId() },
        body: JSON.stringify({ mobile }),
      });
      const data = await res.json();
      if (!res.ok) {
        return { ok: false, error: authError(data) ?? 'Could not send OTP.', notRegistered: Boolean(data?.notRegistered) };
      }
      return {
        ok: true,
        maskedMobile: data.maskedMobile,
        expiresAt: data.expiresAt,
        deliveryMode: data.deliveryMode,
        previewOtp: data.previewOtp,
      };
    } catch {
      return { ok: false, error: 'Network error while requesting OTP.' };
    }
  }, [authError]);

  const verifyCaptainOtp = useCallback(
    async (mobile: string, otp: string): Promise<VerifyOtpResult> => {
      try {
        const res = await fetch('/api/captain/otp/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mobile, otp }),
        });
        const data = await res.json();
        if (!res.ok) return { ok: false, error: authError(data) ?? 'OTP verification failed.' };
        setCaptainToken(data.token);
        setCaptain(data.captain);
        showToast(`Signed in as ${data.captain.fullName} (${data.captain.badgeId}).`, 'success');
        return { ok: true, captain: data.captain };
      } catch {
        return { ok: false, error: 'Network error while verifying OTP.' };
      }
    },
    [authError, showToast]
  );

  const registerCaptain = useCallback(
    async (input: CaptainRegistrationInput): Promise<RegisterCaptainResult> => {
      try {
        const res = await fetch('/api/captain/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(input),
        });
        const data = await res.json();
        if (!res.ok) return { ok: false, error: data?.error ?? 'Registration failed.' };
        return { ok: true, captain: data.captain, message: data.message };
      } catch {
        return { ok: false, error: 'Network error while registering captain.' };
      }
    },
    []
  );

  const logoutCaptain = useCallback(async () => {
    try {
      if (captainToken) {
        await fetch('/api/captain/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${captainToken}` },
        });
      }
    } catch {
      // Ignore error
    }
    setCaptainToken(null);
    setCaptain(null);
    showToast('Signed out of Lane Captain console.', 'info');
  }, [captainToken, showToast]);

  const setCaptainAvailability = useCallback(
    async (status: CaptainAvailability) => {
      if (!captainToken) return false;
      try {
        const res = await fetch('/api/captain/availability', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${captainToken}`,
          },
          body: JSON.stringify({ availabilityStatus: status }),
        });
        const data = await res.json();
        if (!res.ok) return false;
        if (data.captain) setCaptain(data.captain);
        return true;
      } catch {
        return false;
      }
    },
    [captainToken]
  );

  const fetchCaptainBookings = useCallback(async (): Promise<BookingSummary[]> => {
    if (!captainToken) return [];
    try {
      const res = await fetch('/api/captain/bookings', {
        headers: { Authorization: `Bearer ${captainToken}` },
      });
      if (!res.ok) return [];
      const data = await res.json();
      return Array.isArray(data.bookings) ? data.bookings : [];
    } catch {
      return [];
    }
  }, [captainToken]);

  const verifyCaptainQr = useCallback(
    async (qrToken: string): Promise<QrVerifyResult> => {
      if (!captainToken) return { ok: false, error: 'Sign in as Captain first.' };
      try {
        const res = await fetch('/api/captain/qr/verify', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${captainToken}`,
          },
          body: JSON.stringify({ qrToken }),
        });
        const data = await res.json();
        if (!res.ok) return { ok: false, error: data?.error, code: data?.code, booking: data?.booking };
        return { ok: true, canApprove: data.canApprove, warning: data.warning, booking: data.booking };
      } catch {
        return { ok: false, error: 'Network error verifying QR.' };
      }
    },
    [captainToken]
  );

  const approveCaptainQr = useCallback(
    async (bookingId: string, qrToken: string) => {
      if (!captainToken) return { ok: false, error: 'Sign in as Captain first.' };
      try {
        const res = await fetch('/api/captain/qr/approve', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${captainToken}`,
          },
          body: JSON.stringify({ bookingId, qrToken }),
        });
        const data = await res.json();
        if (!res.ok) return { ok: false, error: data?.error ?? 'Approval failed.' };
        showToast(`Booking ${bookingId} approved!`, 'success');
        syncDriverBookings();
        return { ok: true, booking: data.booking };
      } catch {
        return { ok: false, error: 'Network error approving booking.' };
      }
    },
    [captainToken, showToast, syncDriverBookings]
  );

  const startCaptainParking = useCallback(
    async (bookingId: string) => {
      if (!captainToken) return { ok: false, error: 'Sign in as Captain first.' };
      try {
        const res = await fetch('/api/captain/qr/start', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${captainToken}`,
          },
          body: JSON.stringify({ bookingId }),
        });
        const data = await res.json();
        if (!res.ok) return { ok: false, error: data?.error ?? 'Could not start parking.' };
        showToast(`Parking active for ${bookingId}.`, 'info');
        syncDriverBookings();
        return { ok: true, booking: data.booking };
      } catch {
        return { ok: false, error: 'Network error.' };
      }
    },
    [captainToken, showToast, syncDriverBookings]
  );

  const rejectCaptainQr = useCallback(
    async (bookingId: string, qrToken: string, reason?: string) => {
      if (!captainToken) return { ok: false, error: 'Sign in as Captain first.' };
      try {
        const res = await fetch('/api/captain/qr/reject', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${captainToken}`,
          },
          body: JSON.stringify({ bookingId, qrToken, reason }),
        });
        const data = await res.json();
        if (!res.ok) return { ok: false, error: data?.error ?? 'Rejection failed.' };
        showToast(`Booking ${bookingId} rejected.`, 'info');
        syncDriverBookings();
        return { ok: true, booking: data.booking };
      } catch {
        return { ok: false, error: 'Network error rejecting booking.' };
      }
    },
    [captainToken, showToast, syncDriverBookings]
  );

  const reportStatus = useCallback(
    async (laneId: string, status: CaptainReportStatus, note?: string) => {
      if (!captainToken) {
        showToast('Please sign in as a registered Lane Captain first.', 'error');
        return false;
      }
      try {
        const res = await fetch('/api/report', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${captainToken}`,
          },
          body: JSON.stringify({ laneId, status, note }),
        });
        const data = await res.json();
        if (!res.ok) {
          if (res.status === 401) {
            setCaptainToken(null);
            setCaptain(null);
          }
          showToast(data?.error ?? 'Could not submit lane report.', 'error');
          return false;
        }
        setState(data.state);
        showToast(`Reported ${status} — live maps updated.`, 'success');
        return true;
      } catch {
        showToast('Network error while reporting lane status.', 'error');
        return false;
      }
    },
    [captainToken, showToast]
  );

  const claimReward = useCallback(
    async (phone: string, operator: string) => {
      if (!captainToken) {
        showToast('Sign in as a Lane Captain to claim rewards.', 'error');
        return false;
      }
      try {
        const res = await fetch('/api/admin/claim', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${captainToken}`,
          },
          body: JSON.stringify({ phone, operator }),
        });
        const data = await res.json();
        if (!res.ok) {
          showToast(data?.error ?? 'Could not save reward claim.', 'error');
          return false;
        }
        setState(data.state);
        showToast(`₹${data.claim.amount} recharge queued for ${data.claim.operator}.`, 'success');
        return true;
      } catch {
        showToast('Network error saving reward claim.', 'error');
        return false;
      }
    },
    [captainToken, showToast]
  );

  // ---------------- Driver Check-in & Reservations ----------------
  const checkIn = useCallback(
    async (laneId: string, vehicleType: VehicleType, driverLabel?: string) => {
      try {
        const res = await fetch('/api/checkin', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-device-id': getDeviceId() },
          body: JSON.stringify({ laneId, vehicleType, driverLabel }),
        });
        const data = await res.json();
        if (!res.ok) {
          showToast(authError(data) ?? 'Unable to check in here.', 'error');
          return null;
        }
        setState(data.state);
        setMyActiveIntent(prev => prev?.laneId === laneId && prev.vehicleType === vehicleType ? null : prev);
        setMyCheckInId(data.checkIn.id);
        writeStoredCheckInId(data.checkIn.id);
        showToast(`Checked in (${vehicleType}) at ${data.checkIn.laneName}.`, 'success');
        return data.checkIn as ActiveCheckIn;
      } catch {
        showToast('Network error while checking in.', 'error');
        return null;
      }
    },
    [authError, showToast]
  );

  const checkOut = useCallback(
    async (checkInId: string) => {
      try {
        const res = await fetch('/api/checkout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ checkInId }),
        });
        const data = await res.json();
        if (!res.ok) {
          showToast(res.status === 403 ? t('driver.checkoutDenied') : data?.error ?? 'Could not check out.', 'error');
          return false;
        }
        setState(data.state);
        if (myCheckInId === checkInId) {
          setMyCheckInId(null);
          writeStoredCheckInId(null);
        }
        showToast('Checked out — spot released live.', 'info');
        return true;
      } catch {
        showToast('Network error while checking out.', 'error');
        return false;
      }
    },
    [myCheckInId, showToast, t]
  );

  const checkBookingAvailability = useCallback(
    async (
      laneId: string,
      vehicleType: VehicleType,
      startTime: number,
      endTime: number
    ): Promise<AvailabilityResult> => {
      const qs = new URLSearchParams({
        laneId,
        vehicleType,
        startTime: String(startTime),
        endTime: String(endTime),
      });
      try {
        const res = await fetch(`/api/bookings/availability?${qs.toString()}`);
        const data = await res.json();
        if (!res.ok) {
          return {
            ok: false,
            available: false,
            isLegalForDate: false,
            slotParity: 'EVEN',
            capacity: 0,
            overlapping: 0,
            freeSlots: 0,
            durationMinutes: 0,
            amountInr: 0,
            error: data?.error,
          };
        }
        return data as AvailabilityResult;
      } catch {
        return {
          ok: false,
          available: false,
          isLegalForDate: false,
          slotParity: 'EVEN',
          capacity: 0,
          overlapping: 0,
          freeSlots: 0,
          durationMinutes: 0,
          amountInr: 0,
          error: 'Network error checking availability.',
        };
      }
    },
    []
  );

  const createBooking = useCallback(
    async (input: {
      laneId: string;
      vehicleType: VehicleType;
      vehicleReg: string;
      driverName: string;
      driverMobile: string;
      startTime: number;
      endTime: number;
    }) => {
      try {
        const res = await fetch('/api/bookings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-device-id': getDeviceId() },
          body: JSON.stringify(input),
        });
        const data = await res.json();
        if (res.status === 409 && Array.isArray(data.alternatives)) {
          return { ok: false, error: t('intent.lastSpot'), alternatives: data.alternatives as ComputedLane[] };
        }
        if (!res.ok) return { ok: false, error: authError(data) ?? 'Could not create reservation.' };
        if (data?.state) setState(data.state);
        const full: DriverLocalBooking = { ...data.booking, qrToken: data.qrToken };
        setMyBookings((prev) => {
          const next = [full, ...prev].slice(0, 30);
          writeStoredBookings(next);
          return next;
        });
        showToast(`Booking ${full.id} confirmed! Unique QR pass ready.`, 'success');
        return { ok: true, booking: full };
      } catch {
        return { ok: false, error: 'Network error creating booking.' };
      }
    },
    [authError, showToast, t]
  );

  const markBookingArrived = useCallback(
    async (bookingId: string, qrToken: string) => {
      try {
        const res = await fetch(`/api/bookings/${encodeURIComponent(bookingId)}/arrive`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ qrToken }),
        });
        if (!res.ok) return false;
        await syncDriverBookings();
        showToast('Status updated: Awaiting Parking Verification.', 'info');
        return true;
      } catch {
        return false;
      }
    },
    [showToast, syncDriverBookings]
  );

  const cancelBooking = useCallback(
    async (bookingId: string, qrToken: string) => {
      try {
        const res = await fetch(`/api/bookings/${encodeURIComponent(bookingId)}/cancel`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ qrToken }),
        });
        const data = await res.json();
        if (!res.ok) {
          showToast(data?.error ?? 'Could not cancel booking.', 'error');
          return false;
        }
        if (data?.state) setState(data.state);
        await syncDriverBookings();
        showToast(`Booking ${bookingId} cancelled.`, 'info');
        return true;
      } catch {
        return false;
      }
    },
    [showToast, syncDriverBookings]
  );

  const completeBooking = useCallback(
    async (bookingId: string, qrToken?: string) => {
      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        const token = captainToken ?? adminToken;
        if (!qrToken && token) headers.Authorization = `Bearer ${token}`;
        const res = await fetch(`/api/bookings/${encodeURIComponent(bookingId)}/complete`, {
          method: 'POST',
          headers,
          body: JSON.stringify(qrToken ? { qrToken } : {}),
        });
        const data = await res.json();
        if (!res.ok) {
          showToast(data?.error ?? 'Could not complete parking.', 'error');
          return false;
        }
        if (data?.state) setState(data.state);
        await syncDriverBookings();
        if (data?.penaltyApplied && data?.booking?.penaltyInr) {
          showToast(
            `Completed late — ₹${data.booking.penaltyInr} overstay penalty applied (${data.booking.overdueMinutes}m overdue).`,
            'error'
          );
        } else {
          showToast(`Parking completed for ${bookingId}.`, 'success');
        }
        return true;
      } catch {
        return false;
      }
    },
    [adminToken, captainToken, showToast, syncDriverBookings]
  );

  const checkCaptainMobile = useCallback(async (mobile: string) => {
    try {
      const res = await fetch(`/api/captain/mobile-check?mobile=${encodeURIComponent(mobile)}`, {
        headers: { 'x-device-id': getDeviceId() },
      });
      const data = await res.json();
      if (!res.ok) return { ok: false, registered: false, active: false, error: authError(data) };
      return {
        ok: true,
        registered: Boolean(data.registered),
        active: Boolean(data.active),
        approvalPending: Boolean(data.approvalPending),
      };
    } catch {
      return { ok: false, registered: false, active: false, error: 'Network error checking registration.' };
    }
  }, [authError]);

  const verifyCaptainFirebaseToken = useCallback(
    async (idToken: string): Promise<VerifyOtpResult & { notRegistered?: boolean }> => {
      try {
        const res = await fetch('/api/captain/auth/firebase', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken }),
        });
        const data = await res.json();
        if (!res.ok) {
          return {
            ok: false,
            error: authError(data) ?? 'Firebase OTP verification failed.',
            notRegistered: Boolean(data?.notRegistered),
          };
        }
        setCaptainToken(data.token);
        setCaptain(data.captain);
        showToast(`Signed in as ${data.captain.fullName} (Firebase OTP)`, 'success');
        return { ok: true, captain: data.captain };
      } catch {
        return { ok: false, error: 'Network error verifying Firebase token.' };
      }
    },
    [authError, showToast]
  );

  const payBookingPenalty = useCallback(
    async (bookingId: string, qrToken: string) => {
      try {
        const res = await fetch(`/api/bookings/${encodeURIComponent(bookingId)}/pay-penalty`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ qrToken }),
        });
        const data = await res.json();
        if (!res.ok) {
          showToast(data?.error ?? 'Could not pay penalty.', 'error');
          return false;
        }
        await syncDriverBookings();
        showToast(`Penalty cleared for ${bookingId}.`, 'success');
        return true;
      } catch {
        return false;
      }
    },
    [showToast, syncDriverBookings]
  );

  const waiveAdminPenalty = useCallback(
    async (bookingId: string) => {
      if (!adminToken) return false;
      try {
        const res = await fetch(`/api/admin/bookings/${encodeURIComponent(bookingId)}/waive-penalty`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${adminToken}` },
        });
        const data = await res.json();
        if (!res.ok) {
          showToast(data?.error ?? 'Could not waive penalty.', 'error');
          return false;
        }
        await syncDriverBookings();
        showToast(`Penalty waived for ${bookingId}.`, 'info');
        return true;
      } catch {
        return false;
      }
    },
    [adminToken, showToast, syncDriverBookings]
  );

  const simulateAdminBookingExpiry = useCallback(
    async (bookingId: string) => {
      if (!adminToken) return false;
      try {
        const res = await fetch(`/api/admin/bookings/${encodeURIComponent(bookingId)}/simulate-expiry`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({ overdueMinutes: 18 }),
        });
        const data = await res.json();
        if (!res.ok) {
          showToast(data?.error ?? 'Could not simulate expiry.', 'error');
          return false;
        }
        await syncDriverBookings();
        showToast(
          `Simulated expiry on ${bookingId} — ₹${data.booking?.penaltyInr ?? 0} penalty applied.`,
          'info'
        );
        return true;
      } catch {
        return false;
      }
    },
    [adminToken, showToast, syncDriverBookings]
  );

  // ---------------- Admin Auth & Management ----------------
  const setupAdmin = useCallback(async (passcode: string) => {
    try {
      const res = await fetch('/api/admin/auth/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode }),
      });
      const data = await res.json();
      if (!res.ok) return { ok: false, error: data?.error ?? 'Setup failed.' };
      setAdminToken(data.token);
      setAdminAuth({ configured: true, envManaged: false, authenticated: true });
      showToast('Admin passcode created and signed in.', 'success');
      return { ok: true };
    } catch {
      return { ok: false, error: 'Network error during admin setup.' };
    }
  }, [showToast]);

  const loginAdmin = useCallback(async (passcode: string) => {
    try {
      const res = await fetch('/api/admin/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode }),
      });
      const data = await res.json();
      if (!res.ok) return { ok: false, error: authError(data) ?? 'Invalid passcode.' };
      setAdminToken(data.token);
      setAdminAuth((prev) => ({ ...prev, configured: true, authenticated: true }));
      showToast('Signed in to Admin Dashboard.', 'success');
      return { ok: true };
    } catch {
      return { ok: false, error: 'Network error signing in.' };
    }
  }, [authError, showToast]);

  const loginDemoAdmin = useCallback(async (passcode: string) => {
    try {
      const res = await fetch('/api/demo/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode }),
      });
      const data = await res.json();
      if (!res.ok) return { ok: false, error: authError(data) ?? 'Invalid demo passcode.' };
      setAdminToken(data.token);
      setAdminAuth((prev) => ({ ...prev, authenticated: true }));
      showToast('Signed in to Demo Admin mode.', 'success');
      return { ok: true };
    } catch {
      return { ok: false, error: 'Network error signing in.' };
    }
  }, [authError, showToast]);

  const loginDemoCaptain = useCallback(async () => {
    try {
      const res = await fetch('/api/demo/captain/login', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) return { ok: false, error: data?.error ?? 'Demo captain unavailable.' };
      setCaptainToken(data.token);
      setCaptain(data.captain);
      showToast(`Demo only: signed in as ${data.captain.fullName}`, 'info');
      return { ok: true };
    } catch {
      return { ok: false, error: 'Network error starting demo captain.' };
    }
  }, [showToast]);

  const logoutAdmin = useCallback(async () => {
    try {
      if (adminToken) {
        await fetch('/api/admin/auth/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${adminToken}` },
        });
      }
    } catch {
      // Ignore error
    }
    setAdminToken(null);
    setAdminAuth((prev) => ({ ...prev, authenticated: false }));
    showToast('Signed out of Admin Dashboard.', 'info');
  }, [adminToken, showToast]);

  const fetchCaptains = useCallback(async (): Promise<CaptainProfile[]> => {
    if (!adminToken) return [];
    try {
      const res = await fetch('/api/admin/captains', {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (!res.ok) return [];
      const data = await res.json();
      return Array.isArray(data.captains) ? data.captains : [];
    } catch {
      return [];
    }
  }, [adminToken]);

  const addAdminCaptain = useCallback(
    async (input: CaptainRegistrationInput) => {
      if (!adminToken) return { ok: false, error: 'Admin sign-in required.' };
      try {
        const res = await fetch('/api/admin/captains', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify(input),
        });
        const data = await res.json();
        if (!res.ok) return { ok: false, error: data?.error ?? 'Could not add Captain.' };
        showToast(`Captain ${data.captain.fullName} added.`, 'success');
        return { ok: true };
      } catch {
        return { ok: false, error: 'Network error adding Captain.' };
      }
    },
    [adminToken, showToast]
  );

  const updateAdminCaptain = useCallback(
    async (
      id: string,
      patch: Partial<{
        fullName: string;
        assignedLaneId: string;
        shift: CaptainShift;
        address: string;
        upiOperator: TelecomOperator;
        isActive: boolean;
        availabilityStatus: CaptainAvailability;
      }>
    ) => {
      if (!adminToken) return { ok: false, error: 'Admin sign-in required.' };
      try {
        const res = await fetch(`/api/admin/captains/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify(patch),
        });
        const data = await res.json();
        if (!res.ok) return { ok: false, error: data?.error ?? 'Update failed.' };
        showToast('Captain record updated.', 'success');
        return { ok: true };
      } catch {
        return { ok: false, error: 'Network error updating Captain.' };
      }
    },
    [adminToken, showToast]
  );

  const fetchAdminBookings = useCallback(async (): Promise<BookingSummary[]> => {
    if (!adminToken) return [];
    try {
      const res = await fetch('/api/admin/bookings', {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (!res.ok) return [];
      const data = await res.json();
      return Array.isArray(data.bookings) ? data.bookings : [];
    } catch {
      return [];
    }
  }, [adminToken]);

  const fetchAdminAuditLogs = useCallback(async (): Promise<AuditLogEntry[]> => {
    if (!adminToken) return [];
    try {
      const res = await fetch('/api/admin/audit-logs', {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (!res.ok) return [];
      const data = await res.json();
      return Array.isArray(data.logs) ? data.logs : [];
    } catch {
      return [];
    }
  }, [adminToken]);

  const fetchParkingRecords = useCallback(async (): Promise<{
    retentionDays: number;
    records: ParkingRecord[];
  }> => {
    const token = adminToken ?? captainToken;
    if (!token) return { retentionDays: 7, records: [] };
    try {
      const res = await fetch('/api/parking-records?limit=100', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return { retentionDays: 7, records: [] };
      const data = await res.json();
      return {
        retentionDays: typeof data.retentionDays === 'number' ? data.retentionDays : 7,
        records: Array.isArray(data.records) ? data.records : [],
      };
    } catch {
      return { retentionDays: 7, records: [] };
    }
  }, [adminToken, captainToken]);

  const setParityOverride = useCallback(
    async (override: ParityOverride) => {
      if (!adminToken) {
        showToast('Sign in to Admin to change global Odd/Even rules.', 'error');
        return false;
      }
      try {
        const res = await fetch('/api/admin/parity', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({ override }),
        });
        const data = await res.json();
        if (!res.ok) {
          showToast(data?.error ?? 'Failed to update day rule.', 'error');
          return false;
        }
        setState(data.state);
        showToast(`Day rule set to ${override} (${data.state.effectiveParity} Day active).`, 'info');
        return true;
      } catch {
        showToast('Network error updating Odd/Even rule.', 'error');
        return false;
      }
    },
    [adminToken, showToast]
  );

  const createAdminLane = useCallback(
    async (input: CreateLaneInput): Promise<{ ok: boolean; laneId?: string; error?: string }> => {
      if (!adminToken) {
        return { ok: false, error: 'Sign in to Admin to add a new side lane.' };
      }
      try {
        const res = await fetch('/api/admin/lanes', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify(input),
        });
        const data = await res.json();
        if (!res.ok) {
          return { ok: false, error: data?.error ?? 'Could not create lane.' };
        }
        if (data.state) setState(data.state);
        showToast(`Added "${input.name}" successfully.`, 'success');
        return { ok: true, laneId: data?.lane?.id };
      } catch {
        return { ok: false, error: 'Network error while creating lane.' };
      }
    },
    [adminToken, showToast]
  );

  const updateAdminLaneFee = useCallback(
    async (laneId: string, patch: { feeType: FeeType; feeNote?: string; feeVerified: boolean }) => {
      if (!adminToken) {
        showToast('Sign in to Admin to update lane fees.', 'error');
        return false;
      }
      try {
        const res = await fetch(`/api/admin/lanes/${encodeURIComponent(laneId)}/fee`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify(patch),
        });
        const data = await res.json();
        if (!res.ok) {
          showToast(data?.error ?? 'Failed to update lane fee.', 'error');
          return false;
        }
        if (data.state) setState(data.state);
        showToast('Lane fee settings saved.', 'success');
        return true;
      } catch {
        showToast('Network error updating lane fee.', 'error');
        return false;
      }
    },
    [adminToken, showToast]
  );

  const uploadAdminLanePhoto = useCallback(
    async (laneId: string, file: Blob, caption: string) => {
      if (!adminToken) return { ok: false, error: 'Admin sign-in required.' };
      try {
        const form = new FormData();
        form.append('caption', caption);
        form.append('photo', file, 'lane.jpg');
        const res = await fetch(`/api/admin/lanes/${encodeURIComponent(laneId)}/photos`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${adminToken}` },
          body: form,
        });
        const data = await res.json();
        if (!res.ok) return { ok: false, error: data?.error ?? 'Photo upload failed.' };
        if (data.state) setState(data.state);
        showToast('Lane photo uploaded.', 'success');
        return { ok: true };
      } catch {
        return { ok: false, error: 'Network error uploading photo.' };
      }
    },
    [adminToken, showToast]
  );

  const deleteAdminLanePhoto = useCallback(
    async (laneId: string, photoUrl: string) => {
      if (!adminToken) return false;
      try {
        const res = await fetch(`/api/admin/lanes/${encodeURIComponent(laneId)}/photos`, {
          method: 'DELETE',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({ photoUrl }),
        });
        const data = await res.json();
        if (!res.ok) {
          showToast(data?.error ?? 'Failed to remove photo.', 'error');
          return false;
        }
        if (data.state) setState(data.state);
        showToast('Lane photo removed.', 'info');
        return true;
      } catch {
        showToast('Network error removing photo.', 'error');
        return false;
      }
    },
    [adminToken, showToast]
  );

  const resetDemo = useCallback(async () => {
    if (!adminToken) {
      showToast('Sign in to Admin to reset demo lanes.', 'error');
      return false;
    }
    try {
      const res = await fetch('/api/admin/reset', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data?.error ?? 'Failed to reset demo.', 'error');
        return false;
      }
      setState(data.state);
      setMyCheckInId(null);
      writeStoredCheckInId(null);
      showToast('Nagpur demo lanes reset to baseline.', 'info');
      return true;
    } catch {
      showToast('Network error resetting demo.', 'error');
      return false;
    }
  }, [adminToken, showToast]);

  const sendWhatsAppMock = useCallback(async (payload: WhatsAppRequest) => {
    try {
      const res = await fetch('/api/whatsapp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-device-id': getDeviceId() },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        if (data?.retryAfterSec) showToast(authError(data) ?? 'Rate limited.', 'error');
        return null;
      }
      const result = await res.json();
      if (result.intent) rememberIntent(result.intent);
      return result as WhatsAppResponse;
    } catch {
      return null;
    }
  }, [authError, rememberIntent, showToast]);

  const value: GullyPassContextValue = {
    registerLaneIntent,
    cancelLaneIntent,
    rememberIntent,
    myActiveIntent,
    state,
    connected,
    lastUpdatedAt,
    loading,
    error,
    myCheckIn,
    myBookings,
    captain,
    adminAuth,
    demoConfig,
    toast,
    clearToast,
    sendCaptainOtp,
    verifyCaptainOtp,
    checkCaptainMobile,
    verifyCaptainFirebaseToken,
    registerCaptain,
    logoutCaptain,
    setCaptainAvailability,
    fetchCaptainBookings,
    verifyCaptainQr,
    approveCaptainQr,
    startCaptainParking,
    rejectCaptainQr,
    reportStatus,
    claimReward,
    checkIn,
    checkOut,
    checkBookingAvailability,
    createBooking,
    markBookingArrived,
    cancelBooking,
    completeBooking,
    payBookingPenalty,
    refreshAdminAuth,
    setupAdmin,
    loginAdmin,
    loginDemoAdmin,
    loginDemoCaptain,
    refreshDemoConfig,
    logoutAdmin,
    fetchCaptains,
    addAdminCaptain,
    updateAdminCaptain,
    fetchAdminBookings,
    waiveAdminPenalty,
    simulateAdminBookingExpiry,
    fetchAdminAuditLogs,
    fetchParkingRecords,
    setParityOverride,
    createAdminLane,
    updateAdminLaneFee,
    uploadAdminLanePhoto,
    deleteAdminLanePhoto,
    resetDemo,
    sendWhatsAppMock,
  };

  return <GullyPassContext.Provider value={value}>{children}</GullyPassContext.Provider>;
}

export function useGullyPass(): GullyPassContextValue {
  const ctx = useContext(GullyPassContext);
  if (!ctx) throw new Error('useGullyPass must be used within GullyPassProvider');
  return ctx;
}
