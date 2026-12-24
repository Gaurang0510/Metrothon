import { useEffect, useState } from 'react';
import { NavLink } from 'react-router-dom';
import {
  Compass,
  Globe,
  HelpCircle,
  Menu,
  Moon,
  ShieldCheck,
  SplitSquareHorizontal,
  Sun,
  UserCheck,
  X,
} from 'lucide-react';
import { useGullyPass } from '../context/GullyPassContext';
import { useOnboarding } from '../context/OnboardingContext';
import { useTheme } from '../context/ThemeContext';
import { LOCALE_OPTIONS, useI18n } from '../i18n';
import type { AppLocale } from '../i18n';

export function TopNav() {
  const { state, connected, error, lastUpdatedAt } = useGullyPass();
  const { openHelp } = useOnboarding();
  const { theme, toggleTheme } = useTheme();
  const { locale, setLocale, t } = useI18n();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const isOffline = Boolean(error);
  const secondsAgo = lastUpdatedAt !== null ? Math.max(0, Math.floor((nowMs - lastUpdatedAt) / 1000)) : 0;
  const syncLabel = isOffline
    ? t('nav.offlineLastData')
    : t('nav.liveUpdated', { sec: secondsAgo });

  const parity = state?.effectiveParity ?? 'EVEN';

  const navItems = [
    { to: '/', label: t('nav.driver'), icon: Compass },
    { to: '/captain', label: t('nav.captain'), icon: UserCheck },
    { to: '/admin', label: t('nav.admin'), icon: ShieldCheck },
    { to: '/demo', label: t('nav.demo'), icon: SplitSquareHorizontal },
  ];

  return (
    <header className="glass-nav sticky top-0 z-40">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-3">
        {/* Brand */}
        <NavLink
          to="/"
          className="flex items-center gap-2.5 whitespace-nowrap shrink-0 rounded-full py-1 pr-2"
          aria-label="ParkEase Home"
        >
          <span className="w-9 h-9 rounded-full bg-[var(--pe-cta-bg)] text-[var(--pe-cta-ink)] flex items-center justify-center shadow-sm">
            <span className="font-headline font-extrabold text-base leading-none">P</span>
          </span>
          <div className="flex flex-col leading-none">
            <span className="font-headline font-bold text-[18px] tracking-tight text-[var(--pe-ink)]">
              Park<span className="text-[#10b981]">Ease</span>
            </span>
            <span className="text-[10px] font-medium text-[var(--pe-ink-muted)] hidden sm:inline tracking-wide uppercase">
              {t('brand.tagline')}
            </span>
          </div>
        </NavLink>

        {/* Desktop Glass Segmented Nav */}
        <nav
          className="hidden md:flex items-center gap-1 p-1 rounded-full glass-inset"
          aria-label="Primary"
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) =>
                  `inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-label-md whitespace-nowrap transition-all ${
                    isActive
                      ? 'bg-[var(--pe-cta-bg)] text-[var(--pe-cta-ink)] shadow-sm'
                      : 'text-[var(--pe-ink-muted)] hover:text-[var(--pe-ink)]'
                  }`
                }
              >
                <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        {/* Right utility controls */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Live sync indicator */}
          <span
            className={`hidden lg:inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-label-sm font-semibold border ${
              !isOffline
                ? 'bg-[var(--pe-free-bg)] border-[var(--pe-free-border)] text-[var(--pe-free-ink)]'
                : 'bg-[var(--pe-err-bg)] border-[var(--pe-err-border)] text-[var(--pe-err-ink)]'
            }`}
            title={syncLabel}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                !isOffline ? 'bg-[#10b981]' : 'bg-[#dc2626]'
              }`}
              aria-hidden="true"
            />
            <span>{syncLabel}</span>
          </span>

          {/* Plain Date Rule Pill */}
          <span
            className="hidden sm:inline-flex items-center px-3 py-1 rounded-full glass-pill text-[var(--pe-ink)] text-label-sm font-semibold whitespace-nowrap"
            title="Active alternate-day parking rule"
          >
            {t('nav.dayBadge', { parity: t(`parity.${parity}`) })}
          </span>

          {/* Dark / Light Theme Toggle */}
          <button
            type="button"
            onClick={toggleTheme}
            title={theme === 'dark' ? t('nav.themeLight') : t('nav.themeDark')}
            aria-label={theme === 'dark' ? t('nav.themeLight') : t('nav.themeDark')}
            className="inline-flex items-center justify-center w-9 h-9 rounded-full glass-pill text-[var(--pe-ink)] hover:bg-[var(--pe-surface-subtle)] transition-all"
          >
            {theme === 'dark' ? (
              <Sun className="w-4 h-4 text-[#fbbf24]" aria-hidden="true" />
            ) : (
              <Moon className="w-4 h-4 text-[#087f5b]" aria-hidden="true" />
            )}
          </button>

          {/* Help / Guide button (desktop; mobile uses bottom nav) */}
          <button
            type="button"
            onClick={openHelp}
            aria-label="Help and guided tour"
            title="Help and guided tour"
            className="hidden md:inline-flex items-center gap-1.5 h-9 px-3 rounded-full glass-pill text-label-sm font-semibold text-[var(--pe-ink)] hover:bg-[var(--pe-surface-subtle)] transition-all"
          >
            <HelpCircle className="w-4 h-4 text-[#10b981] shrink-0" aria-hidden="true" />
            <span>{t('nav.help')}</span>
          </button>

          {/* Language Switcher */}
          <div className="inline-flex items-center gap-1 h-9 glass-pill rounded-full px-2.5">
            <Globe className="w-3.5 h-3.5 text-[var(--pe-ink-muted)] hidden sm:inline shrink-0" aria-hidden="true" />
            <label htmlFor="global-locale-select" className="sr-only">
              Language
            </label>
            <select
              id="global-locale-select"
              value={locale}
              onChange={(e) => setLocale(e.target.value as AppLocale)}
              className="bg-transparent text-label-sm font-medium text-[var(--pe-ink)] outline-none cursor-pointer"
            >
              {LOCALE_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {/* Live dot on compact mobile header */}
          <span
            className={`md:hidden inline-flex w-2.5 h-2.5 rounded-full ${
              !isOffline ? 'bg-[#10b981]' : 'bg-[#dc2626]'
            }`}
            title={syncLabel}
            aria-label={syncLabel}
          />

          {/* Mobile Menu Toggle (only for Demo route & rule details on mobile) */}
          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={mobileMenuOpen}
            className="md:hidden w-9 h-9 rounded-full glass-pill flex items-center justify-center text-[var(--pe-ink)]"
          >
            {mobileMenuOpen ? (
              <X className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Menu className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Mobile Glass Drawer */}
      {mobileMenuOpen && (
        <nav
          className="md:hidden border-t border-[var(--pe-border)] glass-strong px-3 py-3 flex flex-col gap-1 animate-fade-up"
          aria-label="Mobile navigation"
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                onClick={() => setMobileMenuOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-2.5 px-4 py-2.5 rounded-full text-label-md transition-colors ${
                    isActive
                      ? 'bg-[var(--pe-cta-bg)] text-[var(--pe-cta-ink)]'
                      : 'text-[var(--pe-ink)] hover:bg-[var(--pe-surface-subtle)]'
                  }`
                }
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
          <div className="mt-2 pt-2 border-t border-[var(--pe-border)] flex items-center justify-between px-3 text-label-sm text-[var(--pe-ink-muted)]">
            <span>{t('nav.activeRule')}: {t('nav.dayBadge', { parity: t(`parity.${parity}`) })}</span>
            <span className={!isOffline ? 'text-[#065f46] dark:text-[#6ee7b7] font-semibold' : 'text-[#991b1b] dark:text-[#fca5a5] font-semibold'}>
              ● {syncLabel}
            </span>
          </div>
        </nav>
      )}
    </header>
  );
}
