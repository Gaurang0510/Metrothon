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
import { useI18n } from '../i18n';

function roleFromPath(pathname: string): OnboardingRole {
  if (pathname.startsWith('/captain')) return 'captain';
  if (pathname.startsWith('/admin')) return 'admin';
  return 'driver';
}

export function HelpModal() {
  const { helpOpen, closeHelp, openTour } = useOnboarding();
  const { t } = useI18n();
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
                {t('help.title')}
              </h2>
              <p className="text-label-sm text-[var(--pe-ink-muted)]">
                {t('help.subtitle')}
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
            <h3 className="text-title-md text-[#172b2a]">{t('help.restartTitle')}</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {(
                [
                  { id: 'driver', label: t('help.driverTour'), sub: t('help.driverTourSub') },
                  { id: 'captain', label: t('help.captainTour'), sub: t('help.captainTourSub') },
                  { id: 'admin', label: t('help.adminTour'), sub: t('help.adminTourSub') },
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
            <h3 className="text-title-md text-[#172b2a]">{t('help.statusGuide')}</h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-label-sm">
              <div className="flex items-center gap-1.5 p-2.5 rounded-xl bg-[#ecfdf5] border border-[#a7f3d0] text-[#065f46]">
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{t('laneStatus.GREEN')}</span>
              </div>
              <div className="flex items-center gap-1.5 p-2.5 rounded-xl bg-[#fffbeb] border border-[#fde68a] text-[#92400e]">
                <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{t('laneStatus.YELLOW')}</span>
              </div>
              <div className="flex items-center gap-1.5 p-2.5 rounded-xl bg-[#fef2f2] border border-[#fecaca] text-[#991b1b]">
                <Ban className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{t('laneStatus.RED')}</span>
              </div>
              <div className="flex items-center gap-1.5 p-2.5 rounded-xl bg-[#f1f5f9] border border-[#cbd5e1] text-[#334155]">
                <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{t('map.ruleClosed')}</span>
              </div>
            </div>
          </section>

          {/* Pricing & Penalty Schedule (from shared/bookings.ts) */}
          <section className="flex flex-col gap-2.5">
            <h3 className="text-title-md text-[#172b2a]">{t('help.tariffTitle')}</h3>
            <div className="overflow-x-auto border border-[#e5eae7] rounded-xl">
              <table className="w-full text-left border-collapse text-label-sm">
                <thead className="bg-[#f7f9f7] text-[#64748b] border-b border-[#e5eae7]">
                  <tr>
                    <th className="py-2.5 px-3 font-semibold">{t('help.item')}</th>
                    <th className="py-2.5 px-3 font-semibold">{t('driver.twoWheeler')}</th>
                    <th className="py-2.5 px-3 font-semibold">{t('driver.fourWheeler')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e5eae7] text-[#172b2a]">
                  <tr>
                    <td className="py-2 px-3">{t('help.standardTariff')}</td>
                    <td className="py-2 px-3 font-mono">₹5 / 30m (₹10/hr)</td>
                    <td className="py-2 px-3 font-mono">₹15 / 30m (₹30/hr)</td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3">{t('help.gracePeriod')}</td>
                    <td className="py-2 px-3">{t('help.graceValue')}</td>
                    <td className="py-2 px-3">{t('help.graceValue')}</td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3">{t('help.expiredPenalty')}</td>
                    <td className="py-2 px-3 font-mono">{t('help.flat2W')}</td>
                    <td className="py-2 px-3 font-mono">{t('help.flat4W')}</td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3">{t('help.overstayPenalty')}</td>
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
                {t('help.oddEvenTitle')}
              </span>
              <p className="text-[#64748b] leading-relaxed">
                {t('help.oddEvenDesc')}
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-[#f7f9f7] border border-[#e5eae7] flex flex-col gap-1">
              <span className="inline-flex items-center gap-1.5 text-[#172b2a] font-semibold">
                <QrCode className="w-4 h-4 text-[#087f5b]" aria-hidden="true" />
                {t('help.qrPrivacyTitle')}
              </span>
              <p className="text-[#64748b] leading-relaxed">
                {t('help.qrPrivacyDesc')}
              </p>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
