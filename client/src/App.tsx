import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { GullyPassProvider, useGullyPass } from './context/GullyPassContext';
import { OnboardingProvider } from './context/OnboardingContext';
import { PermissionsProvider } from './context/PermissionsContext';
import { TopNav } from './components/TopNav';
import { MobileBottomNav } from './components/MobileBottomNav';
import { OnboardingTour } from './components/OnboardingTour';
import { HelpModal } from './components/HelpModal';
import { DriverPage } from './pages/DriverPage';
import { CaptainPage } from './pages/CaptainPage';
import { CaptainLoginPage } from './pages/CaptainLoginPage';
import { AdminPage } from './pages/AdminPage';
import { DemoPage } from './pages/DemoPage';

function ToastBanner() {
  const { toast, clearToast } = useGullyPass();
  if (!toast) return null;

  const toneClass =
    toast.tone === 'error'
      ? 'bg-[#dc2626]/90 border-[#f87171]/40 text-white'
      : toast.tone === 'info'
        ? 'glass-strong text-[var(--pe-ink)]'
        : 'bg-[#087f5b]/92 border-[#6ee7b7]/40 text-white';

  return (
    <div
      className="fixed bottom-20 md:bottom-5 right-4 left-4 sm:left-auto z-[800] sm:max-w-sm animate-fade-up"
      role="status"
      aria-live="polite"
    >
      <div
        className={`flex items-center gap-2.5 px-4 py-3 rounded-2xl border backdrop-blur-xl shadow-[var(--shadow-elevated)] text-label-md ${toneClass}`}
      >
        {toast.tone === 'error' && <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />}
        {toast.tone === 'info' && <Info className="w-4 h-4 shrink-0 text-[#10b981]" aria-hidden="true" />}
        {toast.tone === 'success' && <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />}
        <span className="flex-1">{toast.message}</span>
        <button
          type="button"
          onClick={clearToast}
          aria-label="Dismiss notification"
          className="p-0.5 rounded-full opacity-80 hover:opacity-100 hover:bg-white/15 shrink-0"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

function AppShell() {
  const { error } = useGullyPass();

  return (
    <div className="min-h-screen flex flex-col text-[var(--pe-ink)]">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>
      <TopNav />
      {error && (
        <div
          role="alert"
          className="bg-[#fef2f2] border-b border-[#fecaca] text-[#991b1b] px-4 py-2 text-center text-label-sm flex items-center justify-center gap-2 backdrop-blur-md"
        >
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{error} — retrying connection automatically.</span>
        </div>
      )}
      <main id="main-content" className="flex-1 pb-24 md:pb-6" tabIndex={-1}>
        <Routes>
          <Route path="/" element={<DriverPage />} />
          <Route path="/captain" element={<CaptainPage />} />
          <Route path="/captain/login" element={<CaptainLoginPage />} />
          <Route path="/admin" element={<AdminPage />} />
          <Route path="/demo" element={<DemoPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      <MobileBottomNav />
      <OnboardingTour />
      <HelpModal />
      <ToastBanner />
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <GullyPassProvider>
        <PermissionsProvider>
          <OnboardingProvider>
            <AppShell />
          </OnboardingProvider>
        </PermissionsProvider>
      </GullyPassProvider>
    </BrowserRouter>
  );
}
