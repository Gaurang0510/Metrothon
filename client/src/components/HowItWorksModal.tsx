import { useEffect } from 'react';
import { HelpCircle, X } from 'lucide-react';
import { useI18n } from '../i18n';

export function HowItWorksModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useI18n();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[720] bg-[var(--pe-modal-overlay)] backdrop-blur-md flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="how-it-works-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md glass-strong rounded-[26px] p-5 sm:p-6 flex flex-col gap-4 animate-fade-up"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <HelpCircle className="w-5 h-5 text-[#10b981]" aria-hidden="true" />
            <h2 id="how-it-works-title" className="text-title-lg text-[var(--pe-ink)]">
              {t('howItWorks.title')}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="min-w-[44px] min-h-[44px] rounded-full glass-pill flex items-center justify-center text-[var(--pe-ink-muted)] hover:text-[var(--pe-ink)]"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <ol className="flex flex-col gap-3 text-body-md text-[var(--pe-ink)]">
          <li className="glass-inset rounded-2xl p-3.5">{t('howItWorks.line1')}</li>
          <li className="glass-inset rounded-2xl p-3.5">{t('howItWorks.line2')}</li>
          <li className="glass-inset rounded-2xl p-3.5">{t('howItWorks.line3')}</li>
        </ol>

        <button
          type="button"
          onClick={onClose}
          className="min-h-[44px] w-full glass-cta text-label-md font-semibold"
        >
          {t('common.close')}
        </button>
      </div>
    </div>
  );
}
