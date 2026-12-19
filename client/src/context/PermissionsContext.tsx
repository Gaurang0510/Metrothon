import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';
import { Bell, CheckCircle2, LocateFixed, Navigation, ShieldAlert, XCircle } from 'lucide-react';
import { Drawer } from '../components/ui/Drawer';

export interface UserCoords {
  lat: number;
  lng: number;
  accuracy: number;
  timestamp: number;
}

export type PermissionStateValue = 'prompt' | 'granted' | 'denied' | 'unsupported';

interface PermissionsContextValue {
  userCoords: UserCoords | null;
  locating: boolean;
  locationPermission: PermissionStateValue;
  watchingLocation: boolean;
  locationError: string | null;
  permissionsDrawerOpen: boolean;
  requestLocation: (opts?: { highAccuracy?: boolean }) => Promise<UserCoords | null>;
  startWatchingLocation: () => void;
  stopWatchingLocation: () => void;
  openPermissionsDrawer: () => void;
  closePermissionsDrawer: () => void;
}

const PermissionsContext = createContext<PermissionsContextValue | null>(null);

function normalizeCoords(pos: GeolocationPosition): UserCoords {
  return {
    lat: pos.coords.latitude,
    lng: pos.coords.longitude,
    accuracy: Math.max(1, Math.round(pos.coords.accuracy)),
    timestamp: pos.timestamp || Date.now(),
  };
}

function mapGeoError(err: GeolocationPositionError): string {
  switch (err.code) {
    case err.PERMISSION_DENIED:
      return 'Location permission denied. Enable it in your browser site settings or pick a hub below.';
    case err.POSITION_UNAVAILABLE:
      return 'GPS signal unavailable right now. Pick a Nagpur area manually below.';
    case err.TIMEOUT:
      return 'Location lookup timed out. Try again or pick a hub manually.';
    default:
      return 'Could not determine your location. Search any Nagpur area manually.';
  }
}

export function PermissionsProvider({ children }: { children: ReactNode }) {
  const [userCoords, setUserCoords] = useState<UserCoords | null>(null);
  const [locating, setLocating] = useState(false);
  const [watchingLocation, setWatchingLocation] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [locationPermission, setLocationPermission] = useState<PermissionStateValue>(() =>
    typeof navigator !== 'undefined' && 'geolocation' in navigator ? 'prompt' : 'unsupported'
  );
  const [notifPermission, setNotifPermission] = useState<PermissionStateValue>(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    return Notification.permission === 'default' ? 'prompt' : Notification.permission;
  });
  const [permissionsDrawerOpen, setPermissionsDrawerOpen] = useState(false);
  const watchIdRef = useRef<number | null>(null);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('permissions' in navigator)) return;
    let active = true;
    navigator.permissions
      .query({ name: 'geolocation' })
      .then((status) => {
        if (!active) return;
        setLocationPermission(status.state);
        status.onchange = () => {
          if (active) setLocationPermission(status.state);
        };
      })
      .catch(() => {
        // Older browsers may reject permissions.query for geolocation
      });
    return () => {
      active = false;
    };
  }, []);

  const stopWatchingLocation = useCallback(() => {
    if (watchIdRef.current !== null && typeof navigator !== 'undefined' && 'geolocation' in navigator) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setWatchingLocation(false);
  }, []);

  useEffect(() => {
    return () => {
      stopWatchingLocation();
    };
  }, [stopWatchingLocation]);

  const requestLocation = useCallback(
    (opts?: { highAccuracy?: boolean }): Promise<UserCoords | null> => {
      if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
        setLocationPermission('unsupported');
        setLocationError('Location is not supported in this browser. Search any Nagpur area manually.');
        return Promise.resolve(null);
      }

      setLocating(true);
      setLocationError(null);

      return new Promise((resolve) => {
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            const coords = normalizeCoords(pos);
            setUserCoords(coords);
            setLocationPermission('granted');
            setLocating(false);
            resolve(coords);
          },
          (err) => {
            if (err.code === err.PERMISSION_DENIED) {
              setLocationPermission('denied');
            }
            setLocationError(mapGeoError(err));
            setLocating(false);
            resolve(null);
          },
          {
            enableHighAccuracy: Boolean(opts?.highAccuracy),
            timeout: 8000,
            maximumAge: 15000,
          }
        );
      });
    },
    []
  );

  const startWatchingLocation = useCallback(() => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setLocationPermission('unsupported');
      return;
    }
    stopWatchingLocation();
    setLocationError(null);
    const id = navigator.geolocation.watchPosition(
      (pos) => {
        setUserCoords(normalizeCoords(pos));
        setLocationPermission('granted');
        setWatchingLocation(true);
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          setLocationPermission('denied');
        }
        setLocationError(mapGeoError(err));
        setWatchingLocation(false);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 5000 }
    );
    watchIdRef.current = id;
    setWatchingLocation(true);
  }, [stopWatchingLocation]);

  const requestNotifications = useCallback(async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setNotifPermission('unsupported');
      return;
    }
    try {
      const result = await Notification.requestPermission();
      setNotifPermission(result === 'default' ? 'prompt' : result);
    } catch {
      setNotifPermission('denied');
    }
  }, []);

  const openPermissionsDrawer = useCallback(() => setPermissionsDrawerOpen(true), []);
  const closePermissionsDrawer = useCallback(() => setPermissionsDrawerOpen(false), []);

  const value = useMemo(
    () => ({
      userCoords,
      locating,
      locationPermission,
      watchingLocation,
      locationError,
      permissionsDrawerOpen,
      requestLocation,
      startWatchingLocation,
      stopWatchingLocation,
      openPermissionsDrawer,
      closePermissionsDrawer,
    }),
    [
      userCoords,
      locating,
      locationPermission,
      watchingLocation,
      locationError,
      permissionsDrawerOpen,
      requestLocation,
      startWatchingLocation,
      stopWatchingLocation,
      openPermissionsDrawer,
      closePermissionsDrawer,
    ]
  );

  const badge = (state: PermissionStateValue) => {
    if (state === 'granted') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[var(--pe-free-bg)] border border-[var(--pe-free-border)] text-[var(--pe-free-ink)] text-[11px] font-semibold">
          <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
          Allowed
        </span>
      );
    }
    if (state === 'denied') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[var(--pe-err-bg)] border border-[var(--pe-err-border)] text-[var(--pe-err-ink)] text-[11px] font-semibold">
          <XCircle className="w-3 h-3" aria-hidden="true" />
          Blocked
        </span>
      );
    }
    if (state === 'unsupported') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full glass-inset text-[var(--pe-ink-muted)] text-[11px] font-semibold">
          Unavailable
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[var(--pe-warn-bg)] border border-[var(--pe-warn-border)] text-[var(--pe-warn-ink)] text-[11px] font-semibold">
        <ShieldAlert className="w-3 h-3" aria-hidden="true" />
        Not Set
      </span>
    );
  };

  return (
    <PermissionsContext.Provider value={value}>
      {children}

      <Drawer
        open={permissionsDrawerOpen}
        onClose={closePermissionsDrawer}
        title="Device Permissions"
        subtitle="Control optional GPS location & browser alerts"
      >
        <div className="flex flex-col gap-3.5">
          {/* Location permission card */}
          <div className="glass-inset rounded-2xl p-4 flex flex-col gap-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-full bg-[var(--pe-free-bg)] text-[#10b981] flex items-center justify-center shrink-0">
                  <LocateFixed className="w-4 h-4" aria-hidden="true" />
                </div>
                <div>
                  <h3 className="text-title-md text-[var(--pe-ink)]">Location (GPS)</h3>
                  <p className="text-[12px] text-[var(--pe-ink-muted)]">
                    Sort parking lanes by real distance from you
                  </p>
                </div>
              </div>
              {badge(locationPermission)}
            </div>

            {userCoords && (
              <p className="text-[11px] font-mono text-[var(--pe-ink-muted)] tabular-nums">
                {userCoords.lat.toFixed(5)}, {userCoords.lng.toFixed(5)} (±{userCoords.accuracy}m)
              </p>
            )}

            {locationError && (
              <p className="text-[12px] text-[var(--pe-err-ink)]">{locationError}</p>
            )}

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={locating || locationPermission === 'unsupported'}
                onClick={() => {
                  requestLocation({ highAccuracy: true });
                }}
                className="flex-1 min-h-[40px] px-4 text-label-sm glass-cta disabled:opacity-45"
              >
                {locating ? 'Locating...' : locationPermission === 'granted' ? 'Refresh GPS' : 'Allow Location'}
              </button>
              {locationPermission === 'granted' && (
                <button
                  type="button"
                  onClick={watchingLocation ? stopWatchingLocation : startWatchingLocation}
                  className={`min-h-[40px] inline-flex items-center gap-1.5 px-4 rounded-full text-label-sm font-semibold border ${
                    watchingLocation
                      ? 'bg-[#10b981] border-[#10b981] text-[#062118]'
                      : 'glass-pill text-[var(--pe-ink)]'
                  }`}
                >
                  <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{watchingLocation ? 'Stop Live' : 'Live Track'}</span>
                </button>
              )}
            </div>
          </div>

          {/* Notifications card */}
          <div className="glass-inset rounded-2xl p-4 flex flex-col gap-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-full bg-[var(--pe-free-bg)] text-[#10b981] flex items-center justify-center shrink-0">
                  <Bell className="w-4 h-4" aria-hidden="true" />
                </div>
                <div>
                  <h3 className="text-title-md text-[var(--pe-ink)]">Browser Alerts</h3>
                  <p className="text-[12px] text-[var(--pe-ink-muted)]">
                    Optional alerts for expiry & check-out reminders
                  </p>
                </div>
              </div>
              {badge(notifPermission)}
            </div>

            {notifPermission !== 'granted' && notifPermission !== 'unsupported' && (
              <button
                type="button"
                onClick={requestNotifications}
                className="min-h-[40px] px-4 rounded-full glass-pill text-label-sm font-semibold text-[var(--pe-ink)] hover:bg-[var(--pe-surface-subtle)]"
              >
                {notifPermission === 'denied' ? 'Blocked in Browser Settings' : 'Enable Alerts'}
              </button>
            )}
          </div>

          <p className="text-[11px] text-[var(--pe-ink-muted)] px-1 leading-relaxed">
            Location is strictly optional — if blocked or skipped, you can always search Sitabuldi,
            Dharampeth, or Sadar manually. Camera access is requested only when a Captain opens the
            QR scanner.
          </p>
        </div>
      </Drawer>
    </PermissionsContext.Provider>
  );
}

export function usePermissions(): PermissionsContextValue {
  const ctx = useContext(PermissionsContext);
  if (!ctx) throw new Error('usePermissions must be used within PermissionsProvider');
  return ctx;
}
