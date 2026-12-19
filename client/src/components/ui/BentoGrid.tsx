import type { ReactNode } from 'react';

export function BentoGrid({
  children,
  cols = 6,
  className = '',
}: {
  children: ReactNode;
  cols?: 4 | 6 | 8;
  className?: string;
}) {
  const colClass =
    cols === 4
      ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'
      : cols === 8
        ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-8'
        : 'grid-cols-1 md:grid-cols-6';
  return <div className={`grid ${colClass} gap-3.5 sm:gap-4 ${className}`}>{children}</div>;
}

interface BentoCardProps {
  title: string;
  eyebrow?: string;
  description?: string;
  icon?: ReactNode;
  header?: ReactNode;
  footer?: ReactNode;
  span?: 'sm' | 'md' | 'lg' | 'auto';
  accent?: 'emerald' | 'neutral' | 'amber';
  onClick?: () => void;
  className?: string;
}

const SPAN_CLASSES: Record<NonNullable<BentoCardProps['span']>, string> = {
  auto: '',
  sm: 'md:col-span-2',
  md: 'md:col-span-3',
  lg: 'md:col-span-4',
};

export function BentoCard({
  title,
  eyebrow,
  description,
  icon,
  header,
  footer,
  span = 'sm',
  accent = 'neutral',
  onClick,
  className = '',
}: BentoCardProps) {
  const interactive = Boolean(onClick);
  const accentGlow =
    accent === 'emerald'
      ? 'before:bg-[radial-gradient(240px_circle_at_90%_0%,rgba(16,185,129,0.22),transparent_70%)]'
      : accent === 'amber'
        ? 'before:bg-[radial-gradient(240px_circle_at_90%_0%,rgba(245,158,11,0.18),transparent_70%)]'
        : 'before:bg-[radial-gradient(240px_circle_at_90%_0%,rgba(148,163,184,0.16),transparent_70%)]';

  const baseClass = `group relative overflow-hidden glass-card rounded-[24px] p-4 sm:p-5 flex flex-col justify-between gap-3 transition-all duration-200 ${SPAN_CLASSES[span]} ${accentGlow} before:pointer-events-none before:absolute before:inset-0 before:opacity-80 before:transition-opacity before:duration-300 hover:before:opacity-100 ${
    interactive
      ? 'cursor-pointer text-left hover:-translate-y-0.5 hover:!border-[var(--pe-border-strong)]'
      : ''
  } ${className}`;

  if (interactive) {
    return (
      <button type="button" onClick={onClick} className={baseClass}>
        <div className="relative z-10 flex flex-col gap-2 w-full">
          <div className="flex items-start justify-between gap-2">
            {eyebrow ? (
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--pe-ink-muted)]">
                {eyebrow}
              </span>
            ) : (
              <span />
            )}
            {icon && (
              <span className="w-8 h-8 rounded-full glass-inset flex items-center justify-center text-[#10b981] shrink-0 transition-transform duration-200 group-hover:scale-105">
                {icon}
              </span>
            )}
          </div>
          {header}
          <div>
            <h3 className="text-title-md text-[var(--pe-ink)] leading-snug">{title}</h3>
            {description && (
              <p className="text-label-sm text-[var(--pe-ink-muted)] mt-0.5 leading-relaxed">
                {description}
              </p>
            )}
          </div>
        </div>
        {footer && <div className="relative z-10 w-full">{footer}</div>}
      </button>
    );
  }

  return (
    <div className={baseClass}>
      <div className="relative z-10 flex flex-col gap-2">
        <div className="flex items-start justify-between gap-2">
          {eyebrow ? (
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--pe-ink-muted)]">
              {eyebrow}
            </span>
          ) : (
            <span />
          )}
          {icon && (
            <span className="w-8 h-8 rounded-full glass-inset flex items-center justify-center text-[#10b981] shrink-0">
              {icon}
            </span>
          )}
        </div>
        {header}
        <div>
          <h3 className="text-title-md text-[var(--pe-ink)] leading-snug">{title}</h3>
          {description && (
            <p className="text-label-sm text-[var(--pe-ink-muted)] mt-0.5 leading-relaxed">
              {description}
            </p>
          )}
        </div>
      </div>
      {footer && <div className="relative z-10">{footer}</div>}
    </div>
  );
}
