import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Printer, QrCode } from 'lucide-react';
import type { ComputedLane } from '../../../shared/types';
import { useI18n } from '../i18n';
import { getLaneName } from '../i18n/locations';

function LaneQrCard({ lane, label }: { lane: ComputedLane; label: string }) {
  const [dataUrl, setDataUrl] = useState('');
  const targetUrl = `${window.location.origin}/?lane=${encodeURIComponent(lane.id)}`;

  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(targetUrl, {
      width: 160,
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
  }, [targetUrl]);

  return (
    <div className="border border-light-outline-variant/70 rounded-lg p-3 flex flex-col items-center gap-2 text-center bg-white text-slate-900 break-inside-avoid">
      <p className="text-label-md font-bold leading-snug">{label}</p>
      {dataUrl ? (
        <img src={dataUrl} alt={`QR signboard for ${label}`} width={140} height={140} className="block" />
      ) : (
        <div className="w-[140px] h-[140px] bg-slate-100 animate-pulse rounded" />
      )}
      <p className="text-[10px] font-mono text-slate-600 break-all">/?lane={lane.id}</p>
    </div>
  );
}

export function AdminPrintableQrs({ lanes }: { lanes: ComputedLane[] }) {
  const { t, locale } = useI18n();

  return (
    <div className="mt-5 pt-4 border-t border-light-outline-variant/60 flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <QrCode className="w-4 h-4 text-[#10b981]" aria-hidden="true" />
          <h3 className="text-title-md text-light-on-surface">{t('admin.printQr')}</h3>
        </div>
        <button
          type="button"
          onClick={() => window.print()}
          className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-sm bg-light-primary text-white text-label-sm font-semibold hover:opacity-90"
        >
          <Printer className="w-4 h-4" aria-hidden="true" />
          <span>{t('admin.print')}</span>
        </button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
        {lanes.map((lane) => (
          <LaneQrCard key={lane.id} lane={lane} label={getLaneName(lane, locale)} />
        ))}
      </div>
    </div>
  );
}
