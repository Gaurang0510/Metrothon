import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { GullyPassProvider, useGullyPass } from './context/GullyPassContext';
import { OnboardingProvider } from './context/OnboardingContext';
import { TopNav } from './components/TopNav';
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
      ? 'bg-[#dc2626] text-white'
      : toast.tone === 'info'
        ? 'bg-[#102a2a] text-white'
        : 'bg-[#087f5b] text-white';

  return (
    <div
      className="fixed bottom-4 right-4 left-4 sm:left-auto z-[800] sm:max-w-sm animate-fade-up"
      role="status"
      aria-live="polite"
    >
      <div
        className={`flex items-center gap-2.5 px-4 py-3 rounded-xl shadow-[var(--shadow-elevated)] text-label-md ${toneClass}`}
      >
        {toast.tone === 'error' && <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />}
        {toast.tone === 'info' && <Info className="w-4 h-4 shrink-0" aria-hidden="true" />}
        {toast.tone === 'success' && <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />}
        <span className="flex-1">{toast.message}</span>
        <button
          type="button"
          onClick={clearToast}
          aria-label="Dismiss notification"
          className="p-0.5 rounded-md opacity-85 hover:opacity-100 hover:bg-white/15 shrink-0"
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
    <div className="min-h-screen flex flex-col bg-[#f7f9f7] text-[#172b2a]">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>
      <TopNav />
      {error && (
        <div
          role="alert"
          className="bg-[#fef2f2] text-[#991b1b] border-b border-[#fecaca] px-4 py-2 text-center text-label-sm flex items-center justify-center gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{error} — retrying connection automatically.</span>
        </div>
      )}
      <main id="main-content" className="flex-1" tabIndex={-1}>
        <Routes>
          <Route path="/" element={<DriverPage />} />
          <Route path="/captain" element={<CaptainPage />} />
          <Route path="/captain/login" element={<CaptainLoginPage />} />
          <Route path="/admin" element={<AdminPage />} />
          <Route path="/demo" element={<DemoPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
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
        <OnboardingProvider>
          <AppShell />
        </OnboardingProvider>
      </GullyPassProvider>
    </BrowserRouter>
  );
}
