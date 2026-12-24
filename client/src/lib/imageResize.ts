/**
 * Resizes an image in the browser via Canvas to <= 1280px wide and <= ~250 KB.
 * Drawing to <canvas> also strips all EXIF / GPS metadata.
 */
export async function resizePhotoForUpload(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const maxWidth = 1280;
  const scale = bitmap.width > maxWidth ? maxWidth / bitmap.width : 1;
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    throw new Error('Canvas 2D context unavailable');
  }
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  for (const quality of [0.82, 0.68, 0.54]) {
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', quality)
    );
    if (blob && (blob.size <= 250 * 1024 || quality === 0.54)) {
      return blob;
    }
  }
  throw new Error('Failed to encode resized image');
}
