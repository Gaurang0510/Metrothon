import type { BookingStatus } from '../types';
import { useI18n } from '../i18n';
import type { TranslationKey } from '../i18n/en';

const STATUS_STYLE: Record<BookingStatus, string> = {
  CONFIRMED: 'bg-status-legal-container text-on-status-legal-container',
  AWAITING_VERIFICATION: 'bg-status-filling-container text-on-status-filling-container',
  APPROVED: 'bg-status-free-container text-on-status-free-container',
  ACTIVE: 'bg-status-free text-on-status-free',
  COMPLETED: 'bg-slate-100 text-slate-700',
  CANCELLED: 'bg-slate-100 text-slate-600',
  EXPIRED: 'bg-status-filling-container text-on-status-filling-container',
  REJECTED: 'bg-status-full-container text-on-status-full-container',
};

export function BookingStatusBadge({ status }: { status: BookingStatus }) {
  const { t } = useI18n();
  const key = `status.${status}` as TranslationKey;
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-sm text-label-sm whitespace-nowrap ${STATUS_STYLE[status]}`}
    >
      {t(key)}
    </span>
  );
}
