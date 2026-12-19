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
  CONFIRMED: 'bg-[#e8f3ef] border-[#cde3dc] text-[#0f3f32]',
  AWAITING_VERIFICATION: 'bg-[#fffbeb] border-[#fde68a] text-[#92400e]',
  APPROVED: 'bg-[#ecfdf5] border-[#a7f3d0] text-[#065f46]',
  ACTIVE: 'bg-[#087f5b] border-[#087f5b] text-white',
  COMPLETED: 'bg-[#f1f5f9] border-[#cbd5e1] text-[#334155]',
  CANCELLED: 'bg-[#f1f5f9] border-[#e2e8f0] text-[#64748b]',
  EXPIRED: 'bg-[#fffbeb] border-[#fde68a] text-[#92400e]',
  REJECTED: 'bg-[#fef2f2] border-[#fecaca] text-[#991b1b]',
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
