import type { Context } from 'hono';
import {
  getSelectOptionLabel,
  getTableByName,
  getTableByProjectId,
  resolveFieldMapping,
  resolveSelectOptionId,
  TABLE_BY_NAME,
  type FieldMapping,
  type TableName,
  type TableSchema,
} from '../../shared/schema';
import { buildTunnelHeaders, type AppBindings, type Env } from './env';

export interface SerializedRecord {
  id: string;
  parentId: null;
  title: string;
  content: string;
  fieldValues: Record<string, string>;
  fields: Record<string, string>;
  selectLabels: Record<string, string>;
  note?: string;
  createdAt?: string;
  updatedAt?: string;
}

type DbRow = Record<string, unknown>;

export function resolveTableSchema(projectOrTable: string): TableSchema | undefined {
  const byId = getTableByProjectId(projectOrTable);
  if (byId) return byId;
  if (projectOrTable in TABLE_BY_NAME) {
    return getTableByName(projectOrTable as TableName);
  }
  return undefined;
}

function serializeDbValue(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}

export function rowToSerializedRecord(schema: TableSchema, row: DbRow): SerializedRecord {
  const id = String(row.id ?? '');
  const title = typeof row.title === 'string' ? row.title : '';
  const createdAt = typeof row.created_at === 'string' ? row.created_at : undefined;
  const updatedAt = typeof row.updated_at === 'string' ? row.updated_at : undefined;
  const note = typeof row.note === 'string' ? row.note : undefined;

  const fieldValues: Record<string, string> = {
    '/text': title,
  };
  const fields: Record<string, string> = {};
  const selectLabels: Record<string, string> = {};

  for (const field of schema.fields) {
    const raw = row[field.column];
    const strVal = serializeDbValue(raw);
    if (strVal === null) continue;

    fieldValues[field.taskadePath] = strVal;
    if (field.displayName) {
      fieldValues[field.displayName] = strVal;
    }
    fields[field.taskadeKey] = strVal;

    if (field.type === 'select') {
      const label = getSelectOptionLabel(field, strVal);
      if (label) {
        selectLabels[field.taskadePath] = label;
        selectLabels[field.displayName] = label;
      }
    }
  }

  const record: SerializedRecord = {
    id,
    parentId: null,
    title,
    content: title,
    fieldValues,
    fields,
    selectLabels,
    createdAt,
    updatedAt,
  };

  if (note !== undefined) {
    record.note = note;
  }

  return record;
}

function normalizeJsonInput(raw: unknown, fallback: string): string {
  if (raw === null || raw === undefined || raw === '') {
    return fallback;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return fallback;
    try {
      const parsed: unknown = JSON.parse(trimmed);
      return JSON.stringify(parsed);
    } catch {
      throw new Error('Invalid JSON payload for structured column');
    }
  }
  return JSON.stringify(raw);
}

function normalizeFieldWriteValue(field: FieldMapping, raw: unknown): string | number | null {
  if (raw === null || raw === undefined) {
    if (field.type === 'json') return field.jsonDefault ?? '[]';
    return null;
  }

  switch (field.type) {
    case 'json':
      return normalizeJsonInput(raw, field.jsonDefault ?? '[]');
    case 'select': {
      const str = String(raw).trim();
      if (!str) return null;
      return resolveSelectOptionId(field, str);
    }
    case 'number': {
      if (raw === '') return null;
      const num = Number(raw);
      if (!Number.isFinite(num)) {
        throw new Error(`Invalid number for ${field.displayName}`);
      }
      return num;
    }
    case 'integer': {
      if (raw === '') return null;
      const num = Number(raw);
      if (!Number.isFinite(num)) {
        throw new Error(`Invalid integer for ${field.displayName}`);
      }
      return Math.trunc(num);
    }
    case 'datetime': {
      if (typeof raw === 'string') return raw;
      if (typeof raw === 'object' && raw !== null) {
        const dt = (raw as { dateTime?: { date?: string; time?: string } }).dateTime ?? (raw as { date?: string; time?: string });
        if (typeof dt.date === 'string') {
          if (dt.date.includes('T')) return dt.date;
          return dt.time ? `${dt.date}T${dt.time}` : dt.date;
        }
      }
      return String(raw);
    }
    case 'text':
    default:
      return String(raw);
  }
}

function flattenRequestBody(body: Record<string, unknown>): Record<string, unknown> {
  const flat: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(body)) {
    if (key === 'parentId') continue;
    if ((key === 'fields' || key === 'customFields') && value && typeof value === 'object' && !Array.isArray(value)) {
      for (const [nestedKey, nestedValue] of Object.entries(value as Record<string, unknown>)) {
        flat[nestedKey] = nestedValue;
      }
      continue;
    }
    flat[key] = value;
  }
  return flat;
}

function parseWriteColumns(
  schema: TableSchema,
  body: Record<string, unknown>,
): {
  title?: string;
  columns: Record<string, string | number | null>;
  ignoredKeys: string[];
} {
  const flat = flattenRequestBody(body);
  let title: string | undefined;
  const columns: Record<string, string | number | null> = {};
  const ignoredKeys: string[] = [];

  for (const [key, value] of Object.entries(flat)) {
    const resolved = resolveFieldMapping(schema, key);
    if (resolved === 'title') {
      title = value === null || value === undefined ? '' : String(value);
      continue;
    }
    if (!resolved) {
      ignoredKeys.push(key);
      continue;
    }
    columns[resolved.column] = normalizeFieldWriteValue(resolved, value);
  }

  return { title, columns, ignoredKeys };
}

async function computeTableEtag(rows: DbRow[]): Promise<string> {
  let maxUpdated = '';
  for (const row of rows) {
    const u = typeof row.updated_at === 'string' ? row.updated_at : '';
    if (u > maxUpdated) maxUpdated = u;
  }
  const fingerprint = `${rows.length}:${maxUpdated}:${rows.map((r) => String(r.id)).join(',')}`;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(fingerprint));
  const hex = Array.from(new Uint8Array(digest).slice(0, 8))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `"${hex}"`;
}

function normalizeDatePrefix(value: unknown): string {
  if (typeof value !== 'string') return '';
  const match = value.trim().match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : '';
}

function cleanCustomerForTask(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/\s*\(\s*\(?[\d\s().+-]{7,}\)?\s*\)\s*$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildWorkOrderDisplayTitle(row: DbRow): string {
  const title = typeof row.title === 'string' ? row.title.trim() : '';
  const vehicle = typeof row.vehicle === 'string' ? row.vehicle.trim() : '';
  const customer = cleanCustomerForTask(row.customer);
  const titleLower = title.toLowerCase();
  const parts = [
    customer && !titleLower.includes(customer.toLowerCase()) ? customer : '',
    vehicle && !titleLower.includes(vehicle.toLowerCase()) ? vehicle : '',
    title,
  ].filter(Boolean);
  return parts.join(' · ') || 'Work Order';
}

async function dispatchTargetTaskSync(
  env: Env,
  row: DbRow,
  action: 'upsert' | 'clear',
): Promise<void> {
  const baseUrl = env.N8N_BASE_URL?.trim().replace(/\/+$/, '');
  if (!baseUrl) return;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...buildTunnelHeaders(env),
  };
  if (env.N8N_WEBHOOK_SECRET?.trim()) {
    headers['X-Webhook-Secret'] = env.N8N_WEBHOOK_SECRET.trim();
  }

  try {
    await fetch(`${baseUrl}/webhook/sync-wo-target-task`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        action,
        workOrderId: row.id,
        woTitle: buildWorkOrderDisplayTitle(row),
        title: row.title ?? '',
        customer: row.customer ?? '',
        vehicle: row.vehicle ?? '',
        vin: row.vin ?? '',
        status: row.status ?? '',
        targetDate: action === 'clear' ? '' : normalizeDatePrefix(row.target_date),
        description: row.description ?? '',
      }),
    });
  } catch (err) {
    console.error('[target-task-sync] Failed to notify n8n:', err);
  }
}

async function dispatchCalendarSync(env: Env, row: DbRow): Promise<void> {
  const baseUrl = env.N8N_BASE_URL?.trim().replace(/\/+$/, '');
  if (!baseUrl) return;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...buildTunnelHeaders(env),
  };
  if (env.N8N_WEBHOOK_SECRET?.trim()) {
    headers['X-Webhook-Secret'] = env.N8N_WEBHOOK_SECRET.trim();
  }

  try {
    await fetch(`${baseUrl}/webhook/sync-wo-calendar`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        workOrderId: row.id,
        title: row.title,
        customer: row.customer ?? '',
        vehicle: row.vehicle ?? '',
        vin: row.vin ?? '',
        status: row.status ?? '',
        startDate: row.start_date ?? '',
        dueDate: row.due_date ?? '',
        plannedStartTime: row.planned_start_time ?? '',
        plannedEndTime: row.planned_end_time ?? '',
        description: row.description ?? '',
      }),
    });
  } catch (err) {
    console.error('[calendar-sync] Failed to notify n8n:', err);
  }
}

function scheduleBackground(c: Context<AppBindings>, promise: Promise<unknown>): void {
  try {
    c.executionCtx.waitUntil(promise);
  } catch {
    void promise;
  }
}

export async function listRecordsHandler(c: Context<AppBindings>) {
  const param = c.req.param('projectOrTable') ?? '';
  const schema = resolveTableSchema(param);
  if (!schema) {
    return c.json({ ok: false, error: `Unknown table or project: ${param}` }, 404);
  }

  const result = await c.env.DB.prepare(
    `SELECT * FROM ${schema.table} ORDER BY sort_order ASC, created_at ASC`,
  ).all<DbRow>();
  const rows = result.results ?? [];

  const etag = await computeTableEtag(rows);
  const ifNoneMatch = c.req.header('If-None-Match');
  if (ifNoneMatch && ifNoneMatch === etag) {
    return c.body(null, 304, { ETag: etag, 'Cache-Control': 'no-cache' });
  }

  const records = rows.map((row) => rowToSerializedRecord(schema, row));
  return c.json(
    {
      ok: true,
      table: schema.table,
      projectId: schema.projectId,
      count: records.length,
      records,
      payload: { nodes: records },
    },
    200,
    { ETag: etag, 'Cache-Control': 'no-cache' },
  );
}

export async function getRecordHandler(c: Context<AppBindings>) {
  const param = c.req.param('projectOrTable') ?? '';
  const id = c.req.param('id') ?? '';
  const schema = resolveTableSchema(param);
  if (!schema) {
    return c.json({ ok: false, error: `Unknown table or project: ${param}` }, 404);
  }

  const row = await c.env.DB.prepare(`SELECT * FROM ${schema.table} WHERE id = ?`)
    .bind(id)
    .first<DbRow>();
  if (!row) {
    return c.json({ ok: false, error: 'Record not found' }, 404);
  }

  const record = rowToSerializedRecord(schema, row);
  return c.json({
    ok: true,
    record,
    payload: { node: record },
  });
}

export async function createRecordHandler(c: Context<AppBindings>) {
  const param = c.req.param('projectOrTable') ?? '';
  const schema = resolveTableSchema(param);
  if (!schema) {
    return c.json({ ok: false, error: `Unknown table or project: ${param}` }, 404);
  }

  let body: Record<string, unknown>;
  try {
    body = (await c.req.json()) as Record<string, unknown>;
  } catch {
    return c.json({ ok: false, error: 'Invalid JSON request body' }, 400);
  }

  let parsed: ReturnType<typeof parseWriteColumns>;
  try {
    parsed = parseWriteColumns(schema, body);
  } catch (err) {
    return c.json(
      { ok: false, error: err instanceof Error ? err.message : 'Invalid field value' },
      400,
    );
  }

  const id = crypto.randomUUID();
  const nowIso = new Date().toISOString();

  // Derive fallback title from part_name on parts table or customer if title omitted
  const derivedTitle =
    parsed.title ??
    (typeof parsed.columns.part_name === 'string' && parsed.columns.part_name.trim()
      ? parsed.columns.part_name
      : '');

  const nextSortRow = await c.env.DB.prepare(
    `SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_sort FROM ${schema.table}`,
  ).first<{ next_sort: number }>();
  const sortOrder = nextSortRow?.next_sort ?? 0;

  // Ensure JSON columns receive defaults on insert if not provided
  for (const field of schema.fields) {
    if (field.type === 'json' && !(field.column in parsed.columns)) {
      parsed.columns[field.column] = field.jsonDefault ?? '[]';
    }
  }

  const colNames = ['id', 'title', ...Object.keys(parsed.columns), 'completed', 'sort_order', 'created_at', 'updated_at'];
  const colValues: unknown[] = [id, derivedTitle, ...Object.values(parsed.columns), 0, sortOrder, nowIso, nowIso];
  const placeholders = colNames.map(() => '?').join(', ');

  await c.env.DB.prepare(
    `INSERT INTO ${schema.table} (${colNames.join(', ')}) VALUES (${placeholders})`,
  )
    .bind(...colValues)
    .run();

  const createdRow = await c.env.DB.prepare(`SELECT * FROM ${schema.table} WHERE id = ?`)
    .bind(id)
    .first<DbRow>();

  if (!createdRow) {
    return c.json({ ok: false, error: 'Failed to read created record' }, 500);
  }

  if (schema.table === 'work_orders') {
    if (typeof createdRow.start_date === 'string' && createdRow.start_date.trim().length > 0) {
      scheduleBackground(c, dispatchCalendarSync(c.env, createdRow));
    }
    const syncSource = (c.req.header('X-Sync-Source') ?? '').trim().toLowerCase();
    if (syncSource !== 'google-tasks' && normalizeDatePrefix(createdRow.target_date).length > 0) {
      scheduleBackground(c, dispatchTargetTaskSync(c.env, createdRow, 'upsert'));
    }
  }

  const record = rowToSerializedRecord(schema, createdRow);
  return c.json(
    {
      ok: true,
      id,
      record,
      ignoredKeys: parsed.ignoredKeys,
      payload: {
        node: record,
        ignoredKeys: parsed.ignoredKeys,
      },
    },
    201,
  );
}

export async function updateRecordHandler(c: Context<AppBindings>) {
  const param = c.req.param('projectOrTable') ?? '';
  const id = c.req.param('id') ?? '';
  const schema = resolveTableSchema(param);
  if (!schema) {
    return c.json({ ok: false, error: `Unknown table or project: ${param}` }, 404);
  }

  const existingRow = await c.env.DB.prepare(`SELECT * FROM ${schema.table} WHERE id = ?`)
    .bind(id)
    .first<DbRow>();
  if (!existingRow) {
    return c.json({ ok: false, error: 'Record not found' }, 404);
  }

  let body: Record<string, unknown>;
  try {
    body = (await c.req.json()) as Record<string, unknown>;
  } catch {
    return c.json({ ok: false, error: 'Invalid JSON request body' }, 400);
  }

  let parsed: ReturnType<typeof parseWriteColumns>;
  try {
    parsed = parseWriteColumns(schema, body);
  } catch (err) {
    return c.json(
      { ok: false, error: err instanceof Error ? err.message : 'Invalid field value' },
      400,
    );
  }

  const assignments: string[] = [];
  const bindValues: unknown[] = [];

  if (parsed.title !== undefined) {
    assignments.push('title = ?');
    bindValues.push(parsed.title);
  }

  for (const [col, val] of Object.entries(parsed.columns)) {
    assignments.push(`${col} = ?`);
    bindValues.push(val);
  }

  const nowIso = new Date().toISOString();
  assignments.push('updated_at = ?');
  bindValues.push(nowIso);
  bindValues.push(id);

  await c.env.DB.prepare(
    `UPDATE ${schema.table} SET ${assignments.join(', ')} WHERE id = ?`,
  )
    .bind(...bindValues)
    .run();

  const updatedRow = await c.env.DB.prepare(`SELECT * FROM ${schema.table} WHERE id = ?`)
    .bind(id)
    .first<DbRow>();

  if (!updatedRow) {
    return c.json({ ok: false, error: 'Failed to read updated record' }, 500);
  }

  // Calendar & Google Tasks Target Date Sync Hooks
  if (schema.table === 'work_orders') {
    const prevStart = typeof existingRow.start_date === 'string' ? existingRow.start_date.trim() : '';
    const nextStart = typeof updatedRow.start_date === 'string' ? updatedRow.start_date.trim() : '';
    if (nextStart.length > 0 && nextStart !== prevStart) {
      scheduleBackground(c, dispatchCalendarSync(c.env, updatedRow));
    }

    const syncSource = (c.req.header('X-Sync-Source') ?? '').trim().toLowerCase();
    if (syncSource !== 'google-tasks') {
      const prevTarget = normalizeDatePrefix(existingRow.target_date);
      const nextTarget = normalizeDatePrefix(updatedRow.target_date);
      const prevTitle = buildWorkOrderDisplayTitle(existingRow);
      const nextTitle = buildWorkOrderDisplayTitle(updatedRow);
      const prevStatus = typeof existingRow.status === 'string' ? existingRow.status.trim() : '';
      const nextStatus = typeof updatedRow.status === 'string' ? updatedRow.status.trim() : '';

      if (nextTarget.length > 0 && (nextTarget !== prevTarget || nextTitle !== prevTitle || nextStatus !== prevStatus)) {
        scheduleBackground(c, dispatchTargetTaskSync(c.env, updatedRow, 'upsert'));
      } else if (prevTarget.length > 0 && nextTarget.length === 0) {
        scheduleBackground(c, dispatchTargetTaskSync(c.env, updatedRow, 'clear'));
      }
    }
  }

  const record = rowToSerializedRecord(schema, updatedRow);
  return c.json({
    ok: true,
    id,
    record,
    ignoredKeys: parsed.ignoredKeys,
    payload: {
      node: record,
      ignoredKeys: parsed.ignoredKeys,
    },
  });
}

export async function deleteRecordHandler(c: Context<AppBindings>) {
  const param = c.req.param('projectOrTable') ?? '';
  const id = c.req.param('id') ?? '';
  const schema = resolveTableSchema(param);
  if (!schema) {
    return c.json({ ok: false, error: `Unknown table or project: ${param}` }, 404);
  }

  const existing = await c.env.DB.prepare(`SELECT * FROM ${schema.table} WHERE id = ?`)
    .bind(id)
    .first<DbRow>();
  if (!existing) {
    return c.json({ ok: false, error: 'Record not found' }, 404);
  }

  await c.env.DB.prepare(`DELETE FROM ${schema.table} WHERE id = ?`).bind(id).run();

  if (
    schema.table === 'work_orders' &&
    normalizeDatePrefix(existing.target_date).length > 0
  ) {
    scheduleBackground(c, dispatchTargetTaskSync(c.env, existing, 'clear'));
  }

  return c.json({ ok: true, deleted: true, id });
}
