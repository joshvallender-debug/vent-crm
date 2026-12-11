/**
 * Clean same-origin API client for Cloudflare Pages Functions (`/api/*`).
 * Also provides an in-app record-mutation event bus so mounted views stay in sync.
 */

export interface ClientOptions {
  /** Optional base URL prefix (defaults to same-origin relative `/api/*` paths). */
  baseUrl?: string;
}

export interface GatewayResponse<TPayload = undefined> {
  ok: boolean;
  payload?: TPayload;
  error?: string;
}

export interface GatewayInvalidField {
  key: string;
  fieldId: string | null;
  title: string | null;
  expected: string;
  received: string;
}

export class GatewayInvalidFieldsError extends Error {
  readonly invalidFields: GatewayInvalidField[];

  constructor(invalidFields: GatewayInvalidField[]) {
    const names = new Set(invalidFields.map((field) => field.title || field.key));
    super(`Please check: ${[...names].join(', ')}`);
    this.name = 'GatewayInvalidFieldsError';
    this.invalidFields = invalidFields;
  }
}

export function isEmptyString(value: string | null | undefined): boolean {
  return value == null || value.trim().length === 0;
}

// ---------------------------------------------------------------------------
// Pending-request tracking
// ---------------------------------------------------------------------------

let pendingRequestCount = 0;
let idleWaiters: Array<() => void> = [];

export function hasPendingGatewayRequests(): boolean {
  return pendingRequestCount > 0;
}

export function whenGatewayIdle(): Promise<void> {
  if (pendingRequestCount === 0) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    idleWaiters.push(resolve);
  });
}

function trackRequestSettled(): void {
  pendingRequestCount = Math.max(0, pendingRequestCount - 1);
  if (pendingRequestCount === 0 && idleWaiters.length > 0) {
    const waiters = idleWaiters;
    idleWaiters = [];
    for (const resolve of waiters) {
      resolve();
    }
  }
}

// ---------------------------------------------------------------------------
// In-app mutation event bus (replaces dead WebSockets / Taskade polling)
// ---------------------------------------------------------------------------

const recordListeners = new Map<string, Set<() => void>>();

export function subscribeRecordsChanged(
  projectOrTable: string,
  listener: () => void,
): () => void {
  let set = recordListeners.get(projectOrTable);
  if (!set) {
    set = new Set();
    recordListeners.set(projectOrTable, set);
  }
  set.add(listener);
  return () => {
    set?.delete(listener);
    if (set && set.size === 0) {
      recordListeners.delete(projectOrTable);
    }
  };
}

export function emitRecordsChanged(projectOrTable: string): void {
  const set = recordListeners.get(projectOrTable);
  if (!set) return;
  for (const listener of set) {
    try {
      listener();
    } catch {
      // Ignore individual subscriber errors
    }
  }
}

// ---------------------------------------------------------------------------
// Path normalization & HTTP helpers
// ---------------------------------------------------------------------------

function normalizeApiPath(path: string): string {
  // Support legacy `/projects/:projectId/nodes/:id/attributes/note` or `/projects/:projectId/nodes`
  const noteMatch = path.match(/^\/projects\/([^/]+)\/nodes\/([^/?]+)\/attributes\/note$/);
  if (noteMatch) {
    return `/records/${noteMatch[1]}/${noteMatch[2]}`;
  }
  const nodeMatch = path.match(/^\/projects\/([^/]+)\/nodes\/([^/?]+)/);
  if (nodeMatch) {
    return `/records/${nodeMatch[1]}/${nodeMatch[2]}`;
  }
  const listMatch = path.match(/^\/projects\/([^/]+)\/nodes(?:\?.*)?$/);
  if (listMatch) {
    return `/records/${listMatch[1]}`;
  }
  if (path.startsWith('/api/')) {
    return path.slice(4);
  }
  return path.startsWith('/') ? path : `/${path}`;
}

function buildUrl(path: string, options?: ClientOptions): string {
  const baseUrl = (options?.baseUrl ?? '').replace(/\/+$/, '');
  const normalized = normalizeApiPath(path);
  return `${baseUrl}/api${normalized}`;
}

function readErrorMessage(responseText: string, status: number): string {
  if (!responseText) return `API request failed: ${status}`;
  try {
    const parsed = JSON.parse(responseText) as { error?: string; message?: string };
    if (typeof parsed.error === 'string' && parsed.error.trim()) return parsed.error;
    if (typeof parsed.message === 'string' && parsed.message.trim()) return parsed.message;
  } catch {
    // Plain text fallback
  }
  return `API request failed: ${status} ${responseText.slice(0, 200)}`;
}

export async function apiRequest<T = unknown>(
  path: string,
  init: RequestInit = {},
  options?: ClientOptions,
): Promise<T> {
  const url = buildUrl(path, options);
  const headers = new Headers(init.headers);
  const isFormData = typeof FormData !== 'undefined' && init.body instanceof FormData;
  if (!isFormData && init.body != null && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  pendingRequestCount += 1;
  try {
    const response = await fetch(url, {
      ...init,
      headers,
      credentials: 'same-origin',
    });

    const responseText = await response.text().catch(() => '');
    if (!response.ok) {
      throw new Error(readErrorMessage(responseText, response.status));
    }

    if (!responseText.trim()) {
      return undefined as T;
    }

    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('text/html') || responseText.trimStart().startsWith('<!DOCTYPE html')) {
      throw new Error('Session expired — please refresh the page to sign in again.');
    }
    if (contentType.includes('application/json')) {
      return JSON.parse(responseText) as T;
    }
    try {
      return JSON.parse(responseText) as T;
    } catch {
      return responseText as T;
    }
  } finally {
    trackRequestSettled();
  }
}

export type ConditionalGetResult<T> =
  | { changed: false; etag: string | null }
  | { changed: true; etag: string | null; body: T };

export async function apiGetIfChanged<T = unknown>(
  path: string,
  etag: string | null,
  options?: ClientOptions,
): Promise<ConditionalGetResult<T>> {
  const url = buildUrl(path, options);
  const headers = new Headers();
  if (etag) {
    headers.set('If-None-Match', etag);
  }

  pendingRequestCount += 1;
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers,
      credentials: 'same-origin',
      cache: 'no-cache',
    });

    const nextEtag = response.headers.get('ETag') ?? etag;
    if (response.status === 304) {
      return { changed: false, etag: nextEtag };
    }

    const responseText = await response.text().catch(() => '');
    if (!response.ok) {
      throw new Error(readErrorMessage(responseText, response.status));
    }

    const body = responseText.trim() ? (JSON.parse(responseText) as T) : (undefined as T);
    return { changed: true, etag: nextEtag, body };
  } finally {
    trackRequestSettled();
  }
}

/**
 * Compatibility alias routing `/media` → `POST /api/media` and `/attributes/note`
 * writes → `PATCH /api/records/work_orders/:id`.
 */
export const gatewayRequest = apiRequest;
export const gatewayGetIfChanged = apiGetIfChanged;
