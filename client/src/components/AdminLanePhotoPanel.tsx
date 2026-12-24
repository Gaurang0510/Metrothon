import { useState } from 'react';
import { Camera, Trash2, Upload } from 'lucide-react';
import type { ComputedLane } from '../../../shared/types';
import { useGullyPass } from '../context/GullyPassContext';
import { useI18n } from '../i18n';
import { getLaneName } from '../i18n/locations';
import { resizePhotoForUpload } from '../lib/imageResize';

export function AdminLanePhotoPanel({ lanes }: { lanes: ComputedLane[] }) {
  const { uploadAdminLanePhoto, deleteAdminLanePhoto } = useGullyPass();
  const { t, locale } = useI18n();

  const [selectedLaneId, setSelectedLaneId] = useState<string>(lanes[0]?.id ?? '');
  const [caption, setCaption] = useState('');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const lane = lanes.find((l) => l.id === selectedLaneId) ?? lanes[0];
  const photos = lane?.photoUrls ?? [];
  const captions = lane?.photoCaptions ?? {};

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setError('');
    const file = e.target.files?.[0] ?? null;
    if (!file) {
      setSelectedFile(null);
      setPreviewUrl(null);
      return;
    }
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('Only JPEG, PNG, and WebP images are allowed.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('Image must be 5 MB or smaller.');
      return;
    }
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
  };

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lane || !selectedFile) return;
    if (!caption.trim()) {
      setError(t('photos.captionLabel'));
      return;
    }
    setBusy(true);
    setError('');
    try {
      const resizedBlob = await resizePhotoForUpload(selectedFile);
      const res = await uploadAdminLanePhoto(lane.id, resizedBlob, caption.trim());
      if (!res.ok) {
        setError(res.error ?? 'Upload failed.');
      } else {
        setCaption('');
        setSelectedFile(null);
        setPreviewUrl(null);
      }
    } catch {
      setError('Could not process image.');
    } finally {
      setBusy(false);
    }
  };

  if (!lane) return null;

  return (
    <div className="mt-5 pt-4 border-t border-light-outline-variant/60 flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Camera className="w-4 h-4 text-[#10b981]" aria-hidden="true" />
          <h3 className="text-title-md text-light-on-surface">{t('photos.title')}</h3>
        </div>
        <select
          aria-label="Select lane for photos"
          value={lane.id}
          onChange={(e) => setSelectedLaneId(e.target.value)}
          className="min-h-[44px] bg-light-surface-container-low border border-light-outline-variant rounded-sm px-3 py-1.5 text-label-sm text-light-on-surface"
        >
          {lanes.map((l) => (
            <option key={l.id} value={l.id}>
              {getLaneName(l, locale)} ({(l.photoUrls ?? []).length}/5)
            </option>
          ))}
        </select>
      </div>

      <p className="text-label-sm text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg px-3 py-2">
        {t('photos.privacyNote')}
      </p>

      <form onSubmit={handleUpload} className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
        <div className="flex flex-col gap-1">
          <label className="text-label-sm text-light-on-surface-variant" htmlFor="admin-photo-file">
            JPEG / PNG / WebP (max 5 MB)
          </label>
          <input
            id="admin-photo-file"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={handleFileChange}
            className="min-h-[44px] text-label-sm text-light-on-surface"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label className="text-label-sm text-light-on-surface-variant" htmlFor="admin-photo-caption">
            {t('photos.captionLabel')}
          </label>
          <input
            id="admin-photo-caption"
            type="text"
            required
            maxLength={140}
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder={t('photos.captionPlaceholder')}
            className="min-h-[44px] bg-light-surface-container-low border border-light-outline-variant rounded-sm px-3 py-1.5 text-body-md text-light-on-surface"
          />
        </div>
        <button
          type="submit"
          disabled={busy || !selectedFile || photos.length >= 5}
          className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-sm bg-light-primary text-white text-label-sm font-semibold hover:opacity-90 disabled:opacity-50"
        >
          <Upload className="w-4 h-4" aria-hidden="true" />
          <span>{busy ? '...' : t('photos.upload')}</span>
        </button>
      </form>

      {previewUrl && (
        <div className="flex items-center gap-3">
          <img src={previewUrl} alt="Upload preview" className="w-24 h-16 object-cover rounded-lg border" />
          <span className="text-label-sm text-light-on-surface-variant">Preview (resized & EXIF-stripped on upload)</span>
        </div>
      )}

      {error && (
        <p role="alert" className="text-label-sm text-status-full">
          {error}
        </p>
      )}

      {photos.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {photos.map((url) => (
            <div key={url} className="border border-light-outline-variant/60 rounded-lg p-2 flex flex-col gap-2">
              <img src={url} alt={captions[url] ?? lane.name} className="w-full h-28 object-cover rounded-md" />
              <div className="flex items-center justify-between gap-2">
                <span className="text-label-sm text-light-on-surface-variant truncate">
                  {captions[url] ?? '—'}
                </span>
                <button
                  type="button"
                  onClick={() => deleteAdminLanePhoto(lane.id, url)}
                  className="min-h-[44px] px-2.5 inline-flex items-center gap-1 text-label-sm text-status-full hover:underline shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t('photos.remove')}</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
