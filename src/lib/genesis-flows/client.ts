/**
 * Flow triggers backed by Cloudflare Pages Functions `POST /api/flows/:idOrSlug`.
 */
import { apiRequest, isEmptyString, type ClientOptions } from '../api-client';
import { FlowRequestError, FlowRunFailedError } from './errors';

export interface FlowRunOptions extends ClientOptions {
  idempotencyKey?: string;
}

export type FlowOutput = Record<string, string>;

export type FlowRunStatus = 'completed' | 'failed' | 'running' | 'filtered' | 'waiting';

export interface FlowRunSummary {
  id: string;
  status: FlowRunStatus;
  createdAt: string;
  updatedAt: string;
}

export interface FlowRunsPage {
  runs: FlowRunSummary[];
  nextCursor: string | null;
}

export interface FlowApproval {
  flowRunId: string;
  title: string;
  details: string;
  expiresAt: string;
}

const IDEMPOTENCY_KEY_MAX_LENGTH = 128;
const FLOW_TIMEOUT_MS = 120_000;

function idempotencyHeaders(options: FlowRunOptions | undefined): Record<string, string> {
  const key = options?.idempotencyKey;
  if (key == null) return {};
  const trimmed = key.trim();
  if (trimmed.length === 0 || trimmed.length > IDEMPOTENCY_KEY_MAX_LENGTH) {
    throw new Error(`idempotencyKey must hold 1 to ${IDEMPOTENCY_KEY_MAX_LENGTH} characters`);
  }
  return { 'Idempotency-Key': trimmed };
}

function isFileLike(value: unknown): value is Blob {
  return typeof Blob !== 'undefined' && value instanceof Blob;
}

function buildFlowBody(values: Record<string, unknown>): BodyInit {
  if (!Object.values(values).some(isFileLike)) {
    return JSON.stringify(values);
  }
  const formData = new FormData();
  for (const [key, value] of Object.entries(values)) {
    if (value == null) continue;
    if (isFileLike(value)) {
      const filename = typeof File !== 'undefined' && value instanceof File ? value.name : key;
      formData.append(key, value, filename);
    } else if (typeof value === 'object') {
      formData.append(key, JSON.stringify(value));
    } else {
      formData.append(key, String(value));
    }
  }
  return formData;
}

interface FlowResponseEnvelope {
  ok?: boolean;
  error?: string;
  flowRunId?: string;
  output?: FlowOutput;
  payload?: {
    flowRunId?: string;
    output?: FlowOutput;
    ignoredKeys?: string[];
  };
}

export async function submitForm(
  flowId: string,
  values: Record<string, unknown>,
  options?: FlowRunOptions,
): Promise<{ flowRunId?: string; ignoredKeys: string[] }> {
  if (isEmptyString(flowId)) {
    throw new Error('Flow ID cannot be empty');
  }
  const data = await apiRequest<FlowResponseEnvelope>(
    `/flows/${encodeURIComponent(flowId)}`,
    {
      method: 'POST',
      body: buildFlowBody(values),
      headers: idempotencyHeaders(options),
      signal: AbortSignal.timeout(FLOW_TIMEOUT_MS),
    },
    options,
  );
  if (data?.ok === false) {
    throw new FlowRunFailedError(data.error || 'Flow execution failed', data.flowRunId);
  }
  return {
    flowRunId: data?.flowRunId ?? data?.payload?.flowRunId,
    ignoredKeys: data?.payload?.ignoredKeys ?? [],
  };
}

export async function runFlow(
  flowId: string,
  input?: Record<string, unknown>,
  options?: FlowRunOptions,
): Promise<{ flowRunId?: string; output?: FlowOutput }> {
  if (isEmptyString(flowId)) {
    throw new Error('Flow ID cannot be empty');
  }
  const data = await apiRequest<FlowResponseEnvelope>(
    `/flows/${encodeURIComponent(flowId)}`,
    {
      method: 'POST',
      body: buildFlowBody(input ?? {}),
      headers: idempotencyHeaders(options),
      signal: AbortSignal.timeout(FLOW_TIMEOUT_MS),
    },
    options,
  );
  if (data?.ok === false) {
    throw new FlowRunFailedError(data.error || 'Flow execution failed', data.flowRunId);
  }
  return {
    flowRunId: data?.flowRunId ?? data?.payload?.flowRunId,
    output: data?.output ?? data?.payload?.output,
  };
}

export async function getFlowRuns(
  flowId: string,
  _page?: { limit?: number; cursor?: string },
  _options?: ClientOptions,
): Promise<FlowRunsPage> {
  if (isEmptyString(flowId)) {
    throw new Error('Flow ID cannot be empty');
  }
  return { runs: [], nextCursor: null };
}

export async function getFlowApprovals(
  flowId: string,
  _options?: ClientOptions,
): Promise<{ approvals: FlowApproval[] }> {
  if (isEmptyString(flowId)) {
    throw new Error('Flow ID cannot be empty');
  }
  void FlowRequestError;
  return { approvals: [] };
}
