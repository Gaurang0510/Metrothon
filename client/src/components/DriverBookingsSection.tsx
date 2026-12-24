import { useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  Footprints,
  Map as MapIcon,
  Navigation,
  QrCode,
  Ticket,
  X,
} from 'lucide-react';
import type { ComputedLane, DriverLocalBooking } from '../../../shared/types';
import { formatDurationLabel } from '../../../shared/bookings';
import { useGullyPass } from '../context/GullyPassContext';
import { useI18n } from '../i18n';
import { getLaneName } from '../i18n/locations';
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

function buildDirectionsUrl(
  lane: ComputedLane | undefined,
  fallbackLaneName: string,
  mode: 'driving' | 'walking'
): string {
  const destination = lane
    ? `${lane.center[0]},${lane.center[1]}`
    : encodeURIComponent(`${fallbackLaneName}, Nagpur`);
  return `https://www.google.com/maps/dir/?api=1&destination=${destination}&travelmode=${mode}`;
}

export function DriverBookingsSection({
  nowMs,
  onShowOnMap,
}: {
  nowMs: number;
  onShowOnMap?: (laneId: string) => void;
}) {
  const { state, myBookings, markBookingArrived, cancelBooking, completeBooking, payBookingPenalty } =
    useGullyPass();
  const { t, locale } = useI18n();
  const [qrModalBooking, setQrModalBooking] = useState<DriverLocalBooking | null>(null);
  const [cancelTarget, setCancelTarget] = useState<DriverLocalBooking | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const unpaidTotal = myBookings
    .filter((b) => b.penaltyStatus === 'UNPAID')
    .reduce((sum, b) => sum + (b.penaltyInr || 0), 0);

  const laneById = new Map<string, ComputedLane>(
    (state?.lanes ?? []).map((lane) => [lane.id, lane])
  );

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
      id="driver-bookings"
      aria-labelledby="my-bookings-heading"
      className="glass-card rounded-[26px] p-4 sm:p-6 flex flex-col gap-4"
    >
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--pe-border)]">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-full bg-[var(--pe-free-bg)] border border-[var(--pe-free-border)] text-[#10b981] flex items-center justify-center shrink-0">
            <Ticket className="w-4 h-4" aria-hidden="true" />
          </div>
          <div>
            <h2 id="my-bookings-heading" className="text-title-md text-[var(--pe-ink)]">
              {t('driver.myBookings')}
            </h2>
            <p className="text-[11px] text-[var(--pe-ink-muted)]">
              {t('driver.savedBookingsSub')} · {t('fee.pilotSimulation')}
            </p>
          </div>
        </div>
        <span className="px-2.5 py-0.5 rounded-full glass-inset text-label-sm font-semibold text-[var(--pe-ink)] tabular-nums shrink-0">
          {myBookings.length}
        </span>
      </div>

      {unpaidTotal > 0 && (
        <div
          role="alert"
          className="bg-[var(--pe-err-bg)] border border-[var(--pe-err-border)] text-[var(--pe-err-ink)] rounded-2xl px-4 py-3 flex items-start gap-2.5 text-label-sm"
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
          title={t('driver.noReservedTitle')}
          description={t('driver.noBookings')}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {myBookings.map((bkg) => {
            const lane = laneById.get(bkg.laneId);
            const remainingMin = Math.max(0, Math.round((bkg.endTime - nowMs) / 60000));
            const canCancel =
              bkg.status === 'CONFIRMED' || bkg.status === 'AWAITING_VERIFICATION';
            const canComplete = bkg.status === 'APPROVED' || bkg.status === 'ACTIVE';
            const isFindingVehicle =
              bkg.status === 'APPROVED' || bkg.status === 'ACTIVE';
            const isTerminal =
              bkg.status === 'COMPLETED' ||
              bkg.status === 'CANCELLED' ||
              bkg.status === 'EXPIRED' ||
              bkg.status === 'REJECTED';
            const navMode = isFindingVehicle ? 'walking' : 'driving';
            const navUrl = buildDirectionsUrl(lane, bkg.laneName, navMode);
            const navLabel = isFindingVehicle ? t('driver.findVehicle') : t('driver.navigate');
            const hasPenalty = bkg.penaltyStatus !== 'NONE' && bkg.penaltyInr > 0;
            const isBusy = busyId === bkg.id;

            return (
              <article
                key={bkg.id}
                className="glass-inset rounded-[22px] p-4 flex flex-col justify-between gap-3"
              >
                <div className="flex flex-col gap-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-label-md text-[var(--pe-ink)] font-bold">
                      {bkg.id}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <BookingStatusBadge status={bkg.status} />
                      {hasPenalty && (
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold tabular-nums border ${
                            bkg.penaltyStatus === 'UNPAID'
                              ? 'bg-[var(--pe-err-bg)] border-[var(--pe-err-border)] text-[var(--pe-err-ink)]'
                              : bkg.penaltyStatus === 'PAID'
                                ? 'bg-[var(--pe-free-bg)] border-[var(--pe-free-border)] text-[var(--pe-free-ink)]'
                                : 'bg-[var(--pe-surface-subtle)] border-[var(--pe-border)] text-[var(--pe-ink-muted)]'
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
                  <p className="text-body-md font-semibold text-[var(--pe-ink)]">
                    {getLaneName(lane, locale, bkg.laneName)}{' '}
                    <span className="font-mono text-label-sm font-medium text-[var(--pe-ink-muted)]">
                      · {bkg.vehicleReg} ({bkg.vehicleType})
                    </span>
                  </p>
                  <p className="text-label-sm text-[var(--pe-ink-muted)] tabular-nums">
                    {formatSlot(bkg.startTime)} → {formatSlot(bkg.endTime)} (
                    {formatDurationLabel(bkg.durationMinutes)}) ·{' '}
                    {t('booking.demoPayment')} <strong className="text-[var(--pe-ink)]">₹{bkg.amountInr}</strong>
                    {remainingMin > 0 &&
                    (bkg.status === 'CONFIRMED' ||
                      bkg.status === 'AWAITING_VERIFICATION' ||
                      bkg.status === 'APPROVED' ||
                      bkg.status === 'ACTIVE')
                      ? ` · ${t('common.left', { min: remainingMin })}`
                      : ''}
                  </p>
                  {hasPenalty && bkg.penaltyReason && (
                    <p className="text-[11px] text-[#ef4444]">{bkg.penaltyReason}</p>
                  )}
                </div>

                {/* Primary Actions: Show QR + Navigate / Find Vehicle + Show on Map */}
                <div className="flex flex-wrap items-center gap-2 pt-2.5 border-t border-[var(--pe-border)]">
                  {!isTerminal ? (
                    <button
                      type="button"
                      onClick={() => setQrModalBooking(bkg)}
                      className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full glass-pill text-label-sm font-semibold text-[var(--pe-ink)] hover:bg-[var(--pe-surface-subtle)] transition-colors"
                    >
                      <QrCode className="w-3.5 h-3.5 text-[#10b981]" aria-hidden="true" />
                      <span>{t('driver.showQr')}</span>
                    </button>
                  ) : bkg.status === 'COMPLETED' ? (
                    <span className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full glass-inset text-label-sm font-semibold text-[var(--pe-ink-muted)]">
                      <QrCode className="w-3.5 h-3.5 opacity-60" aria-hidden="true" />
                      <span>QR Already Used</span>
                    </span>
                  ) : null}

                  {!isTerminal && (
                    <a
                      href={navUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={
                        isFindingVehicle
                          ? `Walking directions to find your vehicle at ${bkg.laneName}`
                          : `Navigate to parking at ${bkg.laneName}`
                      }
                      className={`min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-label-sm font-semibold transition-all ${
                        isFindingVehicle || bkg.status === 'CONFIRMED' || bkg.status === 'AWAITING_VERIFICATION'
                          ? 'glass-cta'
                          : 'rounded-full glass-pill text-[var(--pe-ink)] hover:bg-[var(--pe-surface-subtle)]'
                      }`}
                    >
                      {isFindingVehicle ? (
                        <Footprints className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      ) : (
                        <Navigation className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      )}
                      <span>{navLabel}</span>
                      <ExternalLink className="w-3 h-3 opacity-75 shrink-0" aria-hidden="true" />
                    </a>
                  )}

                  {onShowOnMap && (
                    <button
                      type="button"
                      onClick={() => onShowOnMap(bkg.laneId)}
                      aria-label={`Locate ${bkg.laneName} on live map`}
                      title="Show on live map"
                      className="min-h-[38px] min-w-[38px] rounded-full glass-pill flex items-center justify-center text-[var(--pe-ink)] hover:bg-[var(--pe-surface-subtle)] transition-colors"
                    >
                      <MapIcon className="w-3.5 h-3.5 text-[#10b981]" aria-hidden="true" />
                    </button>
                  )}

                  {bkg.penaltyStatus === 'UNPAID' && bkg.penaltyInr > 0 && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={async () => {
                        setBusyId(bkg.id);
                        await payBookingPenalty(bkg.id, bkg.qrToken);
                        setBusyId(null);
                      }}
                      className="min-h-[38px] px-3.5 py-1.5 rounded-full bg-[#dc2626] text-white text-label-sm font-semibold hover:bg-[#b91c1c] tabular-nums disabled:opacity-50"
                    >
                      {t('penalty.payBtn', { amount: bkg.penaltyInr })} · {t('booking.demoPayment')}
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
                      className="min-h-[38px] px-3.5 py-1.5 rounded-full glass-cta-emerald text-label-sm font-semibold disabled:opacity-50"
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
                      className="min-h-[38px] px-3.5 py-1.5 rounded-full glass-cta-emerald text-label-sm font-semibold disabled:opacity-50"
                    >
                      {t('booking.completeParking')}
                    </button>
                  )}

                  {canCancel && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => setCancelTarget(bkg)}
                      className="ml-auto min-h-[38px] px-3 py-1.5 rounded-full glass-pill text-label-sm text-[var(--pe-ink-muted)] hover:text-[#ef4444] disabled:opacity-50"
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

      {/* QR Pass Modal (includes direct Navigate / Find Vehicle button!) */}
      {qrModalBooking && (() => {
        const modalLane = laneById.get(qrModalBooking.laneId);
        const modalIsWalking =
          qrModalBooking.status === 'APPROVED' ||
          qrModalBooking.status === 'ACTIVE' ||
          qrModalBooking.status === 'COMPLETED';
        const modalNavUrl = buildDirectionsUrl(
          modalLane,
          qrModalBooking.laneName,
          modalIsWalking ? 'walking' : 'driving'
        );

        return (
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
                  <p className="text-label-sm text-[var(--pe-ink-muted)]">
                    {getLaneName(modalLane, locale, qrModalBooking.laneName)}
                  </p>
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

                <a
                  href={modalNavUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 text-label-md glass-cta"
                >
                  {modalIsWalking ? (
                    <Footprints className="w-4 h-4 shrink-0" aria-hidden="true" />
                  ) : (
                    <Navigation className="w-4 h-4 shrink-0" aria-hidden="true" />
                  )}
                  <span>
                    {modalIsWalking ? t('driver.walkToVehicle') : t('driver.navigateToParking')}
                  </span>
                  <ExternalLink className="w-3.5 h-3.5 opacity-80 shrink-0" aria-hidden="true" />
                </a>

                <button
                  type="button"
                  onClick={() => handleCopyToken(qrModalBooking)}
                  className="inline-flex items-center gap-1.5 text-label-sm text-[#10b981] hover:underline font-mono font-semibold"
                >
                  {copiedId === qrModalBooking.id ? (
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>
                    {copiedId === qrModalBooking.id
                      ? t('driver.tokenCopied')
                      : `${t('driver.copyToken')}: ${qrModalBooking.qrToken.slice(0, 12)}...`}
                  </span>
                </button>

                <p className="text-label-sm text-[var(--pe-ink-muted)] text-center leading-relaxed">
                  {t('booking.qrHint')}
                </p>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Cancel Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title={t('driver.cancelTitle')}
        description={
          cancelTarget
            ? t('driver.cancelDesc', { id: cancelTarget.id, lane: cancelTarget.laneName })
            : ''
        }
        confirmLabel={t('driver.cancelConfirm')}
        cancelLabel={t('driver.keepBooking')}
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
