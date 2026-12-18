import { useState } from 'react';
import { AlertTriangle, Check, Copy, QrCode, X } from 'lucide-react';
import type { DriverLocalBooking } from '../types';
import { formatDurationLabel } from '../lib/bookings';
import { useGullyPass } from '../context/GullyPassContext';
import { useI18n } from '../i18n';
import { BookingStatusBadge } from './BookingStatusBadge';
import { QrCodeDisplay } from './QrCodeDisplay';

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
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const unpaidTotal = myBookings
    .filter((b) => b.penaltyStatus === 'UNPAID')
    .reduce((sum, b) => sum + (b.penaltyInr || 0), 0);

  const handleCopyToken = async (booking: DriverLocalBooking) => {
    try {
      await navigator.clipboard.writeText(booking.qrToken);
      setCopiedId(booking.id);
      window.setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Clipboard may be restricted in some iframes
    }
  };

  return (
    <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-lg p-5 flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-light-outline-variant/60">
        <h2 className="text-title-md text-light-on-surface">{t('driver.myBookings')}</h2>
        <span className="text-label-sm text-light-on-surface-variant tabular-nums">
          {myBookings.length}
        </span>
      </div>

      {unpaidTotal > 0 && (
        <div
          role="alert"
          className="bg-status-full-container border border-status-full/30 text-on-status-full-container rounded-md px-3.5 py-2.5 flex items-start gap-2.5 text-label-sm"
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
        <p className="py-4 text-body-md text-light-on-surface-variant">{t('driver.noBookings')}</p>
      ) : (
        <div className="divide-y divide-light-outline-variant/40">
          {myBookings.map((bkg) => {
            const remainingMin = Math.max(0, Math.round((bkg.endTime - nowMs) / 60000));
            const canCancel =
              bkg.status === 'CONFIRMED' || bkg.status === 'AWAITING_VERIFICATION';
            const canComplete = bkg.status === 'APPROVED' || bkg.status === 'ACTIVE';
            const hasPenalty = bkg.penaltyStatus !== 'NONE' && bkg.penaltyInr > 0;

            return (
              <div
                key={bkg.id}
                className="py-3 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="flex flex-col gap-0.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-label-md text-light-on-surface font-semibold">
                      {bkg.id}
                    </span>
                    <BookingStatusBadge status={bkg.status} />
                    {hasPenalty && (
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-sm text-[11px] font-medium tabular-nums ${
                          bkg.penaltyStatus === 'UNPAID'
                            ? 'bg-status-full-container text-on-status-full-container'
                            : bkg.penaltyStatus === 'PAID'
                              ? 'bg-status-free-container text-on-status-free-container'
                              : 'bg-slate-100 text-slate-700'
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
                  <p className="text-body-md text-light-on-surface">
                    {bkg.laneName} · {bkg.vehicleReg} ({bkg.vehicleType})
                  </p>
                  <p className="text-label-sm text-light-on-surface-variant tabular-nums">
                    {formatSlot(bkg.startTime)} → {formatSlot(bkg.endTime)} (
                    {formatDurationLabel(bkg.durationMinutes)}) · ₹{bkg.amountInr}
                    {remainingMin > 0 &&
                    (bkg.status === 'CONFIRMED' ||
                      bkg.status === 'AWAITING_VERIFICATION' ||
                      bkg.status === 'APPROVED' ||
                      bkg.status === 'ACTIVE')
                      ? ` · ${remainingMin}m left`
                      : ''}
                  </p>
                  {hasPenalty && bkg.penaltyReason && (
                    <p className="text-[11px] text-status-full mt-0.5">{bkg.penaltyReason}</p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setQrModalBooking(bkg)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-sm bg-light-surface-container-low border border-light-outline-variant text-label-sm text-light-on-surface hover:bg-light-surface-container"
                  >
                    <QrCode className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>QR</span>
                  </button>

                  {bkg.penaltyStatus === 'UNPAID' && bkg.penaltyInr > 0 && (
                    <button
                      type="button"
                      onClick={() => payBookingPenalty(bkg.id, bkg.qrToken)}
                      className="px-2.5 py-1.5 rounded-sm bg-status-full text-on-status-full text-label-sm hover:opacity-95 tabular-nums"
                    >
                      {t('penalty.payBtn', { amount: bkg.penaltyInr })}
                    </button>
                  )}

                  {bkg.status === 'CONFIRMED' && (
                    <button
                      type="button"
                      onClick={() => markBookingArrived(bkg.id, bkg.qrToken)}
                      className="px-2.5 py-1.5 rounded-sm bg-status-legal text-on-status-legal text-label-sm hover:opacity-95"
                    >
                      {t('booking.markArrived')}
                    </button>
                  )}

                  {canComplete && (
                    <button
                      type="button"
                      onClick={() => completeBooking(bkg.id, bkg.qrToken)}
                      className="px-2.5 py-1.5 rounded-sm bg-status-free text-on-status-free text-label-sm hover:bg-light-primary"
                    >
                      {t('booking.completeParking')}
                    </button>
                  )}

                  {canCancel && (
                    <button
                      type="button"
                      onClick={() => cancelBooking(bkg.id, bkg.qrToken)}
                      className="px-2.5 py-1.5 rounded-sm border border-light-outline-variant text-label-sm text-light-on-surface-variant hover:text-status-full hover:border-status-full/40"
                    >
                      {t('booking.cancelBooking')}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {qrModalBooking && (
        <div
          className="fixed inset-0 z-[500] bg-light-on-surface/45 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setQrModalBooking(null)}
        >
          <div
            className="w-full max-w-sm bg-light-surface-container-lowest border border-light-outline-variant rounded-lg p-6 flex flex-col items-center gap-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-full flex items-start justify-between gap-2">
              <div>
                <h3 className="text-title-md text-light-on-surface font-mono">
                  {qrModalBooking.id}
                </h3>
                <p className="text-label-sm text-light-on-surface-variant">
                  {qrModalBooking.laneName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setQrModalBooking(null)}
                aria-label={t('common.close')}
                className="p-1 text-light-on-surface-variant hover:text-light-on-surface"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <BookingStatusBadge status={qrModalBooking.status} />
            <QrCodeDisplay bookingId={qrModalBooking.id} qrToken={qrModalBooking.qrToken} size={210} />

            <button
              type="button"
              onClick={() => handleCopyToken(qrModalBooking)}
              className="inline-flex items-center gap-1.5 text-label-sm text-light-secondary hover:underline font-mono"
            >
              {copiedId === qrModalBooking.id ? (
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>
                {copiedId === qrModalBooking.id
                  ? 'Token copied'
                  : `Token: ${qrModalBooking.qrToken.slice(0, 12)}...`}
              </span>
            </button>

            <p className="text-label-sm text-light-on-surface-variant text-center">
              {t('booking.qrHint')}
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
