import { useEffect } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  HelpCircle,
  Play,
  QrCode,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { useOnboarding } from '../context/OnboardingContext';
import type { OnboardingRole } from '../context/OnboardingContext';

function roleFromPath(pathname: string): OnboardingRole {
  if (pathname.startsWith('/captain')) return 'captain';
  if (pathname.startsWith('/admin')) return 'admin';
  return 'driver';
}

export function HelpModal() {
  const { helpOpen, closeHelp, openTour } = useOnboarding();
  const location = useLocation();
  const activeRole = roleFromPath(location.pathname);

  useEffect(() => {
    if (!helpOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeHelp();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [helpOpen, closeHelp]);

  if (!helpOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[720] bg-[var(--pe-modal-overlay)] backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="help-modal-title"
      onClick={closeHelp}
    >
      <div
        className="w-full max-w-2xl glass-strong rounded-[26px] overflow-hidden my-auto animate-fade-up"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-[var(--pe-surface-muted)] border-b border-[var(--pe-border)] text-[var(--pe-ink)] px-6 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <HelpCircle className="w-5 h-5 text-[#10b981]" aria-hidden="true" />
            <div>
              <h2 id="help-modal-title" className="text-title-lg">
                How ParkEase Works
              </h2>
              <p className="text-label-sm text-[var(--pe-ink-muted)]">
                Quick guide, tariffs, Odd/Even rules, and interactive tours
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeHelp}
            aria-label="Close help"
            className="w-9 h-9 rounded-full glass-pill flex items-center justify-center text-[var(--pe-ink-muted)] hover:text-[var(--pe-ink)]"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-6 flex flex-col gap-5 max-h-[75vh] overflow-y-auto">
          {/* Interactive Tour Launchers */}
          <section className="flex flex-col gap-2.5">
            <h3 className="text-title-md text-[#172b2a]">Restart Interactive Walkthrough</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {(
                [
                  { id: 'driver', label: 'Driver Tour', sub: 'Search, map & QR booking' },
                  { id: 'captain', label: 'Captain Tour', sub: '1-tap updates & scanning' },
                  { id: 'admin', label: 'Admin Tour', sub: 'Rules, captains & audit' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => openTour(item.id)}
                  className={`p-3 rounded-xl border text-left transition-colors flex flex-col gap-1 ${
                    activeRole === item.id
                      ? 'bg-[#ecfdf5] border-[#087f5b] text-[#065f46]'
                      : 'bg-[#f7f9f7] border-[#e5eae7] text-[#172b2a] hover:border-[#087f5b]/50'
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5 text-label-md">
                    <Play className="w-3.5 h-3.5" aria-hidden="true" />
                    {item.label}
                  </span>
                  <span className="text-[11px] text-[#64748b]">{item.sub}</span>
                </button>
              ))}
            </div>
          </section>

          {/* Status Legend */}
          <section className="flex flex-col gap-2.5">
            <h3 className="text-title-md text-[#172b2a]">Availability Status Guide</h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-label-sm">
              <div className="flex items-center gap-1.5 p-2.5 rounded-xl bg-[#ecfdf5] border border-[#a7f3d0] text-[#065f46]">
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Available</span>
              </div>
              <div className="flex items-center gap-1.5 p-2.5 rounded-xl bg-[#fffbeb] border border-[#fde68a] text-[#92400e]">
                <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Limited</span>
              </div>
              <div className="flex items-center gap-1.5 p-2.5 rounded-xl bg-[#fef2f2] border border-[#fecaca] text-[#991b1b]">
                <Ban className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Full</span>
              </div>
              <div className="flex items-center gap-1.5 p-2.5 rounded-xl bg-[#f1f5f9] border border-[#cbd5e1] text-[#334155]">
                <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Rule Closed</span>
              </div>
            </div>
          </section>

          {/* Pricing & Penalty Schedule (from shared/bookings.ts) */}
          <section className="flex flex-col gap-2.5">
            <h3 className="text-title-md text-[#172b2a]">Tariff & Penalty Schedule</h3>
            <div className="overflow-x-auto border border-[#e5eae7] rounded-xl">
              <table className="w-full text-left border-collapse text-label-sm">
                <thead className="bg-[#f7f9f7] text-[#64748b] border-b border-[#e5eae7]">
                  <tr>
                    <th className="py-2.5 px-3 font-semibold">Item</th>
                    <th className="py-2.5 px-3 font-semibold">Two-Wheeler (2W)</th>
                    <th className="py-2.5 px-3 font-semibold">Four-Wheeler (4W)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e5eae7] text-[#172b2a]">
                  <tr>
                    <td className="py-2 px-3">Standard tariff (30 min–12 hr)</td>
                    <td className="py-2 px-3 font-mono">₹5 / 30m (₹10/hr)</td>
                    <td className="py-2 px-3 font-mono">₹15 / 30m (₹30/hr)</td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3">Grace period after end time</td>
                    <td className="py-2 px-3">5 minutes</td>
                    <td className="py-2 px-3">5 minutes</td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3">Expired / unused QR penalty</td>
                    <td className="py-2 px-3 font-mono">₹20 flat</td>
                    <td className="py-2 px-3 font-mono">₹50 flat</td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3">Overstay penalty</td>
                    <td className="py-2 px-3 font-mono">₹10 + ₹15 / 30m</td>
                    <td className="py-2 px-3 font-mono">₹25 + ₹40 / 30m</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          {/* How Availability Works */}
          <section className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-label-sm">
            <div className="p-3.5 rounded-xl bg-[#f7f9f7] border border-[#e5eae7] flex flex-col gap-1">
              <span className="inline-flex items-center gap-1.5 text-[#172b2a] font-semibold">
                <ShieldCheck className="w-4 h-4 text-[#087f5b]" aria-hidden="true" />
                Odd/Even Alternate-Day Rules
              </span>
              <p className="text-[#64748b] leading-relaxed">
                ParkEase enforces active Odd/Even curb rules dynamically. Restricted lanes appear in slate dashed lines and cannot be reserved for that date.
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-[#f7f9f7] border border-[#e5eae7] flex flex-col gap-1">
              <span className="inline-flex items-center gap-1.5 text-[#172b2a] font-semibold">
                <QrCode className="w-4 h-4 text-[#087f5b]" aria-hidden="true" />
                Privacy-First QR Passes
              </span>
              <p className="text-[#64748b] leading-relaxed">
                Your QR ticket contains only an opaque verification token — never personal phone numbers. The server stores only its SHA-256 hash.
              </p>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
