/**
 * CRM Data Client — drop-in adapter over Cloudflare D1 `/api/records/:projectId`.
 */
import {
  apiGetIfChanged,
  apiRequest,
  emitRecordsChanged,
  isEmptyString,
  type ClientOptions,
  type GatewayResponse,
} from '../api-client';

export interface GenesisNode {
  id: string;
  fieldValues: Record<string, string>;
  parentId: string | null;
  content?: string;
  createdAt?: string;
  updatedAt?: string;
  selectLabels?: Record<string, string>;
}

export type NewNodeFields = Record<string, string | number | boolean> & { parentId?: string };

export type NodesIfChanged =
  | { changed: false; etag: string | null }
  | { changed: true; etag: string | null; nodes: GenesisNode[] };

export type WriteResult = {
  id: string | null;
  ignoredKeys: string[];
};

interface RecordsListResponse extends GatewayResponse<{ nodes?: GenesisNode[] }> {
  records?: GenesisNode[];
}

interface RecordWriteResponse
  extends GatewayResponse<{ node?: { id?: string }; ignoredKeys?: string[] }> {
  id?: string;
  record?: { id?: string };
  ignoredKeys?: string[];
}

function recordsPath(projectId: string): string {
  return `/records/${encodeURIComponent(projectId)}`;
}

function extractNodes(data: RecordsListResponse | undefined): GenesisNode[] {
  if (!data) return [];
  if (Array.isArray(data.payload?.nodes)) return data.payload.nodes;
  if (Array.isArray(data.records)) return data.records;
  return [];
}

function readWriteResult(data: RecordWriteResponse | undefined): WriteResult {
  const id = data?.payload?.node?.id ?? data?.id ?? data?.record?.id;
  const ignoredKeys = data?.payload?.ignoredKeys ?? data?.ignoredKeys;
  return {
    id: typeof id === 'string' && id !== '' ? id : null,
    ignoredKeys: Array.isArray(ignoredKeys)
      ? ignoredKeys.filter((key): key is string => typeof key === 'string')
      : [],
  };
}

export async function getNodes(projectId: string, options?: ClientOptions): Promise<GenesisNode[]> {
  if (isEmptyString(projectId)) {
    throw new Error('Project ID cannot be empty');
  }
  const data = await apiRequest<RecordsListResponse>(
    recordsPath(projectId),
    { method: 'GET' },
    options,
  );
  return extractNodes(data);
}

export async function getNodesIfChanged(
  projectId: string,
  etag: string | null,
  options?: ClientOptions,
): Promise<NodesIfChanged> {
  if (isEmptyString(projectId)) {
    throw new Error('Project ID cannot be empty');
  }
  const result = await apiGetIfChanged<RecordsListResponse>(recordsPath(projectId), etag, options);
  if (!result.changed) {
    return { changed: false, etag: result.etag };
  }
  return { changed: true, etag: result.etag, nodes: extractNodes(result.body) };
}

export async function createNode(
  projectId: string,
  fields: NewNodeFields,
  options?: ClientOptions,
): Promise<WriteResult> {
  if (isEmptyString(projectId)) {
    throw new Error('Project ID cannot be empty');
  }
  const data = await apiRequest<RecordWriteResponse>(
    recordsPath(projectId),
    { method: 'POST', body: JSON.stringify(fields) },
    options,
  );
  emitRecordsChanged(projectId);
  return readWriteResult(data);
}

export async function updateNode(
  projectId: string,
  nodeId: string,
  fields: Record<string, string | number | boolean | null>,
  options?: ClientOptions,
): Promise<WriteResult> {
  if (isEmptyString(projectId) || isEmptyString(nodeId)) {
    throw new Error('Project ID and node ID cannot be empty');
  }
  const data = await apiRequest<RecordWriteResponse>(
    `${recordsPath(projectId)}/${encodeURIComponent(nodeId)}`,
    { method: 'PATCH', body: JSON.stringify(fields) },
    options,
  );
  emitRecordsChanged(projectId);
  return readWriteResult(data);
}

export async function deleteNode(
  projectId: string,
  nodeId: string,
  options?: ClientOptions,
): Promise<void> {
  if (isEmptyString(projectId) || isEmptyString(nodeId)) {
    throw new Error('Project ID and node ID cannot be empty');
  }
  await apiRequest(
    `${recordsPath(projectId)}/${encodeURIComponent(nodeId)}`,
    { method: 'DELETE' },
    options,
  );
  emitRecordsChanged(projectId);
}
