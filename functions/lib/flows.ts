import type { Context } from 'hono';
import { buildTunnelHeaders, type AppBindings, type Env } from './env';
import { storeMediaObject, type MediaObjectRow } from './media';

const LEGACY_FLOW_ID_TO_SLUG: Record<string, string> = {
  '01KY07QN2YFK2BV4C10BT4V253': 'sync-customer-google',
  '01KY07SHR16PKKYMEZ9NC8PX8F': 'sync-vendor-google',
  '01KXZTM9VM0VHYZS0DJD0AQRVW': 'delete-customer-google',
  '01KXZTM9BZSMMME78MJFFBTJM0': 'delete-vendor-google',
  '01KYJRJXGD5201AD567YRA934J': 'create-wo-google-task',
  '01KZ73BFXQE6A5KGEH8FTSWR6E': 'process-service-procedure',
  '01M6YV44YWGCZ42P8BGTC611Q4': 'email-wo-analysis',
  '01M6MFNETPY65K935BAG2NRBTK': 'read-client-message',
};

const KNOWN_SLUGS = new Set([
  ...Object.values(LEGACY_FLOW_ID_TO_SLUG),
  'sync-wo-calendar',
  'sync-wo-target-task',
]);

const CLIENT_MESSAGE_KEYS = [
  'customer_name',
  'customer_phone',
  'customer_email',
  'vehicle_year',
  'vehicle_make',
  'vehicle_model',
  'vehicle_trim',
  'vehicle_vin',
  'vehicle_license_plate',
  'vehicle_color',
  'job_title',
  'job_description',
  'preferred_date',
] as const;

const CLIENT_MESSAGE_EXTRACTION_PROMPT =
  "Extract facts from this screenshot of a customer message for an auto repair shop. Return ONLY a JSON object with these exact 13 string keys: customer_name, customer_phone, customer_email, vehicle_year, vehicle_make, vehicle_model, vehicle_trim, vehicle_vin, vehicle_license_plate, vehicle_color, job_title, job_description, preferred_date. Return only details explicitly stated or clearly supported by the message. Do not infer a vehicle year, make, model, VIN, license plate, contact detail, or appointment date. Use an empty string for missing details. Keep job_title short. Preserve the customer's requested work in job_description, including symptoms and timing. The operator will review and correct every value before saving.";

export function resolveFlowSlug(idOrSlug: string): string | null {
  if (idOrSlug in LEGACY_FLOW_ID_TO_SLUG) {
    return LEGACY_FLOW_ID_TO_SLUG[idOrSlug];
  }
  if (KNOWN_SLUGS.has(idOrSlug)) {
    return idOrSlug;
  }
  return null;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function extractMediaIdFromUrl(url: string): string | null {
  const match = url.trim().match(/\/api\/media\/([A-Za-z0-9-]+)(?:[/?#]|$)/);
  return match ? match[1] : null;
}

function parseJsonObjectFromModelText(rawText: string): Record<string, unknown> {
  const trimmed = rawText.trim();
  try {
    const direct = JSON.parse(trimmed) as unknown;
    if (direct && typeof direct === 'object' && !Array.isArray(direct)) {
      return direct as Record<string, unknown>;
    }
  } catch {
    // Fallback to fenced or brace extraction
  }

  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) {
    try {
      const parsed = JSON.parse(fenced[1].trim()) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // Continue to outermost braces
    }
  }

  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    try {
      const parsed = JSON.parse(trimmed.slice(firstBrace, lastBrace + 1)) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // Fall through
    }
  }

  throw new Error('Vision model response did not contain a valid JSON object');
}

function isUploadedFile(value: unknown): value is File {
  return (
    typeof value === 'object' &&
    value !== null &&
    'arrayBuffer' in value &&
    typeof (value as File).arrayBuffer === 'function'
  );
}

async function resolveImageForVision(
  c: Context<AppBindings>,
): Promise<{ dataUrl: string; screenshotUrl: string }> {
  const reqContentType = (c.req.header('Content-Type') || '').toLowerCase();

  if (reqContentType.includes('multipart/form-data')) {
    const formData = await c.req.formData();
    const screenshotEntry: unknown = formData.get('screenshot') ?? formData.get('file');

    if (isUploadedFile(screenshotEntry)) {
      const bytes = await screenshotEntry.arrayBuffer();
      const mime = screenshotEntry.type || 'image/png';
      const stored = await storeMediaObject(
        c.env,
        bytes,
        screenshotEntry.name || 'screenshot.png',
        mime,
      );
      const dataUrl = `data:${mime};base64,${arrayBufferToBase64(bytes)}`;
      return { dataUrl, screenshotUrl: stored.url };
    }

    if (typeof screenshotEntry === 'string' && screenshotEntry.trim()) {
      return loadMediaFromR2AsDataUrl(c.env, screenshotEntry.trim());
    }

    throw new Error('Missing screenshot file or URL in multipart payload');
  }

  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const candidate =
    (typeof body.screenshot === 'string' && body.screenshot) ||
    (typeof body.screenshot_url === 'string' && body.screenshot_url) ||
    (typeof body.url === 'string' && body.url) ||
    '';

  if (!candidate.trim()) {
    throw new Error('Missing screenshot URL or file');
  }

  return loadMediaFromR2AsDataUrl(c.env, candidate.trim());
}

async function loadMediaFromR2AsDataUrl(
  env: Env,
  mediaUrl: string,
): Promise<{ dataUrl: string; screenshotUrl: string }> {
  const mediaId = extractMediaIdFromUrl(mediaUrl);
  if (!mediaId) {
    throw new Error('Screenshot URL must reference /api/media/<id>');
  }

  const meta = await env.DB.prepare(
    'SELECT id, r2_key, filename, content_type, size_bytes, legacy_s3_key, created_at FROM media_objects WHERE id = ?',
  )
    .bind(mediaId)
    .first<MediaObjectRow>();

  if (!meta) {
    throw new Error(`Media object not found: ${mediaId}`);
  }

  const obj = await env.MEDIA_BUCKET.get(meta.r2_key);
  if (!obj) {
    throw new Error(`Media payload missing in R2 for ${mediaId}`);
  }

  const bytes = await obj.arrayBuffer();
  const mime = meta.content_type || obj.httpMetadata?.contentType || 'image/png';
  const dataUrl = `data:${mime};base64,${arrayBufferToBase64(bytes)}`;
  return { dataUrl, screenshotUrl: `/api/media/${mediaId}` };
}

async function handleReadClientMessage(c: Context<AppBindings>) {
  const baseUrl = c.env.OPENWEBUI_BASE_URL?.trim().replace(/\/+$/, '');
  const apiKey = c.env.OPENWEBUI_API_KEY?.trim();
  const model = (c.env.OPENWEBUI_VISION_MODEL || c.env.OPENWEBUI_MODEL || '').trim();

  if (!baseUrl || !apiKey || !model) {
    return c.json(
      {
        ok: false,
        configured: false,
        error:
          'Open WebUI vision extraction is not configured (OPENWEBUI_BASE_URL, OPENWEBUI_API_KEY, and OPENWEBUI_VISION_MODEL or OPENWEBUI_MODEL are required).',
      },
      503,
    );
  }

  let dataUrl: string;
  let screenshotUrl: string;
  try {
    const resolved = await resolveImageForVision(c);
    dataUrl = resolved.dataUrl;
    screenshotUrl = resolved.screenshotUrl;
  } catch (err) {
    return c.json(
      { ok: false, error: err instanceof Error ? err.message : 'Unable to read screenshot' },
      400,
    );
  }

  const upstreamRes = await fetch(`${baseUrl}/api/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
      ...buildTunnelHeaders(c.env),
    },
    body: JSON.stringify({
      model,
      temperature: 0,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content: CLIENT_MESSAGE_EXTRACTION_PROMPT,
        },
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: 'Extract the customer, vehicle, and job details from this client message screenshot.',
            },
            {
              type: 'image_url',
              image_url: { url: dataUrl },
            },
          ],
        },
      ],
    }),
  });

  if (!upstreamRes.ok) {
    const errText = await upstreamRes.text().catch(() => '');
    return c.json(
      {
        ok: false,
        error: `Open WebUI vision request failed (${upstreamRes.status}): ${errText.slice(0, 300)}`,
      },
      502,
    );
  }

  const completion = (await upstreamRes.json()) as {
    choices?: Array<{ message?: { content?: string | Array<{ type?: string; text?: string }> } }>;
  };
  const rawContent = completion.choices?.[0]?.message?.content;
  const contentText =
    typeof rawContent === 'string'
      ? rawContent
      : Array.isArray(rawContent)
        ? rawContent.map((part) => part.text ?? '').join('')
        : '';

  if (!contentText.trim()) {
    return c.json({ ok: false, error: 'Vision model returned an empty response' }, 502);
  }

  let extracted: Record<string, unknown>;
  try {
    extracted = parseJsonObjectFromModelText(contentText);
  } catch (err) {
    return c.json(
      { ok: false, error: err instanceof Error ? err.message : 'Invalid vision JSON output' },
      502,
    );
  }

  const output: Record<string, string> = {};
  for (const key of CLIENT_MESSAGE_KEYS) {
    const val = extracted[key];
    output[key] = val === null || val === undefined ? '' : String(val);
  }
  output.screenshot_url = screenshotUrl;

  const flowRunId = crypto.randomUUID();
  return c.json({
    ok: true,
    flowRunId,
    output,
    payload: {
      flowRunId,
      output,
    },
  });
}

export async function runFlowHandler(c: Context<AppBindings>) {
  const idOrSlug = c.req.param('idOrSlug') ?? '';
  const slug = resolveFlowSlug(idOrSlug);
  if (!slug) {
    return c.json({ ok: false, error: `Unknown flow: ${idOrSlug}` }, 404);
  }

  if (slug === 'read-client-message') {
    return handleReadClientMessage(c);
  }

  const n8nBaseUrl = c.env.N8N_BASE_URL?.trim().replace(/\/+$/, '');
  if (!n8nBaseUrl) {
    return c.json(
      {
        ok: false,
        configured: false,
        slug,
        error: 'n8n webhook base URL (N8N_BASE_URL) is not configured.',
      },
      503,
    );
  }

  const forwardHeaders = new Headers();
  const tunnelHeaders = buildTunnelHeaders(c.env);
  for (const [k, v] of Object.entries(tunnelHeaders)) {
    forwardHeaders.set(k, v);
  }
  if (c.env.N8N_WEBHOOK_SECRET?.trim()) {
    forwardHeaders.set('X-Webhook-Secret', c.env.N8N_WEBHOOK_SECRET.trim());
  }
  const idempotencyKey = c.req.header('Idempotency-Key');
  if (idempotencyKey) {
    forwardHeaders.set('Idempotency-Key', idempotencyKey);
  }

  const reqContentType = c.req.header('Content-Type') || '';
  let body: BodyInit | undefined;
  if (reqContentType.toLowerCase().includes('multipart/form-data')) {
    // Reconstruct FormData cleanly so fetch sets an accurate boundary
    const incoming = await c.req.formData();
    const outgoing = new FormData();
    for (const [k, v] of incoming.entries()) {
      const val: unknown = v;
      if (isUploadedFile(val)) {
        outgoing.append(k, val, val.name);
      } else {
        outgoing.append(k, String(val));
      }
    }
    body = outgoing;
  } else {
    const rawText = await c.req.text();
    forwardHeaders.set('Content-Type', 'application/json');
    body = rawText || '{}';
  }

  const targetUrl = `${n8nBaseUrl}/webhook/${encodeURIComponent(slug)}`;
  let upstreamRes: Response;
  try {
    upstreamRes = await fetch(targetUrl, {
      method: 'POST',
      headers: forwardHeaders,
      body,
    });
  } catch (err) {
    return c.json(
      {
        ok: false,
        slug,
        error: `Failed to reach n8n webhook "${slug}": ${err instanceof Error ? err.message : 'Network error'}`,
      },
      502,
    );
  }

  const resContentType = upstreamRes.headers.get('Content-Type') || '';
  const resText = await upstreamRes.text().catch(() => '');

  if (!upstreamRes.ok) {
    return c.json(
      {
        ok: false,
        slug,
        status: upstreamRes.status,
        error: `n8n webhook "${slug}" returned HTTP ${upstreamRes.status}`,
        detail: resText.slice(0, 500),
      },
      502,
    );
  }

  let parsedBody: unknown = null;
  if (resContentType.includes('application/json') && resText.trim()) {
    try {
      parsedBody = JSON.parse(resText);
    } catch {
      parsedBody = { raw: resText };
    }
  } else if (resText.trim()) {
    parsedBody = { raw: resText };
  }

  const flowRunId = crypto.randomUUID();
  const output =
    parsedBody && typeof parsedBody === 'object' && !Array.isArray(parsedBody)
      ? (parsedBody as Record<string, unknown>)
      : undefined;

  return c.json({
    ok: true,
    slug,
    flowRunId,
    output,
    payload: {
      flowRunId,
      output,
      ignoredKeys: [],
    },
  });
}
