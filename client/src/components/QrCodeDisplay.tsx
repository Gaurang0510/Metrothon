import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Download } from 'lucide-react';
import { useI18n } from '../i18n';

interface QrCodeDisplayProps {
  bookingId: string;
  qrToken: string;
  size?: number;
  showDownload?: boolean;
}

export function QrCodeDisplay({
  bookingId,
  qrToken,
  size = 200,
  showDownload = true,
}: QrCodeDisplayProps) {
  const { t } = useI18n();
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    let cancelled = false;
    // Encodes ONLY version + secure opaque token (zero personal information)
    const payload = JSON.stringify({ v: 1, token: qrToken });
    QRCode.toDataURL(payload, {
      width: size,
      margin: 2,
      color: { dark: '#102A2A', light: '#FFFFFF' },
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        if (!cancelled) setDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [qrToken, size]);

  if (!dataUrl) {
    return (
      <div
        className="flex items-center justify-center rounded-xl border border-[#e5eae7] skeleton text-label-sm text-[#475569]"
        style={{ width: size, height: size }}
      >
        Generating QR...
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center gap-3">
      <div className="p-2.5 rounded-2xl bg-white border border-[#e5eae7] shadow-xs">
        <img
          src={dataUrl}
          alt={`Verification QR code for booking ${bookingId}`}
          width={size}
          height={size}
          className="rounded-lg block"
        />
      </div>
      {showDownload && (
        <a
          href={dataUrl}
          download={`ParkEase-${bookingId}.png`}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#f2f6f3] border border-[#e5eae7] text-label-sm font-semibold text-[#172b2a] hover:bg-[#e9f0ec] transition-colors"
        >
          <Download className="w-3.5 h-3.5 text-[#087f5b]" aria-hidden="true" />
          <span>{t('booking.downloadQr')}</span>
        </a>
      )}
    </div>
  );
}
