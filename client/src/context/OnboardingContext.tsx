import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

export type OnboardingRole = 'driver' | 'captain' | 'admin';

function storageKey(role: OnboardingRole): string {
  return `parkease_onboarding_${role}_v1`;
}

export function isOnboardingDone(role: OnboardingRole): boolean {
  try {
    return window.localStorage.getItem(storageKey(role)) === 'done';
  } catch {
    return false;
  }
}

export function markOnboardingDone(role: OnboardingRole): void {
  try {
    window.localStorage.setItem(storageKey(role), 'done');
  } catch {
    // Ignore storage quota / privacy errors
  }
}

export function resetOnboarding(role: OnboardingRole): void {
  try {
    window.localStorage.removeItem(storageKey(role));
  } catch {
    // Ignore storage errors
  }
}

interface OnboardingContextValue {
  activeRole: OnboardingRole | null;
  helpOpen: boolean;
  openTour: (role: OnboardingRole) => void;
  closeTour: (markDone?: boolean) => void;
  maybeAutoOpen: (role: OnboardingRole) => void;
  openHelp: () => void;
  closeHelp: () => void;
}

const OnboardingContext = createContext<OnboardingContextValue | null>(null);

export function OnboardingProvider({ children }: { children: ReactNode }) {
  const [activeRole, setActiveRole] = useState<OnboardingRole | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);

  const openTour = useCallback((role: OnboardingRole) => {
    setHelpOpen(false);
    setActiveRole(role);
  }, []);

  const closeTour = useCallback(
    (markDone = true) => {
      if (markDone && activeRole) {
        markOnboardingDone(activeRole);
      }
      setActiveRole(null);
    },
    [activeRole]
  );

  const maybeAutoOpen = useCallback((role: OnboardingRole) => {
    if (!isOnboardingDone(role)) {
      setActiveRole((curr) => curr ?? role);
    }
  }, []);

  const openHelp = useCallback(() => setHelpOpen(true), []);
  const closeHelp = useCallback(() => setHelpOpen(false), []);

  const value = useMemo(
    () => ({ activeRole, helpOpen, openTour, closeTour, maybeAutoOpen, openHelp, closeHelp }),
    [activeRole, helpOpen, openTour, closeTour, maybeAutoOpen, openHelp, closeHelp]
  );

  return <OnboardingContext.Provider value={value}>{children}</OnboardingContext.Provider>;
}

export function useOnboarding(): OnboardingContextValue {
  const ctx = useContext(OnboardingContext);
  if (!ctx) throw new Error('useOnboarding must be used within OnboardingProvider');
  return ctx;
}
