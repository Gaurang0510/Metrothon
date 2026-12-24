import { useState } from 'react';
import { Camera, ExternalLink } from 'lucide-react';
import type { ComputedLane } from '../../../shared/types';
import { useI18n } from '../i18n';
import { getLaneName } from '../i18n/locations';

function GalleryImage({ src, alt, caption }: { src: string; alt: string; caption?: string }) {
  const [loaded, setLoaded] = useState(false);

  return (
    <figure className="snap-start shrink-0 w-64 sm:w-72 flex flex-col gap-1.5">
      <div className="relative w-full h-40 rounded-2xl overflow-hidden bg-[var(--pe-surface-subtle)] border border-[var(--pe-border)]">
        {!loaded && (
          <div className="absolute inset-0 animate-pulse bg-[var(--pe-surface-muted)]" aria-hidden="true" />
        )}
        <img
          src={src}
          alt={alt}
          loading="lazy"
          onLoad={() => setLoaded(true)}
          className={`w-full h-full object-cover transition-opacity duration-200 ${
            loaded ? 'opacity-100' : 'opacity-0'
          }`}
        />
      </div>
      {caption && (
        <figcaption className="text-[11px] text-[var(--pe-ink-muted)] px-1 truncate">
          {caption}
        </figcaption>
      )}
    </figure>
  );
}

export function LanePhotoGallery({ lane }: { lane: ComputedLane }) {
  const { t, locale } = useI18n();
  const photos = lane.photoUrls ?? [];
  const captions = lane.photoCaptions ?? {};
  const laneName = getLaneName(lane, locale);
  const streetViewHref =
    lane.streetViewUrl ||
    `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lane.center[0]},${lane.center[1]}`;

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-label-md font-semibold text-[var(--pe-ink)]">{t('photos.title')}</h3>
        <a
          href={streetViewHref}
          target="_blank"
          rel="noopener noreferrer"
          className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full glass-pill text-label-sm font-semibold text-[var(--pe-ink)] hover:bg-[var(--pe-surface-subtle)]"
        >
          <ExternalLink className="w-3.5 h-3.5 text-[#10b981]" aria-hidden="true" />
          <span>{t('photos.streetView')}</span>
        </a>
      </div>

      {photos.length === 0 ? (
        <div className="glass-inset rounded-2xl p-5 flex flex-col items-center justify-center gap-1.5 text-center text-[var(--pe-ink-muted)]">
          <Camera className="w-6 h-6 opacity-60" aria-hidden="true" />
          <p className="text-label-sm">{t('photos.empty')}</p>
        </div>
      ) : (
        <div className="flex gap-3 overflow-x-auto snap-x snap-mandatory pb-1">
          {photos.map((url, idx) => {
            const caption = captions[url];
            return (
              <GalleryImage
                key={url}
                src={url}
                alt={caption ? `${laneName}: ${caption}` : `${laneName} photo ${idx + 1}`}
                caption={caption}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
