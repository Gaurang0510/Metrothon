import { NavLink } from 'react-router-dom';
import { Compass, HelpCircle, ShieldCheck, UserCheck } from 'lucide-react';
import { useOnboarding } from '../context/OnboardingContext';
import { useI18n } from '../i18n';

export function MobileBottomNav() {
  const { openHelp } = useOnboarding();
  const { t } = useI18n();

  const links = [
    { to: '/', label: t('nav.driver'), icon: Compass },
    { to: '/captain', label: t('nav.captain'), icon: UserCheck },
    { to: '/admin', label: t('nav.admin'), icon: ShieldCheck },
  ];

  return (
    <nav
      aria-label="Mobile bottom navigation"
      className="md:hidden fixed bottom-0 left-0 right-0 z-50 glass-strong border-t border-[var(--pe-border)] border-x-0 border-b-0 rounded-none pb-safe"
    >
      <div className="grid grid-cols-4 h-16 px-1">
        {links.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) =>
                `flex flex-col items-center justify-center gap-1 rounded-2xl mx-0.5 my-1 text-[11px] font-semibold transition-all active:scale-95 ${
                  isActive
                    ? 'bg-[var(--pe-cta-bg)] text-[var(--pe-cta-ink)] shadow-xs'
                    : 'text-[var(--pe-ink-muted)] hover:text-[var(--pe-ink)]'
                }`
              }
            >
              <Icon className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
              <span className="truncate max-w-full px-1">{item.label}</span>
            </NavLink>
          );
        })}

        <button
          type="button"
          onClick={openHelp}
          className="flex flex-col items-center justify-center gap-1 rounded-2xl mx-0.5 my-1 text-[11px] font-semibold text-[var(--pe-ink-muted)] hover:text-[var(--pe-ink)] active:scale-95 transition-all"
        >
          <HelpCircle className="w-[18px] h-[18px] text-[#10b981] shrink-0" aria-hidden="true" />
          <span>{t('nav.help')}</span>
        </button>
      </div>
    </nav>
  );
}
