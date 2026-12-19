import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  PlayCircle,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type { BookingStatus } from '../../../shared/types';
import { useI18n } from '../i18n';
import type { TranslationKey } from '../i18n/en';

const STATUS_STYLE: Record<BookingStatus, string> = {
  CONFIRMED: 'bg-[var(--pe-legal-bg)] border-[var(--pe-legal-border)] text-[var(--pe-legal-ink)]',
  AWAITING_VERIFICATION: 'bg-[var(--pe-warn-bg)] border-[var(--pe-warn-border)] text-[var(--pe-warn-ink)]',
  APPROVED: 'bg-[var(--pe-free-bg)] border-[var(--pe-free-border)] text-[var(--pe-free-ink)]',
  ACTIVE: 'bg-[#10b981] border-[#10b981] text-[#062118]',
  COMPLETED: 'bg-[var(--pe-surface-subtle)] border-[var(--pe-border)] text-[var(--pe-ink-soft)]',
  CANCELLED: 'bg-[var(--pe-surface-muted)] border-[var(--pe-border)] text-[var(--pe-ink-muted)]',
  EXPIRED: 'bg-[var(--pe-warn-bg)] border-[var(--pe-warn-border)] text-[var(--pe-warn-ink)]',
  REJECTED: 'bg-[var(--pe-err-bg)] border-[var(--pe-err-border)] text-[var(--pe-err-ink)]',
};

export function BookingStatusBadge({ status }: { status: BookingStatus }) {
  const { t } = useI18n();
  const key = `status.${status}` as TranslationKey;
  return (
    <span
      className={`inline-flex items-center gap-1 px-2.5 py-0.5 border rounded-full text-[11px] font-semibold whitespace-nowrap ${STATUS_STYLE[status]}`}
    >
      {status === 'CONFIRMED' && <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />}
      {status === 'AWAITING_VERIFICATION' && <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />}
      {status === 'APPROVED' && <ShieldCheck className="w-3 h-3 shrink-0" aria-hidden="true" />}
      {status === 'ACTIVE' && <PlayCircle className="w-3 h-3 shrink-0" aria-hidden="true" />}
      {status === 'COMPLETED' && <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />}
      {status === 'CANCELLED' && <XCircle className="w-3 h-3 shrink-0" aria-hidden="true" />}
      {status === 'EXPIRED' && <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />}
      {status === 'REJECTED' && <Ban className="w-3 h-3 shrink-0" aria-hidden="true" />}
      <span>{t(key)}</span>
    </span>
  );
}
