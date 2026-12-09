#!/usr/bin/env node
/**
 * Generates an idempotent Cloudflare D1 SQL seed file (`seed.sql`) from the
 * raw Taskade export stored in `_migration_source/`.
 *
 * - Migrates all 7 active CRM tables (`customers`, `vehicles`, `work_orders`,
 *   `quotes`, `parts`, `vendors`, `settings`). Excludes `s6MLBK3sdQcLT4oc.json`.
 * - Seeds all 61 quotes verbatim (no filtering).
 * - Maps Taskade `fileDesc.s3KeyOriginal` and `fileDesc.id` media references to
 *   clean R2 object keys (`<media-uuid>/<sanitized-filename>`) and rewrites any
 *   matching URLs in `@woatt` (and any other fields) to `/api/media/<media-uuid>`.
 * - Strips invisible Unicode BiDi control characters from phone/contact fields
 *   without altering digits or formatting.
 * - Normalizes Taskade DateTime objects and Select objects, and guarantees valid
 *   JSON on all JSON array/object columns.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const SOURCE_DIR = path.join(REPO_ROOT, '_migration_source');
const PROJECTS_DIR = path.join(SOURCE_DIR, 'projects');
const MEDIA_DIR = path.join(SOURCE_DIR, 'media');
const MANIFEST_PATH = path.join(SOURCE_DIR, 'manifest.json');
const OUTPUT_PATH = path.join(REPO_ROOT, 'seed.sql');

const BIDI_REGEX = /[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;

const EXCLUDED_PROJECTS = new Set(['s6MLBK3sdQcLT4oc']);

const TABLE_CONFIGS = [
  {
    projectId: 'AzyqDjwcNMPvW55G',
    table: 'customers',
    fields: [
      { key: '@phone', col: 'phone', type: 'text', stripBidi: true },
      { key: '@email', col: 'email', type: 'text' },
      { key: '@addr', col: 'address', type: 'text' },
      { key: '@status', col: 'status', type: 'select' },
      { key: '@notes', col: 'notes', type: 'text' },
      { key: '@link', col: 'link', type: 'text' },
      { key: '@refrl', col: 'referral', type: 'text' },
      { key: '@labrate', col: 'labor_rate', type: 'number' },
      { key: '@markup', col: 'part_markup', type: 'number' },
    ],
  },
  {
    projectId: 'thhikBpAY17WS3sY',
    table: 'vehicles',
    hasCustomerId: true,
    customerAttr: '@customer',
    fields: [
      { key: '@customer', col: 'customer', type: 'text' },
      { key: '@vin', col: 'vin', type: 'text' },
      { key: '@make', col: 'make', type: 'text' },
      { key: '@model', col: 'model', type: 'text' },
      { key: '@year', col: 'year', type: 'integer' },
      { key: '@plate', col: 'plate', type: 'text' },
      { key: '@color', col: 'color', type: 'text' },
    ],
  },
  {
    projectId: '1ZCUiJzLRkch2TbW',
    table: 'work_orders',
    hasCustomerId: true,
    customerAttr: '@wocust',
    createdFromAttr: '@wocrea',
    fields: [
      { key: '@wocust', col: 'customer', type: 'text', stripBidi: true },
      { key: '@woveh', col: 'vehicle', type: 'text' },
      { key: '@wovin', col: 'vin', type: 'text' },
      { key: '@wostatus', col: 'status', type: 'select' },
      { key: '@wostar', col: 'starred', type: 'select' },
      { key: '@wodesc', col: 'description', type: 'text' },
      { key: '@wocrea', col: 'date_created', type: 'datetime' },
      { key: '@tgtdt', col: 'target_date', type: 'datetime' },
      { key: '@start', col: 'start_date', type: 'datetime' },
      { key: '@due', col: 'due_date', type: 'datetime' },
      { key: '@plstm', col: 'planned_start_time', type: 'text' },
      { key: '@plend', col: 'planned_end_time', type: 'text' },
      { key: '@wolabor', col: 'labor', type: 'json', jsonDefault: '[]' },
      { key: '@woparts', col: 'parts', type: 'json', jsonDefault: '[]' },
      { key: '@woadj', col: 'adjustments', type: 'json', jsonDefault: '[]' },
      { key: '@paymt', col: 'payments', type: 'json', jsonDefault: '[]' },
      { key: '@woatt', col: 'attachments', type: 'json', jsonDefault: '[]' },
      { key: '@wolr', col: 'labor_rate', type: 'number' },
      { key: '@wopm', col: 'part_markup', type: 'number' },
      { key: '@wohours', col: 'labor_hours', type: 'number' },
      { key: '@wototal', col: 'total', type: 'number' },
      { key: '@tech', col: 'technician', type: 'text' },
      { key: '@woproc', col: 'service_procedures', type: 'text' },
      { key: '@woext', col: 'procedure_extract', type: 'text' },
      { key: '@woai', col: 'ai_parts_review', type: 'text' },
      { key: 'note', col: 'note', type: 'text' },
    ],
  },
  {
    projectId: 'J6aTV1piv1mVkRLV',
    table: 'quotes',
    hasCustomerId: true,
    customerAttr: '@cust',
    createdFromAttr: '@qdate',
    fields: [
      { key: '@qstatus', col: 'status', type: 'select' },
      { key: '@cust', col: 'customer', type: 'text', stripBidi: true },
      { key: '@vehicle', col: 'vehicle', type: 'text' },
      { key: '@desc', col: 'description', type: 'text' },
      { key: '@qwo', col: 'work_order_id', type: 'text' },
      { key: '@qdate', col: 'quote_date', type: 'datetime' },
      { key: '@qitems', col: 'line_items', type: 'json', jsonDefault: '{"labor":[],"parts":[]}' },
      { key: '@qlhrs', col: 'labor_hours', type: 'number' },
      { key: '@qlrate', col: 'labor_rate', type: 'number' },
      { key: '@qlabor', col: 'labor_total', type: 'number' },
      { key: '@qparts', col: 'parts_total', type: 'number' },
      { key: '@qpm', col: 'part_markup', type: 'number' },
      { key: '@total', col: 'total', type: 'number' },
      { key: '@qlink', col: 'quote_link', type: 'text' },
    ],
  },
  {
    projectId: 'T5T8sPZJhcbMLWKR',
    table: 'parts',
    fields: [
      { key: '@pname', col: 'part_name', type: 'text' },
      { key: '@pnum', col: 'part_number', type: 'text' },
      { key: '@cat', col: 'category', type: 'select' },
      { key: '@supplier', col: 'supplier', type: 'text' },
      { key: '@cost', col: 'cost', type: 'number' },
      { key: '@retail', col: 'retail_price', type: 'number' },
      { key: '@stock', col: 'stock', type: 'number' },
      { key: '@reorder', col: 'reorder_point', type: 'number' },
    ],
  },
  {
    projectId: '3DGHBcJzG6hNH1pq',
    table: 'vendors',
    fields: [
      { key: '@vtype', col: 'type', type: 'select' },
      { key: '@vphone', col: 'phone', type: 'text', stripBidi: true },
      { key: '@vemail', col: 'email', type: 'text' },
      { key: '@vaddr', col: 'address', type: 'text' },
      { key: '@vnotes', col: 'notes', type: 'text' },
      { key: '@vlink', col: 'link', type: 'text' },
    ],
  },
  {
    projectId: '4Ff2AaroDJrhcffx',
    table: 'settings',
    fields: [
      { key: '@labrt', col: 'default_labor_rate', type: 'number' },
      { key: '@tsktp', col: 'task_types', type: 'text' },
      { key: '@stats', col: 'statuses', type: 'json', jsonDefault: '[]' },
      { key: '@pdurl', col: 'prodemand_url', type: 'text' },
      { key: '@pmtxt', col: 'work_order_prompt', type: 'text' },
      { key: '@svprm', col: 'service_instructions_prompt', type: 'text' },
      { key: '@ptprm', col: 'parts_list_prompt', type: 'text' },
    ],
  },
];

export function sanitizeFilename(filename) {
  const ext = path.extname(filename);
  const base = path.basename(filename, ext);
  const cleanBase = base
    .normalize('NFKD')
    .replace(/[^\w.-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '') || 'file';
  const cleanExt = ext.replace(/[^\w.]+/g, '').toLowerCase();
  return `${cleanBase}${cleanExt}`;
}

function buildMediaLookup() {
  /** @type {Array<{ mediaId: string; r2Key: string; apiUrl: string; s3KeyOriginal: string; fileDescId: string; filename: string }>} */
  const entries = [];
  if (!fs.existsSync(MEDIA_DIR)) {
    return entries;
  }

  for (const mediaId of fs.readdirSync(MEDIA_DIR).sort()) {
    const folderPath = path.join(MEDIA_DIR, mediaId);
    if (!fs.statSync(folderPath).isDirectory()) continue;
    const metaPath = path.join(folderPath, 'metadata.json');
    if (!fs.existsSync(metaPath)) continue;

    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    const filename = meta.name || fs.readdirSync(folderPath).find((f) => f !== 'metadata.json') || 'file';
    const r2Key = `${mediaId}/${sanitizeFilename(filename)}`;
    const apiUrl = `/api/media/${mediaId}`;

    entries.push({
      mediaId,
      r2Key,
      apiUrl,
      s3KeyOriginal: meta.fileDesc?.s3KeyOriginal || '',
      fileDescId: meta.fileDesc?.id || '',
      filename,
    });
  }

  return entries;
}

function buildUrlRewriter(mediaEntries) {
  const exactMap = new Map();
  const prefixPairs = [];

  for (const entry of mediaEntries) {
    if (entry.s3KeyOriginal) {
      const rawKey = entry.s3KeyOriginal.replace(/^\/+/, '');
      const encodedKey = rawKey
        .split('/')
        .map((segment) => encodeURIComponent(segment))
        .join('/');

      for (const candidate of [
        `https://files.taskade.com/${rawKey}`,
        `https://files.taskade.com/${encodedKey}`,
        rawKey,
        encodedKey,
      ]) {
        exactMap.set(candidate, entry.apiUrl);
      }
    }

    if (entry.fileDescId) {
      const normalizedId = entry.fileDescId.replace(/^\/+/, '');
      prefixPairs.push({
        pattern: new RegExp(
          `https?:\\/\\/files\\.taskade\\.com\\/${normalizedId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\/[^\\s"'<>]*)?`,
          'g',
        ),
        replacement: entry.apiUrl,
      });
    }
  }

  let rewriteCount = 0;

  function rewriteString(str) {
    if (typeof str !== 'string' || !str.includes('files.taskade.com')) {
      return str;
    }

    let result = str;
    for (const [from, to] of exactMap.entries()) {
      if (result.includes(from)) {
        result = result.split(from).join(to);
        rewriteCount++;
      }
    }
    for (const { pattern, replacement } of prefixPairs) {
      result = result.replace(pattern, () => {
        rewriteCount++;
        return replacement;
      });
    }
    return result;
  }

  return { rewriteString, getRewriteCount: () => rewriteCount };
}

function extractNodeTitle(node) {
  const ops = node?.text?.ops;
  if (!Array.isArray(ops)) return '';
  return ops
    .map((op) => (typeof op?.insert === 'string' ? op.insert : ''))
    .join('')
    .replace(/\r?\n+$/, '');
}

function normalizeDateTime(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'string') return raw;
  if (typeof raw === 'object') {
    const dt = raw.dateTime ?? raw;
    if (typeof dt?.date === 'string' && dt.date.length > 0) {
      if (dt.date.includes('T')) {
        return dt.date;
      }
      const time = typeof dt.time === 'string' && dt.time.length > 0 ? dt.time : '00:00:00';
      const suffix = dt.timezone === 'Etc/UTC' || dt.timezone === 'UTC' || !dt.timezone ? 'Z' : '';
      return `${dt.date}T${time}${suffix ? '.000Z' : ''}`;
    }
  }
  return String(raw);
}

function normalizeSelect(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'object' && typeof raw.optionId === 'string') {
    return raw.optionId;
  }
  return String(raw);
}

function normalizeNumber(raw, asInteger = false) {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = Number(raw);
  if (!Number.isFinite(num)) return null;
  return asInteger ? Math.trunc(num) : num;
}

function normalizeJson(raw, fallback, rewriteString) {
  if (raw === null || raw === undefined || raw === '') {
    return fallback;
  }
  const str = typeof raw === 'string' ? raw : JSON.stringify(raw);
  const trimmed = str.trim();
  if (!trimmed) return fallback;
  const parsed = JSON.parse(trimmed);
  const rewritten = rewriteDeep(parsed, rewriteString);
  return JSON.stringify(rewritten);
}

function rewriteDeep(value, rewriteString) {
  if (typeof value === 'string') return rewriteString(value);
  if (Array.isArray(value)) return value.map((item) => rewriteDeep(item, rewriteString));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = rewriteDeep(v, rewriteString);
    }
    return out;
  }
  return value;
}

function sqlValue(value) {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return 'NULL';
    return String(value);
  }
  if (typeof value === 'boolean') return value ? '1' : '0';
  return `'${String(value).replace(/'/g, "''")}'`;
}

function normalizePhoneDigits(str) {
  return String(str || '').replace(/\D/g, '');
}

function buildCustomerMatcher(customerRows) {
  const byTitle = new Map();
  for (const row of customerRows) {
    const title = extractNodeTitle(row).trim();
    const phone = String(row.attributes?.['@phone'] || '').replace(BIDI_REGEX, '');
    const list = byTitle.get(title) || [];
    list.push({ id: row.id, title, phoneDigits: normalizePhoneDigits(phone) });
    byTitle.set(title, list);
  }

  return function resolveCustomerId(rawCustomer) {
    if (!rawCustomer || typeof rawCustomer !== 'string') return null;
    const cleaned = rawCustomer.replace(BIDI_REGEX, '').trim();
    if (!cleaned) return null;

    // 1. Direct exact title match (only if unambiguous)
    const direct = byTitle.get(cleaned);
    if (direct && direct.length === 1) return direct[0].id;

    // 2. Pattern: "Name (<phone>)" — disambiguate duplicates by phone digits
    const trailingParen = cleaned.match(/^(.*?)\s*\(([^()]*\d[^()]*)\)\s*$/);
    if (trailingParen) {
      const baseName = trailingParen[1].trim();
      const targetDigits = normalizePhoneDigits(trailingParen[2]);
      const candidates = byTitle.get(baseName);
      if (candidates && candidates.length === 1) return candidates[0].id;
      if (candidates && candidates.length > 1 && targetDigits.length >= 7) {
        const phoneMatch = candidates.find(
          (c) => c.phoneDigits && (c.phoneDigits === targetDigits || c.phoneDigits.endsWith(targetDigits)),
        );
        if (phoneMatch) return phoneMatch.id;
      }
    }

    return null;
  };
}

function main() {
  if (!fs.existsSync(PROJECTS_DIR)) {
    console.error(`ERROR: Missing source directory: ${PROJECTS_DIR}`);
    process.exit(1);
  }

  const manifest = fs.existsSync(MANIFEST_PATH)
    ? JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'))
    : {};
  const defaultTimestamp = manifest.exportedAt || new Date().toISOString();

  const mediaEntries = buildMediaLookup();
  const { rewriteString, getRewriteCount } = buildUrlRewriter(mediaEntries);

  // Load customers first so we can populate nullable customer_id helper column
  const customersJsonPath = path.join(PROJECTS_DIR, 'AzyqDjwcNMPvW55G.json');
  const customersDoc = JSON.parse(fs.readFileSync(customersJsonPath, 'utf8'));
  const customerSourceRows = customersDoc.root?.children?.[0]?.children || [];
  const resolveCustomerId = buildCustomerMatcher(customerSourceRows);

  const lines = [
    '-- Auto-generated by scripts/generate-d1-seed.mjs',
    `-- Source export timestamp: ${defaultTimestamp}`,
    `-- Media lookup entries loaded: ${mediaEntries.length}`,
    '',
  ];

  const counts = {};
  let bidiStrippedCount = 0;

  for (const config of TABLE_CONFIGS) {
    if (EXCLUDED_PROJECTS.has(config.projectId)) continue;
    const projectPath = path.join(PROJECTS_DIR, `${config.projectId}.json`);
    if (!fs.existsSync(projectPath)) {
      throw new Error(`Missing project export file: ${projectPath}`);
    }

    const doc = JSON.parse(fs.readFileSync(projectPath, 'utf8'));
    const rows = doc.root?.children?.[0]?.children || [];
    counts[config.table] = rows.length;

    lines.push(`-- Table: ${config.table} (${rows.length} rows from ${config.projectId}.json)`);

    for (let i = 0; i < rows.length; i++) {
      const node = rows[i];
      const attrs = node.attributes || {};
      const title = rewriteString(extractNodeTitle(node));

      const columns = ['id', 'title'];
      const values = [node.id, title];

      let derivedCreatedAt = null;

      for (const field of config.fields) {
        const raw = attrs[field.key];
        let val = null;

        switch (field.type) {
          case 'text': {
            if (raw !== null && raw !== undefined) {
              let str = String(raw);
              if (field.stripBidi && BIDI_REGEX.test(str)) {
                str = str.replace(BIDI_REGEX, '');
                bidiStrippedCount++;
              }
              val = rewriteString(str);
            }
            break;
          }
          case 'select':
            val = normalizeSelect(raw);
            break;
          case 'datetime':
            val = normalizeDateTime(raw);
            if (config.createdFromAttr === field.key && val) {
              derivedCreatedAt = val;
            }
            break;
          case 'number':
            val = normalizeNumber(raw, false);
            break;
          case 'integer':
            val = normalizeNumber(raw, true);
            break;
          case 'json':
            val = normalizeJson(raw, field.jsonDefault ?? '[]', rewriteString);
            break;
          default:
            val = raw === undefined ? null : String(raw);
        }

        columns.push(field.col);
        values.push(val);
      }

      if (config.hasCustomerId) {
        columns.push('customer_id');
        values.push(resolveCustomerId(attrs[config.customerAttr]));
      }

      const createdAt = node.createdAt || derivedCreatedAt || defaultTimestamp;
      const updatedAt = node.updatedAt || defaultTimestamp;

      columns.push('completed', 'sort_order', 'created_at', 'updated_at');
      values.push(node.completed ? 1 : 0, i, createdAt, updatedAt);

      lines.push(
        `INSERT OR REPLACE INTO ${config.table} (${columns.join(', ')}) VALUES (${values.map(sqlValue).join(', ')});`,
      );
    }

    lines.push('');
  }

  fs.writeFileSync(OUTPUT_PATH, lines.join('\n'), 'utf8');

  console.log(`Generated ${path.relative(REPO_ROOT, OUTPUT_PATH)} successfully.`);
  console.log('\nPer-table row count summary:');
  let totalRows = 0;
  for (const [table, count] of Object.entries(counts)) {
    console.log(`  ${table.padEnd(14)} ${count}`);
    totalRows += count;
  }
  console.log(`  ${'TOTAL'.padEnd(14)} ${totalRows}`);
  console.log(`\nMedia URL rewrites applied: ${getRewriteCount()}`);
  console.log(`BiDi control character cleanups: ${bidiStrippedCount}`);
}

// Run when invoked directly
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
