import { RotateCcw, ShieldCheck, Sparkles } from 'lucide-react';
import { useOnboarding } from '../context/OnboardingContext';
import { useGullyPass } from '../context/GullyPassContext';
import { useI18n } from '../i18n';
import { DriverPage } from './DriverPage';
import { CaptainPage } from './CaptainPage';
import { AdminPage } from './AdminPage';

export function DemoPage() {
  const { adminAuth, demoConfig, resetDemo } = useGullyPass();
  const { openTour } = useOnboarding();
  const { t } = useI18n();

  return (
    <div className="max-w-[1600px] mx-auto px-3 sm:px-6 py-6 flex flex-col gap-5">
      <div className="card-surface rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-headline-lg text-[#102a2a] flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-[#087f5b]" aria-hidden="true" />
            <span>Live Split-Screen {t('nav.demo')}</span>
          </h1>
          <p className="text-body-md text-[#475569] mt-0.5">
            Watch real-time updates propagate instantaneously across Driver, Captain, and Admin views.
          </p>
          <p className="text-label-sm text-[#475569] mt-1">
            Captain demo mobiles: <code className="font-mono font-semibold">9822100001</code> (Sitabuldi),{' '}
            <code className="font-mono font-semibold">9822100002</code> (Dharampeth) ·{' '}
            {demoConfig.demoCaptainAvailable ? 'Preview OTP active' : 'Firebase OTP in production'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => openTour('driver')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#ecfdf5] border border-[#a7f3d0] text-label-sm font-semibold text-[#065f46] hover:bg-[#d1fae5]"
          >
            <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Start Guided Tour</span>
          </button>
          {adminAuth.authenticated && (
            <button
              type="button"
              onClick={resetDemo}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#e5eae7] text-label-sm font-semibold text-[#172b2a] hover:bg-[#f2f6f3]"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('admin.resetDemo')}</span>
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5 items-start">
        <div className="bg-[#f2f6f3]/70 border border-[#e5eae7] rounded-2xl p-4 flex flex-col gap-3">
          <h2 className="text-title-md text-[#102a2a] pb-2 border-b border-[#e5eae7]">
            1. {t('nav.driver')} (/)
          </h2>
          <DriverPage compact />
        </div>

        <div className="bg-[#f2f6f3]/70 border border-[#e5eae7] rounded-2xl p-4 flex flex-col gap-3">
          <h2 className="text-title-md text-[#102a2a] pb-2 border-b border-[#e5eae7]">
            2. {t('nav.captain')} (/captain)
          </h2>
          <CaptainPage compact />
        </div>

        <div className="bg-[#f2f6f3]/70 border border-[#e5eae7] rounded-2xl p-4 flex flex-col gap-3">
          <h2 className="text-title-md text-[#102a2a] pb-2 border-b border-[#e5eae7]">
            3. {t('nav.admin')} (/admin)
          </h2>
          <AdminPage compact />
        </div>
      </div>
    </div>
  );
}
