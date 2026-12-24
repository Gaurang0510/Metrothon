import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import {
  AlertTriangle,
  Award,
  Ban,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Compass,
  Filter,
  LocateFixed,
  Map,
  QrCode,
  Radio,
  Scale,
  Search,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { useOnboarding } from '../context/OnboardingContext';
import type { OnboardingRole } from '../context/OnboardingContext';
import { useI18n } from '../i18n';
import { Stepper } from './ui/Stepper';

interface TourStep {
  title: string;
  body: string;
  icon: ReactNode;
  highlights?: ReactNode;
  tip?: string;
}

const ROLE_META: Record<OnboardingRole, { label: string; steps: TourStep[] }> = {
  driver: {
    label: 'Driver Guide',
    steps: [
      {
        title: 'Find your parking space before you reach your destination.',
        body: 'Welcome to ParkEase Nagpur. Discover legal side-lane parking across Sitabuldi, Dharampeth, and Sadar with real-time digital-twin availability.',
        icon: <Sparkles className="w-6 h-6" aria-hidden="true" />,
        highlights: (
          <ul className="grid grid-cols-1 gap-2 text-body-md text-[#172b2a]">
            <li className="flex items-center gap-2.5 p-2.5 rounded-xl bg-[#f7f9f7] border border-[#e5eae7]">
              <Compass className="w-4 h-4 text-[#087f5b] shrink-0" aria-hidden="true" />
              <span>Discover available legal parking nearby.</span>
            </li>
            <li className="flex items-center gap-2.5 p-2.5 rounded-xl bg-[#f7f9f7] border border-[#e5eae7]">
              <Scale className="w-4 h-4 text-[#087f5b] shrink-0" aria-hidden="true" />
              <span>Compare distance, tariff, confidence & Odd/Even rules.</span>
            </li>
            <li className="flex items-center gap-2.5 p-2.5 rounded-xl bg-[#f7f9f7] border border-[#e5eae7]">
              <QrCode className="w-4 h-4 text-[#087f5b] shrink-0" aria-hidden="true" />
              <span>Reserve a slot with a unique QR pass in seconds.</span>
            </li>
          </ul>
        ),
      },
      {
        title: 'Set your location or search manually',
        body: 'Tap "Use My Location" to sort lanes by distance from you, or search any landmark, area, or side-lane name. Location permission is always optional.',
        icon: <LocateFixed className="w-6 h-6" aria-hidden="true" />,
        tip: 'Your recent searches are saved locally on this device for quick repeat trips.',
      },
      {
        title: 'Understand the live map markers',
        body: 'Every lane polyline and pulsing pin reflects live occupancy computed from Captain reports, driver check-ins, and Nagpur rush-hour patterns.',
        icon: <Map className="w-6 h-6" aria-hidden="true" />,
        highlights: (
          <div className="grid grid-cols-2 gap-2 text-label-sm">
            <div className="flex items-center gap-2 p-2.5 rounded-xl bg-[#ecfdf5] border border-[#a7f3d0] text-[#065f46]">
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Green: Available</span>
            </div>
            <div className="flex items-center gap-2 p-2.5 rounded-xl bg-[#fffbeb] border border-[#fde68a] text-[#92400e]">
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Amber: Limited</span>
            </div>
            <div className="flex items-center gap-2 p-2.5 rounded-xl bg-[#fef2f2] border border-[#fecaca] text-[#991b1b]">
              <Ban className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Red: Full</span>
            </div>
            <div className="flex items-center gap-2 p-2.5 rounded-xl bg-[#f1f5f9] border border-[#cbd5e1] text-[#334155]">
              <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Slate: Rule Closed</span>
            </div>
          </div>
        ),
      },
      {
        title: 'Filter, sort, and compare lanes',
        body: 'Pick 2W or 4W, filter by area, "Legal Today", or "Open Only", and sort by Recommended, Nearest, Most Free, or Highest Confidence. On mobile, switch between Map and List anytime.',
        icon: <Filter className="w-6 h-6" aria-hidden="true" />,
        tip: 'Tariffs are transparent: ₹10/hr for 2W (₹5 per 30 min) and ₹30/hr for 4W (₹15 per 30 min).',
      },
      {
        title: 'Check in instantly or reserve a slot',
        body: 'Already parked? Tap "I Parked Here" for a free 60-minute auto-release pass. Planning ahead? Tap "Reserve Slot" to lock in a 30 min–12 hr window and review the full price breakdown before confirming.',
        icon: <Search className="w-6 h-6" aria-hidden="true" />,
        tip: 'Note: Booking settlement in this environment uses a simulated prepaid demo checkout.',
      },
      {
        title: 'Track your QR pass & directions',
        body: 'Find every booking under "My Reservations & QR Passes" below the map. Download your QR code, tap "I\'ve Arrived", open Google Maps turn-by-turn directions, or cancel before verification.',
        icon: <QrCode className="w-6 h-6" aria-hidden="true" />,
        tip: 'You can restart this guide anytime from the Help button in the top bar.',
      },
    ],
  },
  captain: {
    label: 'Captain Guide',
    steps: [
      {
        title: 'Your assigned-lane command console',
        body: 'Each Lane Captain is securely scoped to a single assigned side lane. Update your live duty status (On Duty, On Break, Off Duty) from the top right.',
        icon: <ShieldCheck className="w-6 h-6" aria-hidden="true" />,
      },
      {
        title: '1-Tap occupancy updates',
        body: 'Report EMPTY (6+ open), HALF FULL (2–5 left), or FULL with one tap — or press keyboard keys 1, 2, or 3. Updates broadcast live to every driver map immediately.',
        icon: <Radio className="w-6 h-6" aria-hidden="true" />,
        tip: 'Use "Add note" when there is temporary event crowding or roadwork.',
      },
      {
        title: 'Scan & verify driver QR passes',
        body: 'Open the "Scan Driver QR" tab to scan via camera, upload a QR screenshot, or paste the token manually. The server automatically checks lane scope, replay safety, and unpaid penalties.',
        icon: <QrCode className="w-6 h-6" aria-hidden="true" />,
      },
      {
        title: '7-day records & weekly recharge reward',
        body: 'Track recent operational activity (auto-purged after 7 days) and monitor your weekly target toward the ₹50 mobile recharge credit.',
        icon: <Award className="w-6 h-6" aria-hidden="true" />,
      },
    ],
  },
  admin: {
    label: 'Admin Guide',
    steps: [
      {
        title: 'Real-time Nagpur live parking view',
        body: 'Monitor live utilization, active 60-minute check-ins, average confidence, and open legal lanes across Sitabuldi, Dharampeth, and Sadar.',
        icon: <Map className="w-6 h-6" aria-hidden="true" />,
      },
      {
        title: 'Global Odd/Even parity override',
        body: 'Switch between Auto (calendar day), ODD DAY, or EVEN DAY at any time. Every connected driver map, captain console, and booking check updates immediately via SSE.',
        icon: <Scale className="w-6 h-6" aria-hidden="true" />,
      },
      {
        title: 'Manage Captains & bookings',
        body: 'Search, filter, add, edit, reassign, or deactivate Captains (which revokes active sessions immediately). Inspect bookings, waive unpaid penalties, or simulate expiry for demos.',
        icon: <Users className="w-6 h-6" aria-hidden="true" />,
      },
      {
        title: 'Auditability & security',
        body: 'Review chronological audit logs across Driver, Captain, Admin, and System actions, plus test the WhatsApp nearest-lane webhook directly from the dashboard.',
        icon: <ShieldCheck className="w-6 h-6" aria-hidden="true" />,
      },
    ],
  },
};

export function OnboardingTour() {
  const { activeRole, closeTour } = useOnboarding();
  const { t } = useI18n();
  const [stepIndex, setStepIndex] = useState(0);

  useEffect(() => {
    setStepIndex(0);
  }, [activeRole]);

  useEffect(() => {
    if (!activeRole) return;
    const total = ROLE_META[activeRole].steps.length;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeTour(true);
      else if (e.key === 'ArrowRight') setStepIndex((i) => Math.min(total - 1, i + 1));
      else if (e.key === 'ArrowLeft') setStepIndex((i) => Math.max(0, i - 1));
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [activeRole, closeTour]);

  if (!activeRole) return null;

  const meta = ROLE_META[activeRole];
  const step = meta.steps[stepIndex];
  const total = meta.steps.length;
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === total - 1;

  return (
    <div
      className="fixed inset-0 z-[750] bg-[var(--pe-modal-overlay)] backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-title"
      onClick={() => closeTour(true)}
    >
      <div
        className="w-full sm:max-w-lg glass-strong rounded-t-[28px] sm:rounded-[26px] overflow-hidden animate-fade-up"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top glass header bar */}
        <div className="bg-[var(--pe-surface-muted)] border-b border-[var(--pe-border)] text-[var(--pe-ink)] px-5 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-[#10b981] text-[#062118] font-bold text-sm">
              P
            </span>
            <div>
              <p className="text-label-sm font-semibold text-[#10b981]">
                {activeRole === 'driver'
                  ? t('tour.driverLabel')
                  : activeRole === 'captain'
                    ? t('tour.captainLabel')
                    : t('tour.adminLabel')}
              </p>
              <p className="text-[11px] text-[var(--pe-ink-muted)] tabular-nums">
                {t('common.stepOf', { current: stepIndex + 1, total })}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => closeTour(true)}
            aria-label={t('tour.skipLabel')}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full glass-pill text-label-sm text-[var(--pe-ink-muted)] hover:text-[var(--pe-ink)] transition-colors"
          >
            <span>{t('common.skip')}</span>
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Connected Stepper */}
        <div className="px-5 py-3 bg-[var(--pe-surface-muted)]/50 border-b border-[var(--pe-border)]">
          <Stepper
            compact
            activeIndex={stepIndex}
            onStepClick={(idx) => setStepIndex(idx)}
            steps={meta.steps.map((s, idx) => ({ id: `step-${idx}`, label: s.title }))}
          />
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 flex flex-col gap-4">
          <div className="w-12 h-12 rounded-2xl bg-[#ecfdf5] border border-[#d1fae5] text-[#087f5b] flex items-center justify-center">
            {step.icon}
          </div>

          <div className="flex flex-col gap-1.5">
            <h2 id="onboarding-title" className="text-headline-lg text-[#172b2a] leading-snug">
              {step.title}
            </h2>
            <p className="text-body-md text-[#64748b] leading-relaxed">{step.body}</p>
          </div>

          {step.highlights}

          {step.tip && (
            <div className="rounded-xl bg-[#f0fdfa] border border-[#ccfbf1] px-3.5 py-2.5 text-label-sm text-[#115e59]">
              <strong className="font-semibold">{t('tour.tip')}:</strong> {step.tip}
            </div>
          )}

          {/* Step dots + actions */}
          <div className="flex items-center justify-between gap-3 pt-2 border-t border-[#e5eae7]">
            <div className="flex items-center gap-1.5" aria-hidden="true">
              {meta.steps.map((_, idx) => (
                <span
                  key={idx}
                  className={`h-1.5 rounded-full transition-all ${
                    idx === stepIndex ? 'w-5 bg-[#087f5b]' : 'w-1.5 bg-[#cdd7d1]'
                  }`}
                />
              ))}
            </div>

            <div className="flex items-center gap-2">
              {!isFirst && (
                <button
                  type="button"
                  onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-[#e5eae7] bg-white text-label-md text-[#172b2a] hover:bg-[#f2f6f3] transition-colors"
                >
                  <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                  <span>{t('common.back')}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (isLast) closeTour(true);
                  else setStepIndex((i) => Math.min(total - 1, i + 1));
                }}
                className="inline-flex items-center gap-1 px-5 py-2 text-label-md glass-cta"
              >
                <span>{isLast ? t('common.finish') : t('common.next')}</span>
                {!isLast && <ChevronRight className="w-4 h-4" aria-hidden="true" />}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
