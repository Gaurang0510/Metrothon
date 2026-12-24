export interface ParsedPhotoUpload {
  caption: string;
  contentType: 'image/jpeg' | 'image/png' | 'image/webp';
  ext: 'jpg' | 'png' | 'webp';
  buffer: Buffer;
}

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

function detectImageType(buf: Buffer): { contentType: 'image/jpeg' | 'image/png' | 'image/webp'; ext: 'jpg' | 'png' | 'webp' } | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { contentType: 'image/jpeg', ext: 'jpg' };
  }
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { contentType: 'image/png', ext: 'png' };
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { contentType: 'image/webp', ext: 'webp' };
  }
  return null;
}

export function parseMultipartPhoto(
  rawBody: Buffer,
  contentTypeHeader: string | undefined
): { ok: true; data: ParsedPhotoUpload } | { ok: false; error: string } {
  if (!contentTypeHeader || !contentTypeHeader.includes('multipart/form-data')) {
    return { ok: false, error: 'Expected multipart/form-data upload.' };
  }
  const boundaryMatch = contentTypeHeader.match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
  const boundary = boundaryMatch?.[1] ?? boundaryMatch?.[2];
  if (!boundary) {
    return { ok: false, error: 'Missing multipart boundary.' };
  }

  const delimiter = Buffer.from(`--${boundary}`);
  const headerSep = Buffer.from('\r\n\r\n');
  let caption = '';
  let fileBuffer: Buffer | null = null;

  let pos = rawBody.indexOf(delimiter);
  while (pos !== -1) {
    const start = pos + delimiter.length;
    if (rawBody.subarray(start, start + 2).toString('ascii') === '--') break;
    const nextBoundary = rawBody.indexOf(delimiter, start);
    if (nextBoundary === -1) break;

    let part = rawBody.subarray(start, nextBoundary);
    if (part.subarray(0, 2).toString('ascii') === '\r\n') part = part.subarray(2);
    if (part.subarray(part.length - 2).toString('ascii') === '\r\n') part = part.subarray(0, part.length - 2);

    const sepIdx = part.indexOf(headerSep);
    if (sepIdx !== -1) {
      const headers = part.subarray(0, sepIdx).toString('utf8');
      const body = part.subarray(sepIdx + 4);
      const nameMatch = headers.match(/name="([^"]+)"/i);
      const fieldName = nameMatch?.[1];
      if (fieldName === 'caption') {
        caption = body.toString('utf8').trim().slice(0, 140);
      } else if (fieldName === 'photo' || fieldName === 'file') {
        fileBuffer = body;
      }
    }
    pos = nextBoundary;
  }

  if (!fileBuffer || fileBuffer.length === 0) {
    return { ok: false, error: 'Photo file is required.' };
  }
  if (fileBuffer.length > MAX_PHOTO_BYTES) {
    return { ok: false, error: 'Photo must be 5 MB or smaller.' };
  }
  const detected = detectImageType(fileBuffer);
  if (!detected) {
    return { ok: false, error: 'Only JPEG, PNG, and WebP images are allowed.' };
  }
  if (!caption) {
    return { ok: false, error: 'A photo caption is required.' };
  }

  return {
    ok: true,
    data: {
      caption,
      contentType: detected.contentType,
      ext: detected.ext,
      buffer: fileBuffer,
    },
  };
}
