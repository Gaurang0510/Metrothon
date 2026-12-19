import type { ReactNode } from 'react';

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-10 px-6 gap-3">
      <div className="w-12 h-12 rounded-2xl glass-inset text-[var(--pe-ink-muted)] flex items-center justify-center">
        {icon}
      </div>
      <div className="flex flex-col gap-1 max-w-sm">
        <h3 className="text-title-md text-[var(--pe-ink)]">{title}</h3>
        <p className="text-body-md text-[var(--pe-ink-muted)]">{description}</p>
      </div>
      {action && <div className="pt-1">{action}</div>}
    </div>
  );
}
