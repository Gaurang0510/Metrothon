import { useEffect, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { Camera, CheckCircle2, ImageUp, ShieldAlert, XCircle } from 'lucide-react';
import type { BookingSummary } from '../../../shared/types';
import { useGullyPass } from '../context/GullyPassContext';
import { useI18n } from '../i18n';
import { BookingStatusBadge } from './BookingStatusBadge';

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

export function CaptainQrScanner({ onVerifiedChange }: { onVerifiedChange?: () => void }) {
  const { verifyCaptainQr, approveCaptainQr, rejectCaptainQr } = useGullyPass();
  const { t } = useI18n();

  const [manualToken, setManualToken] = useState('');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [scannedToken, setScannedToken] = useState('');
  const [verifiedBooking, setVerifiedBooking] = useState<BookingSummary | null>(null);
  const [canApprove, setCanApprove] = useState(false);
  const [verifyMessage, setVerifyMessage] = useState<{ text: string; tone: 'error' | 'warning' | 'success' } | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [actionBusy, setActionBusy] = useState(false);

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const readerId = 'gullypass-captain-qr-reader';

  const stopCamera = async () => {
    if (scannerRef.current) {
      try {
        await scannerRef.current.stop();
        scannerRef.current.clear();
      } catch {
        // Already stopped
      }
      scannerRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, []);

  const runVerification = async (rawPayload: string) => {
    setVerifying(true);
    setVerifyMessage(null);
    setVerifiedBooking(null);
    setCanApprove(false);

    // Extract raw token if payload is JSON { v:1, token }
    let tokenToSend = rawPayload.trim();
    if (tokenToSend.startsWith('{')) {
      try {
        const parsed = JSON.parse(tokenToSend) as { token?: string };
        if (parsed.token) tokenToSend = parsed.token;
      } catch {
        // Keep raw
      }
    }

    const res = await verifyCaptainQr(tokenToSend);
    setVerifying(false);

    if (!res.ok) {
      setVerifyMessage({ text: res.error ?? 'Verification failed.', tone: 'error' });
      if (res.booking) setVerifiedBooking(res.booking);
      return;
    }

    setScannedToken(tokenToSend);
    setVerifiedBooking(res.booking ?? null);
    setCanApprove(Boolean(res.canApprove));
    if (res.warning) {
      setVerifyMessage({ text: res.warning, tone: 'warning' });
    } else {
      setVerifyMessage({ text: 'Valid QR booking verified for your assigned lane.', tone: 'success' });
    }
  };

  const startCamera = async () => {
    setCameraError('');
    try {
      const scanner = new Html5Qrcode(readerId);
      scannerRef.current = scanner;
      setCameraActive(true);
      await scanner.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 220, height: 220 } },
        async (decodedText) => {
          await stopCamera();
          await runVerification(decodedText);
        },
        () => {
          // Ignore frame decode misses
        }
      );
    } catch {
      setCameraActive(false);
      setCameraError('Camera unavailable or permission denied. Upload a QR image or paste the token below.');
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCameraError('');
    try {
      const scanner = new Html5Qrcode(readerId);
      const decoded = await scanner.scanFile(file, false);
      scanner.clear();
      await runVerification(decoded);
    } catch {
      setCameraError('Could not read a valid QR code from that image.');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleApprove = async () => {
    if (!verifiedBooking || !scannedToken) return;
    setActionBusy(true);
    const res = await approveCaptainQr(verifiedBooking.id, scannedToken);
    setActionBusy(false);
    if (!res.ok) {
      setVerifyMessage({ text: res.error ?? 'Could not approve.', tone: 'error' });
      return;
    }
    setVerifiedBooking(res.booking ?? null);
    setCanApprove(false);
    setVerifyMessage({ text: 'Parking Approved! Verification timestamp recorded.', tone: 'success' });
    onVerifiedChange?.();
  };

  const handleReject = async () => {
    if (!verifiedBooking || !scannedToken) return;
    setActionBusy(true);
    const res = await rejectCaptainQr(verifiedBooking.id, scannedToken, rejectReason.trim() || undefined);
    setActionBusy(false);
    if (!res.ok) {
      setVerifyMessage({ text: res.error ?? 'Could not reject.', tone: 'error' });
      return;
    }
    setVerifiedBooking(res.booking ?? null);
    setCanApprove(false);
    setRejectReason('');
    setVerifyMessage({ text: 'Booking rejected and logged in audit trail.', tone: 'warning' });
    onVerifiedChange?.();
  };

  return (
    <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-lg p-5 flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-title-md text-light-on-surface">{t('captain.qrScanner')}</h2>
          <p className="text-label-sm text-light-on-surface-variant">{t('captain.laneRestricted')}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!cameraActive ? (
            <button
              type="button"
              onClick={startCamera}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-sm bg-light-secondary text-light-on-secondary text-label-sm hover:opacity-95"
            >
              <Camera className="w-4 h-4" aria-hidden="true" />
              <span>{t('captain.startCamera')}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={stopCamera}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-sm bg-status-full text-on-status-full text-label-sm"
            >
              <span>{t('captain.stopCamera')}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-sm bg-light-surface-container-low border border-light-outline-variant text-label-sm text-light-on-surface hover:bg-light-surface-container"
          >
            <ImageUp className="w-4 h-4" aria-hidden="true" />
            <span>{t('captain.uploadQr')}</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleFileUpload}
            className="sr-only"
          />
        </div>
      </div>

      {/* Camera viewport container */}
      <div
        id={readerId}
        className={`w-full max-w-sm mx-auto overflow-hidden rounded-md border border-light-outline-variant ${
          cameraActive ? 'min-h-[240px]' : 'h-0 border-0'
        }`}
      />

      {cameraError && (
        <div className="bg-status-filling-container text-on-status-filling-container rounded-sm px-3 py-2 text-label-sm">
          {cameraError}
        </div>
      )}

      {/* Manual Verification Fallback */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (manualToken.trim()) runVerification(manualToken);
        }}
        className="flex flex-wrap gap-2"
      >
        <input
          type="text"
          value={manualToken}
          onChange={(e) => setManualToken(e.target.value)}
          placeholder="Paste QR token (PK-...)"
          aria-label="QR verification token"
          className="flex-1 min-w-[200px] bg-light-surface-container-low border border-light-outline-variant rounded-sm px-3 py-2 font-mono text-body-md text-light-on-surface"
        />
        <button
          type="submit"
          disabled={verifying || !manualToken.trim()}
          className="px-4 py-2 rounded-sm bg-light-on-surface text-white text-label-sm hover:opacity-90 disabled:opacity-50"
        >
          {verifying ? '...' : t('captain.manualVerify')}
        </button>
      </form>

      {verifyMessage && (
        <div
          role={verifyMessage.tone === 'error' ? 'alert' : 'status'}
          className={`rounded-xl border px-3.5 py-2.5 text-label-sm flex items-center gap-2 ${
            verifyMessage.tone === 'success'
              ? 'bg-[#ecfdf5] border-[#a7f3d0] text-[#065f46]'
              : verifyMessage.tone === 'warning'
                ? 'bg-[#fffbeb] border-[#fde68a] text-[#92400e]'
                : 'bg-[#fef2f2] border-[#fecaca] text-[#991b1b]'
          }`}
        >
          {verifyMessage.tone === 'success' && <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />}
          {verifyMessage.tone === 'warning' && <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />}
          {verifyMessage.tone === 'error' && <XCircle className="w-4 h-4 shrink-0" aria-hidden="true" />}
          <span>{verifyMessage.text}</span>
        </div>
      )}

      {/* Verified Booking Card */}
      {verifiedBooking && (
        <div className="border border-light-outline-variant rounded-md p-4 bg-light-surface-container-low/40 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="font-mono text-title-md text-light-on-surface font-semibold">
                {verifiedBooking.id}
              </span>
              <p className="text-label-sm text-light-on-surface-variant">
                {verifiedBooking.driverName} · {verifiedBooking.driverMobileMasked}
              </p>
            </div>
            <BookingStatusBadge status={verifiedBooking.status} />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-label-sm border-t border-light-outline-variant/60 pt-2.5">
            <div>
              <span className="text-light-on-surface-variant">Vehicle</span>
              <p className="font-mono font-semibold text-light-on-surface">
                {verifiedBooking.vehicleReg} ({verifiedBooking.vehicleType})
              </p>
            </div>
            <div>
              <span className="text-light-on-surface-variant">Assigned Lane</span>
              <p className="text-light-on-surface">{verifiedBooking.laneName}</p>
            </div>
            <div>
              <span className="text-light-on-surface-variant">{t('booking.demoPayment')}</span>
              <p className="text-light-on-surface font-semibold">
                {verifiedBooking.paymentStatus} · ₹{verifiedBooking.amountInr}
              </p>
            </div>
            <div className="col-span-2 sm:col-span-3">
              <span className="text-light-on-surface-variant">Reserved Window</span>
              <p className="text-light-on-surface tabular-nums">
                {formatSlot(verifiedBooking.startTime)} → {formatSlot(verifiedBooking.endTime)}
              </p>
            </div>
          </div>

          {canApprove && (
            <div className="flex flex-col gap-2.5 pt-2 border-t border-light-outline-variant/60">
              <input
                type="text"
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder={t('captain.rejectReason')}
                className="bg-light-surface-container-lowest border border-light-outline-variant rounded-sm px-3 py-2 text-body-md text-light-on-surface"
              />
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={handleApprove}
                  className="py-2.5 rounded-sm bg-status-free text-on-status-free text-label-md hover:bg-light-primary disabled:opacity-50"
                >
                  {t('captain.approveParking')}
                </button>
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={handleReject}
                  className="py-2.5 rounded-sm bg-status-full text-on-status-full text-label-md hover:opacity-95 disabled:opacity-50"
                >
                  {t('captain.rejectParking')}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
