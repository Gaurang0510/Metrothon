import { useState } from 'react';
import { AlertTriangle, Check, Copy, QrCode, Ticket, X } from 'lucide-react';
import type { DriverLocalBooking } from '../../../shared/types';
import { formatDurationLabel } from '../../../shared/bookings';
import { useGullyPass } from '../context/GullyPassContext';
import { useI18n } from '../i18n';
import { BookingStatusBadge } from './BookingStatusBadge';
import { QrCodeDisplay } from './QrCodeDisplay';
import { EmptyState } from './ui/EmptyState';
import { ConfirmDialog } from './ui/ConfirmDialog';

function formatSlot(ts: number): string {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(ts));
  } catch {
    return new Date(ts).toLocaleString();
  }
}

export function DriverBookingsSection({ nowMs }: { nowMs: number }) {
  const { myBookings, markBookingArrived, cancelBooking, completeBooking, payBookingPenalty } =
    useGullyPass();
  const { t } = useI18n();
  const [qrModalBooking, setQrModalBooking] = useState<DriverLocalBooking | null>(null);
  const [cancelTarget, setCancelTarget] = useState<DriverLocalBooking | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const unpaidTotal = myBookings
    .filter((b) => b.penaltyStatus === 'UNPAID')
    .reduce((sum, b) => sum + (b.penaltyInr || 0), 0);

  const handleCopyToken = async (booking: DriverLocalBooking) => {
    try {
      await navigator.clipboard.writeText(booking.qrToken);
      setCopiedId(booking.id);
      window.setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Clipboard may be restricted in some browsers
    }
  };

  return (
    <section
      aria-labelledby="my-bookings-heading"
      className="glass-card rounded-[26px] p-5 sm:p-6 flex flex-col gap-4"
    >
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#e5eae7]">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-[#ecfdf5] text-[#087f5b] flex items-center justify-center">
            <Ticket className="w-4 h-4" aria-hidden="true" />
          </div>
          <div>
            <h2 id="my-bookings-heading" className="text-title-md text-[#172b2a]">
              {t('driver.myBookings')}
            </h2>
            <p className="text-[11px] text-[#64748b]">
              Saved on this device for quick QR access and status tracking
            </p>
          </div>
        </div>
        <span className="px-2.5 py-0.5 rounded-full bg-[#f0f4f1] border border-[#e5eae7] text-label-sm font-semibold text-[#172b2a] tabular-nums">
          {myBookings.length}
        </span>
      </div>

      {unpaidTotal > 0 && (
        <div
          role="alert"
          className="bg-[#fef2f2] border border-[#fecaca] text-[#991b1b] rounded-xl px-4 py-3 flex items-start gap-2.5 text-label-sm"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <p className="font-semibold">
              {t('penalty.outstandingBanner', { amount: unpaidTotal })}
            </p>
            <p className="opacity-90 mt-0.5">{t('penalty.outstandingHint')}</p>
          </div>
        </div>
      )}

      {myBookings.length === 0 ? (
        <EmptyState
          icon={<Ticket className="w-6 h-6" aria-hidden="true" />}
          title="No reserved slots yet"
          description={t('driver.noBookings')}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {myBookings.map((bkg) => {
            const remainingMin = Math.max(0, Math.round((bkg.endTime - nowMs) / 60000));
            const canCancel =
              bkg.status === 'CONFIRMED' || bkg.status === 'AWAITING_VERIFICATION';
            const canComplete = bkg.status === 'APPROVED' || bkg.status === 'ACTIVE';
            const hasPenalty = bkg.penaltyStatus !== 'NONE' && bkg.penaltyInr > 0;
            const isBusy = busyId === bkg.id;

            return (
              <article
                key={bkg.id}
                className="rounded-xl border border-[#e5eae7] bg-[#f7f9f7]/60 p-4 flex flex-col justify-between gap-3"
              >
                <div className="flex flex-col gap-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-label-md text-[#102a2a] font-bold">
                      {bkg.id}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <BookingStatusBadge status={bkg.status} />
                      {hasPenalty && (
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold tabular-nums border ${
                            bkg.penaltyStatus === 'UNPAID'
                              ? 'bg-[#fef2f2] border-[#fecaca] text-[#991b1b]'
                              : bkg.penaltyStatus === 'PAID'
                                ? 'bg-[#ecfdf5] border-[#a7f3d0] text-[#065f46]'
                                : 'bg-[#f1f5f9] border-[#cbd5e1] text-[#334155]'
                          }`}
                        >
                          {bkg.penaltyStatus === 'UNPAID'
                            ? `${t('penalty.unpaid')} · ₹${bkg.penaltyInr}`
                            : bkg.penaltyStatus === 'PAID'
                              ? `${t('penalty.paid')} · ₹${bkg.penaltyInr}`
                              : `${t('penalty.waived')} · ₹${bkg.penaltyInr}`}
                        </span>
                      )}
                    </div>
                  </div>
                  <p className="text-body-md font-semibold text-[#172b2a]">
                    {bkg.laneName}{' '}
                    <span className="font-mono text-label-sm font-medium text-[#64748b]">
                      · {bkg.vehicleReg} ({bkg.vehicleType})
                    </span>
                  </p>
                  <p className="text-label-sm text-[#64748b] tabular-nums">
                    {formatSlot(bkg.startTime)} → {formatSlot(bkg.endTime)} (
                    {formatDurationLabel(bkg.durationMinutes)}) ·{' '}
                    <strong className="text-[#172b2a]">₹{bkg.amountInr}</strong>
                    {remainingMin > 0 &&
                    (bkg.status === 'CONFIRMED' ||
                      bkg.status === 'AWAITING_VERIFICATION' ||
                      bkg.status === 'APPROVED' ||
                      bkg.status === 'ACTIVE')
                      ? ` · ${remainingMin}m left`
                      : ''}
                  </p>
                  {hasPenalty && bkg.penaltyReason && (
                    <p className="text-[11px] text-[#dc2626]">{bkg.penaltyReason}</p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#e5eae7]">
                  <button
                    type="button"
                    onClick={() => setQrModalBooking(bkg)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#e5eae7] text-label-sm font-semibold text-[#172b2a] hover:bg-[#edf2ee]"
                  >
                    <QrCode className="w-3.5 h-3.5 text-[#087f5b]" aria-hidden="true" />
                    <span>Show QR</span>
                  </button>

                  {bkg.penaltyStatus === 'UNPAID' && bkg.penaltyInr > 0 && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={async () => {
                        setBusyId(bkg.id);
                        await payBookingPenalty(bkg.id, bkg.qrToken);
                        setBusyId(null);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#dc2626] text-white text-label-sm font-semibold hover:bg-[#b91c1c] tabular-nums disabled:opacity-50"
                    >
                      {t('penalty.payBtn', { amount: bkg.penaltyInr })}
                    </button>
                  )}

                  {bkg.status === 'CONFIRMED' && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={async () => {
                        setBusyId(bkg.id);
                        await markBookingArrived(bkg.id, bkg.qrToken);
                        setBusyId(null);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#102a2a] text-white text-label-sm font-semibold hover:bg-[#172b2a] disabled:opacity-50"
                    >
                      {t('booking.markArrived')}
                    </button>
                  )}

                  {canComplete && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={async () => {
                        setBusyId(bkg.id);
                        await completeBooking(bkg.id, bkg.qrToken);
                        setBusyId(null);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#087f5b] text-white text-label-sm font-semibold hover:bg-[#06694b] disabled:opacity-50"
                    >
                      {t('booking.completeParking')}
                    </button>
                  )}

                  {canCancel && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => setCancelTarget(bkg)}
                      className="ml-auto px-3 py-1.5 rounded-lg border border-[#e5eae7] bg-white text-label-sm text-[#64748b] hover:text-[#dc2626] hover:border-[#fecaca] disabled:opacity-50"
                    >
                      {t('booking.cancelBooking')}
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* QR Pass Modal */}
      {qrModalBooking && (
        <div
          className="fixed inset-0 z-[650] bg-[var(--pe-modal-overlay)] backdrop-blur-md flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="qr-ticket-title"
          onClick={() => setQrModalBooking(null)}
        >
          <div
            className="w-full max-w-sm glass-strong rounded-[26px] overflow-hidden animate-fade-up"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[var(--pe-surface-muted)] border-b border-[var(--pe-border)] text-[var(--pe-ink)] px-5 py-4 flex items-start justify-between gap-2">
              <div>
                <h3 id="qr-ticket-title" className="text-title-md font-mono">
                  {qrModalBooking.id}
                </h3>
                <p className="text-label-sm text-[var(--pe-ink-muted)]">{qrModalBooking.laneName}</p>
              </div>
              <button
                type="button"
                onClick={() => setQrModalBooking(null)}
                aria-label={t('common.close')}
                className="w-8 h-8 rounded-full glass-pill flex items-center justify-center text-[var(--pe-ink-muted)] hover:text-[var(--pe-ink)]"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="p-6 flex flex-col items-center gap-4">
              <BookingStatusBadge status={qrModalBooking.status} />
              <QrCodeDisplay bookingId={qrModalBooking.id} qrToken={qrModalBooking.qrToken} size={205} />

              <button
                type="button"
                onClick={() => handleCopyToken(qrModalBooking)}
                className="inline-flex items-center gap-1.5 text-label-sm text-[#087f5b] hover:underline font-mono font-semibold"
              >
                {copiedId === qrModalBooking.id ? (
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>
                  {copiedId === qrModalBooking.id
                    ? 'Token copied'
                    : `Copy token: ${qrModalBooking.qrToken.slice(0, 12)}...`}
                </span>
              </button>

              <p className="text-label-sm text-[#64748b] text-center leading-relaxed">
                {t('booking.qrHint')}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Cancel Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title="Cancel this reservation?"
        description={
          cancelTarget
            ? `Your booking ${cancelTarget.id} at ${cancelTarget.laneName} will be cancelled and the slot released immediately.`
            : ''
        }
        confirmLabel="Yes, Cancel Booking"
        cancelLabel="Keep Booking"
        tone="danger"
        busy={Boolean(cancelTarget && busyId === cancelTarget.id)}
        onCancel={() => setCancelTarget(null)}
        onConfirm={async () => {
          if (!cancelTarget) return;
          setBusyId(cancelTarget.id);
          await cancelBooking(cancelTarget.id, cancelTarget.qrToken);
          setBusyId(null);
          setCancelTarget(null);
        }}
      />
    </section>
  );
}
