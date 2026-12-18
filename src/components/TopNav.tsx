import { NavLink } from 'react-router-dom';
import { Globe } from 'lucide-react';
import { useGullyPass } from '../context/GullyPassContext';
import { LOCALE_OPTIONS, useI18n } from '../i18n';
import type { AppLocale } from '../i18n';

export function TopNav() {
  const { state } = useGullyPass();
  const { locale, setLocale, t } = useI18n();
  const parity = state?.effectiveParity ?? 'EVEN';

  const navItems = [
    { to: '/', label: t('nav.driver') },
    { to: '/captain', label: t('nav.captain') },
    { to: '/admin', label: t('nav.admin') },
    { to: '/demo', label: t('nav.demo') },
  ];

  return (
    <header className="bg-light-surface-container-lowest border-b border-light-outline-variant sticky top-0 z-40">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-3 sm:gap-8">
        <NavLink
          to="/"
          className="font-headline text-xl tracking-tight text-light-on-surface whitespace-nowrap shrink-0"
        >
          GullyPass
        </NavLink>

        <nav className="flex items-center gap-3 sm:gap-6 overflow-x-auto" aria-label="Primary">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) =>
                `text-label-md whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                  isActive
                    ? 'border-light-secondary text-light-on-surface'
                    : 'border-transparent text-light-on-surface-variant hover:text-light-on-surface'
                }`
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <div className="inline-flex items-center gap-1 bg-light-surface-container-low border border-light-outline-variant rounded-sm px-1.5 py-1">
            <Globe className="w-3.5 h-3.5 text-light-on-surface-variant hidden sm:inline shrink-0" aria-hidden="true" />
            <label htmlFor="global-locale-select" className="sr-only">
              Language
            </label>
            <select
              id="global-locale-select"
              value={locale}
              onChange={(e) => setLocale(e.target.value as AppLocale)}
              className="bg-transparent text-label-sm text-light-on-surface outline-none cursor-pointer"
            >
              {LOCALE_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <NavLink
            to="/admin"
            className="hidden md:inline-flex items-center px-2.5 py-1 rounded-sm bg-status-legal-container text-on-status-legal-container text-label-sm whitespace-nowrap shrink-0 hover:bg-light-surface-container transition-colors"
          >
            {t('nav.dayBadge', { parity })}
          </NavLink>
        </div>
      </div>
    </header>
  );
}
