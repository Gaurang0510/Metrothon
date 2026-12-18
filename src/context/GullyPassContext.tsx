import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type {
  ActiveCheckIn,
  CaptainProfile,
  CaptainRegistrationInput,
  CaptainReportStatus,
  ParityOverride,
  ParkingRecord,
  ServerStateSnapshot,
  VehicleType,
  WhatsAppRequest,
  WhatsAppResponse,
} from '../types';

const MY_CHECKIN_KEY = 'gullypass_my_checkin_id';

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

interface GullyPassContextValue {
  state: ServerStateSnapshot | null;
  connected: boolean;
  loading: boolean;
  error: string | null;
  myCheckIn: ActiveCheckIn | null;
  captain: CaptainProfile | null;
  toast: { message: string; tone: 'success' | 'error' | 'info' } | null;
  clearToast: () => void;
  sendCaptainOtp: (mobile: string) => Promise<SendOtpResult>;
  verifyCaptainOtp: (mobile: string, otp: string) => Promise<VerifyOtpResult>;
  registerCaptain: (input: CaptainRegistrationInput) => Promise<RegisterCaptainResult>;
  logoutCaptain: () => Promise<void>;
  fetchCaptains: () => Promise<CaptainProfile[]>;
  fetchParkingRecords: () => Promise<{ retentionDays: number; records: ParkingRecord[] }>;
  reportStatus: (laneId: string, status: CaptainReportStatus, note?: string) => Promise<boolean>;
  checkIn: (laneId: string, vehicleType: VehicleType, driverLabel?: string) => Promise<ActiveCheckIn | null>;
  checkOut: (checkInId: string) => Promise<boolean>;
  setParityOverride: (override: ParityOverride) => Promise<boolean>;
  claimReward: (phone: string, operator: string) => Promise<boolean>;
  resetDemo: () => Promise<boolean>;
  sendWhatsAppMock: (payload: WhatsAppRequest) => Promise<WhatsAppResponse | null>;
}

const GullyPassContext = createContext<GullyPassContextValue | null>(null);

function readStoredCheckInId(): string | null {
  try {
    return window.localStorage.getItem(MY_CHECKIN_KEY);
  } catch {
    return null;
  }
}

function writeStoredCheckInId(id: string | null): void {
  try {
    if (id) {
      window.localStorage.setItem(MY_CHECKIN_KEY, id);
    } else {
      window.localStorage.removeItem(MY_CHECKIN_KEY);
    }
  } catch {
    // Ignore storage errors safely
  }
}

export function GullyPassProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<ServerStateSnapshot | null>(null);
  const [connected, setConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [myCheckInId, setMyCheckInId] = useState<string | null>(() => readStoredCheckInId());

  // Captain session token stays strictly in React memory (never persisted to localStorage)
  const [captain, setCaptain] = useState<CaptainProfile | null>(null);
  const [captainToken, setCaptainToken] = useState<string | null>(null);

  const [toast, setToast] = useState<{ message: string; tone: 'success' | 'error' | 'info' } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((message: string, tone: 'success' | 'error' | 'info' = 'success') => {
    setToast({ message, tone });
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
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

  useEffect(() => {
    let isCancelled = false;
    let eventSource: EventSource | null = null;
    let reconnectTimer: number | null = null;

    async function fetchInitial() {
      try {
        const res = await fetch('/api/state');
        if (!res.ok) throw new Error('Unable to load live lane data');
        const data = (await res.json()) as ServerStateSnapshot;
        if (!isCancelled) {
          setState(data);
          setLoading(false);
          setError(null);
        }
      } catch (err) {
        if (!isCancelled) {
          setError(err instanceof Error ? err.message : 'Network error');
          setLoading(false);
        }
      }
    }

    function connectStream() {
      if (isCancelled) return;
      eventSource = new EventSource('/api/stream');

      eventSource.addEventListener('state', (event) => {
        try {
          const parsed = JSON.parse((event as MessageEvent).data) as ServerStateSnapshot;
          if (!isCancelled) {
            setState(parsed);
            setConnected(true);
            setLoading(false);
            setError(null);
          }
        } catch {
          // Ignore malformed SSE payload
        }
      });

      eventSource.onopen = () => {
        if (!isCancelled) setConnected(true);
      };

      eventSource.onerror = () => {
        if (isCancelled) return;
        setConnected(false);
        eventSource?.close();
        if (reconnectTimer) window.clearTimeout(reconnectTimer);
        reconnectTimer = window.setTimeout(connectStream, 2500);
      };
    }

    fetchInitial();
    connectStream();

    return () => {
      isCancelled = true;
      eventSource?.close();
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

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

  const sendCaptainOtp = useCallback(async (mobile: string): Promise<SendOtpResult> => {
    try {
      const res = await fetch('/api/captain/otp/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mobile }),
      });
      const data = await res.json();
      if (!res.ok) {
        return {
          ok: false,
          error: data?.error ?? 'Could not send OTP.',
          notRegistered: Boolean(data?.notRegistered),
        };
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
  }, []);

  const verifyCaptainOtp = useCallback(
    async (mobile: string, otp: string): Promise<VerifyOtpResult> => {
      try {
        const res = await fetch('/api/captain/otp/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mobile, otp }),
        });
        const data = await res.json();
        if (!res.ok) {
          return { ok: false, error: data?.error ?? 'OTP verification failed.' };
        }
        setCaptainToken(data.token);
        setCaptain(data.captain);
        showToast(`Signed in as ${data.captain.fullName} (${data.captain.badgeId}).`, 'success');
        return { ok: true, captain: data.captain };
      } catch {
        return { ok: false, error: 'Network error while verifying OTP.' };
      }
    },
    [showToast]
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
        if (!res.ok) {
          return { ok: false, error: data?.error ?? 'Registration failed.' };
        }
        showToast(`Captain registered (${data.captain.badgeId}). Sign in with OTP.`, 'success');
        return { ok: true, captain: data.captain, message: data.message };
      } catch {
        return { ok: false, error: 'Network error while registering captain.' };
      }
    },
    [showToast]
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
      // Clear local session regardless of network outcome
    }
    setCaptainToken(null);
    setCaptain(null);
    showToast('Signed out of Lane Captain console.', 'info');
  }, [captainToken, showToast]);

  const fetchCaptains = useCallback(async (): Promise<CaptainProfile[]> => {
    try {
      const res = await fetch('/api/admin/captains');
      if (!res.ok) return [];
      const data = await res.json();
      return Array.isArray(data.captains) ? data.captains : [];
    } catch {
      return [];
    }
  }, []);

  const fetchParkingRecords = useCallback(async (): Promise<{
    retentionDays: number;
    records: ParkingRecord[];
  }> => {
    try {
      const res = await fetch('/api/parking-records?limit=100');
      if (!res.ok) return { retentionDays: 7, records: [] };
      const data = await res.json();
      return {
        retentionDays: typeof data.retentionDays === 'number' ? data.retentionDays : 7,
        records: Array.isArray(data.records) ? data.records : [],
      };
    } catch {
      return { retentionDays: 7, records: [] };
    }
  }, []);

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
        showToast(`Reported ${status} — saved to 7-day log & live maps updated.`, 'success');
        return true;
      } catch {
        showToast('Network error while reporting lane status.', 'error');
        return false;
      }
    },
    [captainToken, showToast]
  );

  const checkIn = useCallback(
    async (laneId: string, vehicleType: VehicleType, driverLabel?: string) => {
      try {
        const res = await fetch('/api/checkin', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ laneId, vehicleType, driverLabel }),
        });
        const data = await res.json();
        if (!res.ok) {
          showToast(data?.error ?? 'Unable to check in here.', 'error');
          return null;
        }
        setState(data.state);
        setMyCheckInId(data.checkIn.id);
        writeStoredCheckInId(data.checkIn.id);
        showToast(`Checked in (${vehicleType}) at ${data.checkIn.laneName}.`, 'success');
        return data.checkIn as ActiveCheckIn;
      } catch {
        showToast('Network error while checking in.', 'error');
        return null;
      }
    },
    [showToast]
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
          showToast(data?.error ?? 'Could not check out.', 'error');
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
    [myCheckInId, showToast]
  );

  const setParityOverride = useCallback(
    async (override: ParityOverride) => {
      try {
        const res = await fetch('/api/admin/parity', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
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
    [showToast]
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

  const resetDemo = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/reset', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        showToast('Failed to reset demo.', 'error');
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
  }, [showToast]);

  const sendWhatsAppMock = useCallback(async (payload: WhatsAppRequest) => {
    try {
      const res = await fetch('/api/whatsapp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) return null;
      return (await res.json()) as WhatsAppResponse;
    } catch {
      return null;
    }
  }, []);

  const value: GullyPassContextValue = {
    state,
    connected,
    loading,
    error,
    myCheckIn,
    captain,
    toast,
    clearToast,
    sendCaptainOtp,
    verifyCaptainOtp,
    registerCaptain,
    logoutCaptain,
    fetchCaptains,
    fetchParkingRecords,
    reportStatus,
    checkIn,
    checkOut,
    setParityOverride,
    claimReward,
    resetDemo,
    sendWhatsAppMock,
  };

  return <GullyPassContext.Provider value={value}>{children}</GullyPassContext.Provider>;
}

export function useGullyPass(): GullyPassContextValue {
  const ctx = useContext(GullyPassContext);
  if (!ctx) {
    throw new Error('useGullyPass must be used within GullyPassProvider');
  }
  return ctx;
}
