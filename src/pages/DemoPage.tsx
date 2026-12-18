import { RotateCcw } from 'lucide-react';
import { useGullyPass } from '../context/GullyPassContext';
import { useI18n } from '../i18n';
import { DriverPage } from './DriverPage';
import { CaptainPage } from './CaptainPage';
import { AdminPage } from './AdminPage';

export function DemoPage() {
  const { adminAuth, resetDemo } = useGullyPass();
  const { t } = useI18n();

  return (
    <div className="max-w-[1600px] mx-auto px-4 sm:px-6 py-6 flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-headline-lg text-light-on-surface">{t('nav.demo')}</h1>
          <p className="text-body-md text-light-on-surface-variant">{t('admin.subtitle')}</p>
        </div>
        {adminAuth.authenticated && (
          <button
            type="button"
            onClick={resetDemo}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm bg-light-surface-container-lowest border border-light-outline-variant text-label-sm text-light-on-surface hover:bg-light-surface-container-low"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('admin.resetDemo')}</span>
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5 items-start">
        <div className="bg-light-surface-container-low/60 border border-light-outline-variant rounded-xl p-4 flex flex-col gap-3">
          <h2 className="text-title-md text-light-on-surface pb-2 border-b border-light-outline-variant/60">
            1. {t('nav.driver')} (/)
          </h2>
          <DriverPage compact />
        </div>

        <div className="bg-light-surface-container-low/60 border border-light-outline-variant rounded-xl p-4 flex flex-col gap-3">
          <h2 className="text-title-md text-light-on-surface pb-2 border-b border-light-outline-variant/60">
            2. {t('nav.captain')} (/captain)
          </h2>
          <CaptainPage compact />
        </div>

        <div className="bg-light-surface-container-low/60 border border-light-outline-variant rounded-xl p-4 flex flex-col gap-3">
          <h2 className="text-title-md text-light-on-surface pb-2 border-b border-light-outline-variant/60">
            3. {t('nav.admin')} (/admin)
          </h2>
          <AdminPage compact />
        </div>
      </div>
    </div>
  );
}
