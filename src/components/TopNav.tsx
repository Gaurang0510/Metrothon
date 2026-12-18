import { NavLink } from 'react-router-dom';
import { useGullyPass } from '../context/GullyPassContext';

const NAV_ITEMS = [
  { to: '/', label: 'Driver' },
  { to: '/captain', label: 'Captain' },
  { to: '/admin', label: 'Admin' },
  { to: '/demo', label: 'Demo' },
];

export function TopNav() {
  const { state } = useGullyPass();
  const parity = state?.effectiveParity ?? 'EVEN';

  return (
    <header className="bg-light-surface-container-lowest border-b border-light-outline-variant sticky top-0 z-40">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4 sm:gap-8">
        <NavLink
          to="/"
          className="font-headline text-xl tracking-tight text-light-on-surface whitespace-nowrap shrink-0"
        >
          GullyPass
        </NavLink>

        <nav className="flex items-center gap-4 sm:gap-6 overflow-x-auto" aria-label="Primary">
          {NAV_ITEMS.map((item) => (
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

        <NavLink
          to="/admin"
          className="hidden sm:inline-flex items-center px-3 py-1 rounded-sm bg-status-legal-container text-on-status-legal-container text-label-sm whitespace-nowrap shrink-0 hover:bg-light-surface-container transition-colors"
        >
          {parity} Day
        </NavLink>
      </div>
    </header>
  );
}
