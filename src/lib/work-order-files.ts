import { apiRequest } from '@/lib/api-client';

export const FILE_CATEGORIES = [
  'Photo',
  'Diagnostic',
  'Invoice / Receipt',
  'Procedure',
  'Estimate',
  'Other',
] as const;

export type FileCategory = (typeof FILE_CATEGORIES)[number];

export interface WorkOrderAttachment {
  name: string;
  url: string;
  mimeType?: string;
  size?: number;
  category?: FileCategory | string;
  note?: string;
  uploadedAt?: string;
}

export interface MediaLibraryItem {
  id: string;
  url: string;
  filename: string;
  contentType: string;
  size: number;
  createdAt: string;
}

export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024; // 25 MB (matches R2 backend)

export const SUPPORTED_ATTACHMENT_EXTENSIONS = new Set([
  // Images
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'heic', 'heif', 'bmp', 'svg',
  // Documents & Spreadsheets
  'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'rtf', 'odt', 'ods',
  // Text & Data / Diagnostic logs
  'txt', 'csv', 'json', 'md', 'xml', 'log',
  // Archives
  'zip',
  // Video & Audio
  'mp4', 'mov', 'webm', 'mp3', 'm4a', 'wav',
]);

export const ATTACHMENT_ACCEPT_ATTR = Array.from(SUPPORTED_ATTACHMENT_EXTENSIONS)
  .map((ext) => `.${ext}`)
  .join(',');

export type FileKind =
  | 'image'
  | 'pdf'
  | 'text'
  | 'spreadsheet'
  | 'document'
  | 'video'
  | 'audio'
  | 'archive'
  | 'other';

export function getFileExtension(name: string): string {
  const clean = name.split('?')[0].split('#')[0];
  const lastDot = clean.lastIndexOf('.');
  return lastDot > 0 ? clean.slice(lastDot + 1).toLowerCase() : '';
}

export function validateAttachment(file: File): string | null {
  if (file.size === 0) {
    return 'File is empty.';
  }
  const extension = getFileExtension(file.name);
  if (extension && !SUPPORTED_ATTACHMENT_EXTENSIONS.has(extension)) {
    return `Unsupported file type (.${extension}). Supported: images, PDF, Office docs, TXT/CSV/JSON/LOG, ZIP, and video/audio.`;
  }
  if (file.size > MAX_ATTACHMENT_BYTES) {
    return 'Files must be 25 MB or smaller.';
  }
  return null;
}

export function getFileKind(att: { name: string; mimeType?: string }): FileKind {
  const mime = (att.mimeType ?? '').toLowerCase();
  const ext = getFileExtension(att.name);
  if (mime.startsWith('image/') || ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'heic', 'heif', 'bmp', 'svg'].includes(ext)) {
    return 'image';
  }
  if (mime === 'application/pdf' || ext === 'pdf') return 'pdf';
  if (mime.startsWith('video/') || ['mp4', 'mov', 'webm'].includes(ext)) return 'video';
  if (mime.startsWith('audio/') || ['mp3', 'm4a', 'wav'].includes(ext)) return 'audio';
  if (['xls', 'xlsx', 'csv', 'ods'].includes(ext) || mime.includes('spreadsheet')) return 'spreadsheet';
  if (['txt', 'json', 'md', 'xml', 'log'].includes(ext) || mime.startsWith('text/')) return 'text';
  if (['doc', 'docx', 'ppt', 'pptx', 'rtf', 'odt'].includes(ext)) return 'document';
  if (ext === 'zip' || mime.includes('zip')) return 'archive';
  return 'other';
}

export function inferDefaultCategory(file: File): FileCategory {
  const lower = file.name.toLowerCase();
  if (/(xtool|diag|scan|obd|dtc|code|report)/.test(lower)) return 'Diagnostic';
  if (/(invoice|receipt|bill|payment)/.test(lower)) return 'Invoice / Receipt';
  if (/(estimate|quote)/.test(lower)) return 'Estimate';
  if (/(procedure|manual|diagram|torque|wiring|service)/.test(lower)) return 'Procedure';
  if (getFileKind({ name: file.name, mimeType: file.type }) === 'image') return 'Photo';
  return 'Other';
}

export function formatFileSize(bytes?: number): string {
  if (bytes === undefined || bytes === null || !Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function extractMediaIdFromUrl(url: string): string | null {
  const match = url.trim().match(/\/api\/media\/([A-Za-z0-9-]+)(?:[/?#]|$)/);
  return match ? match[1] : null;
}

export function isAccessibleFileUrl(url: string): boolean {
  return url.startsWith('/api/media/') || url.startsWith('https://') || url.startsWith('http://');
}

export function getDownloadUrl(url: string): string {
  if (url.startsWith('/api/media/')) {
    return url.includes('?') ? `${url}&download=1` : `${url}?download=1`;
  }
  return url;
}

export function parseWorkOrderAttachments(raw: string): WorkOrderAttachment[] {
  if (!raw || !raw.trim()) return [];
  const parsed: unknown = JSON.parse(raw);
  if (
    !Array.isArray(parsed) ||
    parsed.some((item) => {
      if (typeof item !== 'object' || item === null) return true;
      const att = item as Partial<WorkOrderAttachment>;
      return typeof att.name !== 'string' || typeof att.url !== 'string';
    })
  ) {
    throw new Error('The saved attachment list is unreadable.');
  }
  return parsed as WorkOrderAttachment[];
}

export function safeParseWorkOrderAttachments(raw: string): WorkOrderAttachment[] | null {
  try {
    return parseWorkOrderAttachments(raw);
  } catch {
    return null;
  }
}

export async function listAllMediaObjects(): Promise<MediaLibraryItem[]> {
  const res = await apiRequest<{ ok: boolean; items?: MediaLibraryItem[] }>('/media', {
    method: 'GET',
  });
  return Array.isArray(res.items) ? res.items : [];
}

export async function uploadWorkOrderFile(
  file: File,
  opts?: { category?: FileCategory; note?: string },
): Promise<WorkOrderAttachment> {
  const body = new FormData();
  body.append('file', file);
  const response = await apiRequest<{
    ok: boolean;
    id?: string;
    url?: string;
    filename?: string;
    contentType?: string;
    size?: number;
    payload?: { url?: string; name?: string; mimetype?: string; size?: number };
  }>('/media', { method: 'POST', body });

  const url = response.url ?? response.payload?.url;
  if (!response.ok || !url) {
    throw new Error('The file upload did not return a saved link.');
  }

  return {
    name: response.filename ?? response.payload?.name ?? file.name,
    url,
    mimeType: response.contentType ?? response.payload?.mimetype ?? (file.type || 'application/octet-stream'),
    size: response.size ?? response.payload?.size ?? file.size,
    category: opts?.category ?? inferDefaultCategory(file),
    note: opts?.note?.trim() || undefined,
    uploadedAt: new Date().toISOString(),
  };
}

export async function renameMediaObject(mediaId: string, filename: string): Promise<void> {
  await apiRequest<{ ok: boolean }>(`/media/${encodeURIComponent(mediaId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ filename }),
  });
}

export async function deleteMediaObject(mediaId: string): Promise<void> {
  await apiRequest<{ ok: boolean }>(`/media/${encodeURIComponent(mediaId)}`, {
    method: 'DELETE',
  });
}
