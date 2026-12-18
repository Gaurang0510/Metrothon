import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { X } from 'lucide-react';
import { GullyPassProvider, useGullyPass } from './context/GullyPassContext';
import { TopNav } from './components/TopNav';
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
      ? 'bg-status-full text-on-status-full'
      : toast.tone === 'info'
        ? 'bg-status-legal text-on-status-legal'
        : 'bg-status-free text-on-status-free';

  return (
    <div className="fixed bottom-4 right-4 z-[600] max-w-sm" role="status" aria-live="polite">
      <div className={`flex items-center gap-3 px-4 py-3 rounded-md shadow-md text-label-md ${toneClass}`}>
        <span>{toast.message}</span>
        <button
          type="button"
          onClick={clearToast}
          aria-label="Dismiss notification"
          className="opacity-85 hover:opacity-100 shrink-0"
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
    <div className="min-h-screen flex flex-col bg-light-surface text-light-on-surface">
      <TopNav />
      {error && (
        <div className="bg-status-full-container text-on-status-full-container border-b border-status-full/20 px-4 py-2 text-center text-label-sm">
          {error} — retrying connection automatically.
        </div>
      )}
      <main className="flex-1">
        <Routes>
          <Route path="/" element={<DriverPage />} />
          <Route path="/captain" element={<CaptainPage />} />
          <Route path="/captain/login" element={<CaptainLoginPage />} />
          <Route path="/admin" element={<AdminPage />} />
          <Route path="/demo" element={<DemoPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      <ToastBanner />
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <GullyPassProvider>
        <AppShell />
      </GullyPassProvider>
    </BrowserRouter>
  );
}
