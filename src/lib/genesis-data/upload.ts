/**
 * Upload one file to Cloudflare R2 via `POST /api/media`.
 */
import { apiRequest, type ClientOptions } from '../api-client';

export interface UploadedFile {
  url: string;
  mediaId: string;
  name: string;
  mimetype: string;
}

export interface UploadFileOptions extends ClientOptions {
  /** Long edge in pixels for a re-encoded photo. Default 2560. */
  maxImageEdge?: number;
}

export const UPLOAD_MAX_BYTES = 25 * 1024 * 1024;

const RESIZE_ABOVE_BYTES = 2 * 1024 * 1024;
const DEFAULT_MAX_IMAGE_EDGE = 2560;
const PHOTO_TYPES = new Set(['image/jpeg', 'image/heic', 'image/heif']);
const UPLOAD_TIMEOUT_MS = 120_000;

async function shrinkImage(file: File, maxEdge: number): Promise<File> {
  if (
    !PHOTO_TYPES.has(file.type) ||
    file.size <= RESIZE_ABOVE_BYTES ||
    typeof createImageBitmap !== 'function' ||
    typeof document === 'undefined'
  ) {
    return file;
  }
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (context == null) {
      bitmap.close();
      return file;
    }
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, 'image/jpeg', 0.85);
    });
    if (blob == null) return file;
    const baseName = file.name.replace(/\.[^.]+$/, '') || 'photo';
    return new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' });
  } catch {
    return file;
  }
}

interface MediaUploadResponse {
  ok?: boolean;
  id?: string;
  url?: string;
  filename?: string;
  contentType?: string;
  size?: number;
  payload?: {
    url?: string;
    mediaId?: string;
    name?: string;
    mimetype?: string;
    size?: number;
  };
}

export async function uploadFile(file: File, options?: UploadFileOptions): Promise<UploadedFile> {
  const toSend = await shrinkImage(file, options?.maxImageEdge ?? DEFAULT_MAX_IMAGE_EDGE);
  if (toSend.size > UPLOAD_MAX_BYTES) {
    throw new Error(`"${file.name}" is larger than 25 MB. Choose a smaller file.`);
  }
  const body = new FormData();
  body.append('file', toSend, toSend.name);

  const data = await apiRequest<MediaUploadResponse>(
    '/media',
    { method: 'POST', body, signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS) },
    options,
  );

  const url = data?.url ?? data?.payload?.url;
  const mediaId = data?.id ?? data?.payload?.mediaId ?? '';
  const name = data?.filename ?? data?.payload?.name ?? toSend.name;
  const mimetype = data?.contentType ?? data?.payload?.mimetype ?? toSend.type;

  if (typeof url !== 'string' || !url) {
    throw new Error('The upload did not return a file URL');
  }

  return { url, mediaId, name, mimetype };
}
