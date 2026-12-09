import type { Context } from 'hono';
import type { AppBindings, Env } from './env';

export const MAX_MEDIA_BYTES = 25 * 1024 * 1024; // 25 MB

export interface MediaObjectRow {
  id: string;
  r2_key: string;
  filename: string;
  content_type: string;
  size_bytes: number;
  legacy_s3_key: string | null;
  created_at: string;
}

export interface StoredMediaResult {
  id: string;
  r2Key: string;
  url: string;
  filename: string;
  contentType: string;
  size: number;
}

export function sanitizeFilename(filename: string): string {
  const trimmed = filename.trim() || 'file';
  const lastDot = trimmed.lastIndexOf('.');
  const hasExt = lastDot > 0 && lastDot < trimmed.length - 1;
  const base = hasExt ? trimmed.slice(0, lastDot) : trimmed;
  const ext = hasExt ? trimmed.slice(lastDot) : '';

  const cleanBase =
    base
      .normalize('NFKD')
      .replace(/[^\w.-]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '') || 'file';
  const cleanExt = ext.replace(/[^\w.]+/g, '').toLowerCase();
  return `${cleanBase}${cleanExt}`;
}

export async function storeMediaObject(
  env: Env,
  bytes: ArrayBuffer,
  filename: string,
  contentType: string,
): Promise<StoredMediaResult> {
  if (bytes.byteLength === 0) {
    throw new Error('Uploaded file is empty');
  }
  if (bytes.byteLength > MAX_MEDIA_BYTES) {
    throw new Error(`File exceeds maximum allowed size of ${MAX_MEDIA_BYTES / (1024 * 1024)} MB`);
  }

  const id = crypto.randomUUID();
  const safeFilename = filename.trim() || 'upload.bin';
  const r2Key = `${id}/${sanitizeFilename(safeFilename)}`;
  const mime = contentType.trim() || 'application/octet-stream';
  const nowIso = new Date().toISOString();

  await env.MEDIA_BUCKET.put(r2Key, bytes, {
    httpMetadata: { contentType: mime },
  });

  await env.DB.prepare(
    `INSERT INTO media_objects (id, r2_key, filename, content_type, size_bytes, legacy_s3_key, created_at)
     VALUES (?, ?, ?, ?, ?, NULL, ?)`,
  )
    .bind(id, r2Key, safeFilename, mime, bytes.byteLength, nowIso)
    .run();

  return {
    id,
    r2Key,
    url: `/api/media/${id}`,
    filename: safeFilename,
    contentType: mime,
    size: bytes.byteLength,
  };
}

function isUploadedFile(value: unknown): value is File {
  return (
    typeof value === 'object' &&
    value !== null &&
    'arrayBuffer' in value &&
    typeof (value as File).arrayBuffer === 'function'
  );
}

export async function uploadMediaHandler(c: Context<AppBindings>) {
  const reqContentType = c.req.header('Content-Type') || '';
  let bytes: ArrayBuffer;
  let filename: string;
  let contentType: string;

  if (reqContentType.toLowerCase().includes('multipart/form-data')) {
    const formData = await c.req.formData();
    let uploadedFile: File | null = null;

    const primary: unknown = formData.get('file');
    if (isUploadedFile(primary)) {
      uploadedFile = primary;
    } else {
      for (const value of formData.values()) {
        if (isUploadedFile(value)) {
          uploadedFile = value;
          break;
        }
      }
    }

    if (!uploadedFile) {
      return c.json({ ok: false, error: 'Missing file in multipart form data' }, 400);
    }

    if (uploadedFile.size > MAX_MEDIA_BYTES) {
      return c.json({ ok: false, error: 'File exceeds maximum allowed size of 25 MB' }, 413);
    }

    bytes = await uploadedFile.arrayBuffer();
    filename = uploadedFile.name || 'upload.bin';
    contentType = uploadedFile.type || 'application/octet-stream';
  } else {
    const contentLengthHeader = c.req.header('Content-Length');
    if (contentLengthHeader && Number(contentLengthHeader) > MAX_MEDIA_BYTES) {
      return c.json({ ok: false, error: 'File exceeds maximum allowed size of 25 MB' }, 413);
    }
    bytes = await c.req.arrayBuffer();
    filename =
      c.req.header('X-Filename') ||
      c.req.header('X-File-Name') ||
      'upload.bin';
    contentType = reqContentType.split(';')[0]?.trim() || 'application/octet-stream';
  }

  try {
    const stored = await storeMediaObject(c.env, bytes, filename, contentType);
    return c.json(
      {
        ok: true,
        id: stored.id,
        url: stored.url,
        filename: stored.filename,
        contentType: stored.contentType,
        size: stored.size,
        payload: {
          url: stored.url,
          mediaId: stored.id,
          name: stored.filename,
          mimetype: stored.contentType,
          size: stored.size,
        },
      },
      201,
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to store media object';
    const status = message.includes('exceeds maximum') ? 413 : 400;
    return c.json({ ok: false, error: message }, status);
  }
}

export async function listMediaHandler(c: Context<AppBindings>) {
  const result = await c.env.DB.prepare(
    'SELECT id, r2_key, filename, content_type, size_bytes, legacy_s3_key, created_at FROM media_objects ORDER BY created_at DESC',
  ).all<MediaObjectRow>();
  const rows = result.results ?? [];
  const items = rows.map((row) => ({
    id: row.id,
    url: `/api/media/${row.id}`,
    filename: row.filename,
    contentType: row.content_type,
    size: row.size_bytes,
    createdAt: row.created_at,
  }));
  return c.json({ ok: true, count: items.length, items });
}

export async function updateMediaHandler(c: Context<AppBindings>) {
  const id = c.req.param('id') ?? '';
  const meta = await c.env.DB.prepare(
    'SELECT id, r2_key, filename, content_type, size_bytes, legacy_s3_key, created_at FROM media_objects WHERE id = ?',
  )
    .bind(id)
    .first<MediaObjectRow>();

  if (!meta) {
    return c.json({ ok: false, error: 'Media object not found' }, 404);
  }

  let body: { filename?: unknown };
  try {
    body = (await c.req.json()) as { filename?: unknown };
  } catch {
    return c.json({ ok: false, error: 'Invalid JSON request body' }, 400);
  }

  const nextFilename = typeof body.filename === 'string' ? body.filename.trim() : '';
  if (!nextFilename) {
    return c.json({ ok: false, error: 'Filename is required' }, 400);
  }

  await c.env.DB.prepare('UPDATE media_objects SET filename = ? WHERE id = ?')
    .bind(nextFilename, id)
    .run();

  return c.json({
    ok: true,
    id: meta.id,
    url: `/api/media/${meta.id}`,
    filename: nextFilename,
    contentType: meta.content_type,
    size: meta.size_bytes,
    createdAt: meta.created_at,
  });
}

export async function getMediaHandler(c: Context<AppBindings>) {
  const id = c.req.param('id');
  const meta = await c.env.DB.prepare(
    'SELECT id, r2_key, filename, content_type, size_bytes, legacy_s3_key, created_at FROM media_objects WHERE id = ?',
  )
    .bind(id)
    .first<MediaObjectRow>();

  if (!meta) {
    return c.json({ ok: false, error: 'Media object not found' }, 404);
  }

  const r2Object = await c.env.MEDIA_BUCKET.get(meta.r2_key);
  if (!r2Object) {
    return c.json({ ok: false, error: 'Media payload missing from R2 storage' }, 404);
  }

  const safeDispositionName = meta.filename.replace(/["\\\r\n]/g, '_');
  const forceDownload = c.req.query('download') === '1' || c.req.query('download') === 'true';
  const disposition = forceDownload ? 'attachment' : 'inline';
  const headers = new Headers();
  headers.set('Content-Type', meta.content_type || r2Object.httpMetadata?.contentType || 'application/octet-stream');
  headers.set('Content-Length', String(r2Object.size ?? meta.size_bytes));
  headers.set('Content-Disposition', `${disposition}; filename="${safeDispositionName}"`);
  headers.set('Cache-Control', 'private, max-age=3600');
  if (r2Object.httpEtag) {
    headers.set('ETag', r2Object.httpEtag);
  }

  return new Response(r2Object.body, { status: 200, headers });
}

export async function deleteMediaHandler(c: Context<AppBindings>) {
  const id = c.req.param('id');
  const meta = await c.env.DB.prepare('SELECT id, r2_key FROM media_objects WHERE id = ?')
    .bind(id)
    .first<{ id: string; r2_key: string }>();

  if (!meta) {
    return c.json({ ok: false, error: 'Media object not found' }, 404);
  }

  await c.env.MEDIA_BUCKET.delete(meta.r2_key);
  await c.env.DB.prepare('DELETE FROM media_objects WHERE id = ?').bind(id).run();

  return c.json({ ok: true, deleted: true, id });
}
