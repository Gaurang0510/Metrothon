import { useState } from 'react';
import { NavLink } from 'react-router-dom';
import {
  Compass,
  Globe,
  HelpCircle,
  Menu,
  ShieldCheck,
  SplitSquareHorizontal,
  UserCheck,
  X,
} from 'lucide-react';
import { useGullyPass } from '../context/GullyPassContext';
import { useOnboarding } from '../context/OnboardingContext';
import { LOCALE_OPTIONS, useI18n } from '../i18n';
import type { AppLocale } from '../i18n';

export function TopNav() {
  const { state, connected } = useGullyPass();
  const { openHelp } = useOnboarding();
  const { locale, setLocale, t } = useI18n();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const parity = state?.effectiveParity ?? 'EVEN';

  const navItems = [
    { to: '/', label: t('nav.driver'), icon: Compass },
    { to: '/captain', label: t('nav.captain'), icon: UserCheck },
    { to: '/admin', label: t('nav.admin'), icon: ShieldCheck },
    { to: '/demo', label: t('nav.demo'), icon: SplitSquareHorizontal },
  ];

  return (
    <header className="bg-white/95 backdrop-blur-md border-b border-[#e5eae7] sticky top-0 z-40">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-3">
        {/* Brand */}
        <NavLink
          to="/"
          className="flex items-center gap-2.5 whitespace-nowrap shrink-0 rounded-lg py-1 pr-1"
          aria-label="ParkEase Home"
        >
          <span className="w-9 h-9 rounded-xl bg-[#087f5b] text-white flex items-center justify-center shadow-xs">
            <span className="font-headline font-extrabold text-lg leading-none">P</span>
          </span>
          <div className="flex flex-col leading-none">
            <span className="font-headline font-bold text-[19px] tracking-tight text-[#102a2a]">
              Park<span className="text-[#087f5b]">Ease</span>
            </span>
            <span className="text-[10px] font-medium text-[#64748b] hidden sm:inline tracking-wide uppercase">
              Nagpur Smart Parking
            </span>
          </div>
        </NavLink>

        {/* Desktop Nav */}
        <nav className="hidden md:flex items-center gap-1 p-1 rounded-xl bg-[#f2f6f3] border border-[#e5eae7]" aria-label="Primary">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) =>
                  `inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-label-md whitespace-nowrap transition-all ${
                    isActive
                      ? 'bg-white text-[#087f5b] shadow-xs border border-[#e5eae7]'
                      : 'text-[#64748b] hover:text-[#172b2a] border border-transparent'
                  }`
                }
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        {/* Right utility controls */}
        <div className="flex items-center gap-2 shrink-0">
          {/* Live sync indicator */}
          <span
            className={`hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
              connected
                ? 'bg-[#ecfdf5] border-[#a7f3d0] text-[#065f46]'
                : 'bg-[#fffbeb] border-[#fde68a] text-[#92400e]'
            }`}
            title={connected ? 'Live updates connected' : 'Reconnecting to live stream'}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                connected ? 'bg-[#10b981]' : 'bg-[#f59e0b]'
              }`}
              aria-hidden="true"
            />
            <span>{connected ? 'Live' : 'Syncing'}</span>
          </span>

          {/* Odd/Even Day Pill */}
          <span
            className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#e8f3ef] border border-[#cde3dc] text-[#0f3f32] text-label-sm font-semibold whitespace-nowrap"
            title="Active alternate-day parking rule"
          >
            {t('nav.dayBadge', { parity })}
          </span>

          {/* Help / Guide button */}
          <button
            type="button"
            onClick={openHelp}
            aria-label="Help and guided tour"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#f2f6f3] border border-[#e5eae7] text-label-sm text-[#172b2a] hover:bg-[#e9f0ec] transition-colors"
          >
            <HelpCircle className="w-4 h-4 text-[#087f5b] shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">Help</span>
          </button>

          {/* Language Switcher */}
          <div className="inline-flex items-center gap-1 bg-[#f2f6f3] border border-[#e5eae7] rounded-lg px-2 py-1.5">
            <Globe className="w-3.5 h-3.5 text-[#64748b] hidden sm:inline shrink-0" aria-hidden="true" />
            <label htmlFor="global-locale-select" className="sr-only">
              Language
            </label>
            <select
              id="global-locale-select"
              value={locale}
              onChange={(e) => setLocale(e.target.value as AppLocale)}
              className="bg-transparent text-label-sm font-medium text-[#172b2a] outline-none cursor-pointer"
            >
              {LOCALE_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {/* Mobile Menu Toggle */}
          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileMenuOpen}
            className="md:hidden p-2 rounded-lg border border-[#e5eae7] bg-[#f2f6f3] text-[#172b2a]"
          >
            {mobileMenuOpen ? (
              <X className="w-5 h-5" aria-hidden="true" />
            ) : (
              <Menu className="w-5 h-5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Mobile Dropdown Navigation */}
      {mobileMenuOpen && (
        <nav
          className="md:hidden border-t border-[#e5eae7] bg-white px-3 py-3 flex flex-col gap-1 shadow-[var(--shadow-elevated)] animate-fade-up"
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
                  `flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-label-md transition-colors ${
                    isActive
                      ? 'bg-[#ecfdf5] text-[#087f5b] border border-[#a7f3d0]'
                      : 'text-[#172b2a] hover:bg-[#f2f6f3]'
                  }`
                }
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
          <div className="mt-2 pt-2 border-t border-[#e5eae7] flex items-center justify-between px-2 text-label-sm text-[#64748b]">
            <span>Active Rule: {t('nav.dayBadge', { parity })}</span>
            <span className={connected ? 'text-[#087f5b] font-semibold' : 'text-[#d97706]'}>
              {connected ? '● Live' : '● Syncing'}
            </span>
          </div>
        </nav>
      )}
    </header>
  );
}
