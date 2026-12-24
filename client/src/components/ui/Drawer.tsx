import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { X } from 'lucide-react';

interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  side?: 'right' | 'bottom';
  footer?: ReactNode;
  children: ReactNode;
}

export function Drawer({
  open,
  onClose,
  title,
  subtitle,
  side = 'right',
  footer,
  children,
}: DrawerProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  const isBottom = side === 'bottom';

  return (
    <div
      className={`fixed inset-0 z-[680] bg-[var(--pe-modal-overlay)] backdrop-blur-md flex ${
        isBottom ? 'items-end sm:items-center justify-center p-0 sm:p-4' : 'items-end md:items-stretch md:justify-end'
      }`}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`glass-strong flex flex-col overflow-hidden animate-fade-up ${
          isBottom
            ? 'w-full sm:max-w-lg max-h-[85vh] rounded-t-[28px] sm:rounded-[26px] border-t sm:border shadow-[0_24px_60px_rgba(0,0,0,0.28)]'
            : 'w-full max-h-[90vh] rounded-t-[28px] md:rounded-t-none md:rounded-l-[28px] md:h-full md:max-h-screen md:w-[440px] md:border-l'
        }`}
      >
        {/* Drag handle indicator (mobile / bottom sheet) */}
        <div className={`flex justify-center pt-2.5 pb-1 ${isBottom ? 'sm:hidden' : 'md:hidden'}`}>
          <span className="w-10 h-1 rounded-full bg-[var(--pe-border-strong)]" aria-hidden="true" />
        </div>

        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[var(--pe-border)] flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="text-title-lg text-[var(--pe-ink)] leading-snug truncate">{title}</h2>
            {subtitle && (
              <p className="text-label-sm text-[var(--pe-ink-muted)] truncate mt-0.5">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close drawer"
            className="w-9 h-9 rounded-full glass-pill flex items-center justify-center text-[var(--pe-ink-muted)] hover:text-[var(--pe-ink)] shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto p-5 flex flex-col gap-4">{children}</div>

        {/* Sticky footer */}
        {footer && (
          <div className="px-5 py-4 border-t border-[var(--pe-border)] bg-[var(--pe-surface-muted)] shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
