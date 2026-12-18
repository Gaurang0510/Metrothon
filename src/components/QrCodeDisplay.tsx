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
      color: { dark: '#0D1C2F', light: '#FFFFFF' },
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
        className="flex items-center justify-center rounded-md border border-light-outline-variant bg-light-surface-container-low text-label-sm text-light-on-surface-variant"
        style={{ width: size, height: size }}
      >
        QR...
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center gap-2.5">
      <img
        src={dataUrl}
        alt={`Verification QR code for booking ${bookingId}`}
        width={size}
        height={size}
        className="rounded-md border border-light-outline-variant bg-white"
      />
      {showDownload && (
        <a
          href={dataUrl}
          download={`GullyPass-${bookingId}.png`}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm bg-light-surface-container-low border border-light-outline-variant text-label-sm text-light-on-surface hover:bg-light-surface-container transition-colors"
        >
          <Download className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{t('booking.downloadQr')}</span>
        </a>
      )}
    </div>
  );
}
