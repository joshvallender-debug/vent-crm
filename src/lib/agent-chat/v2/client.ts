import { ulid } from 'ulidx';
import { apiRequest } from '../../api-client';

export interface CreateConversationResponse {
  ok: boolean;
  conversationId: string;
  nonce?: string;
}

export const PUBLIC_CONVERSATION_LIST_MAX_IDS = 50;
export const PUBLIC_TRANSCRIPT_MAX_LIMIT = 100;

export interface ConversationSummary {
  conversationId: string;
  title: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ListConversationsResponse {
  ok: true;
  conversations: ConversationSummary[];
}

export interface TranscriptMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: string;
}

export interface GetConversationResponse {
  ok: true;
  conversationId: string;
  title: string | null;
  createdAt: string;
  updatedAt: string;
  messages: TranscriptMessage[];
  nextCursor: string | null;
}

export interface AgentPublicProfile {
  ok: true;
  id: string;
  publicAgentId: string;
  name: string;
  avatar: { type: 'emoji'; value: string } | { type: 'image'; url: string } | null;
  introduction: string | null;
  conversationStarters: { text: string; prompt: string }[];
  inputPlaceholder: string | null;
  footerText: string | null;
  dismissableNotice: string | null;
  preferences: {
    theme: 'light' | 'dark' | 'auto' | null;
    color: string | null;
    headerTitle: string | null;
    messageLayout: 'default' | 'bubble';
    showSuggestions: boolean;
    launcherIcon?: { type: 'emoji'; value: string } | null;
  };
}

export interface ClientOptions {
  /** Base URL for API requests (defaults to relative paths) */
  baseUrl?: string;
}

export interface GetConversationOptions extends ClientOptions {
  cursor?: string;
  limit?: number;
}

function isEmptyString(value: string | null | undefined): boolean {
  return value == null || value.trim().length === 0;
}

/**
 * Starts a local conversation session backed by `/api/ai/chat` (Open WebUI).
 */
export async function createConversation(
  agentId: string,
  _options?: ClientOptions,
): Promise<CreateConversationResponse> {
  if (isEmptyString(agentId)) {
    throw new Error('Agent ID cannot be empty');
  }
  return {
    ok: true,
    conversationId: ulid(),
  };
}

export async function listConversations(
  agentId: string,
  _conversationIds: readonly string[],
  _options?: ClientOptions,
): Promise<ListConversationsResponse> {
  if (isEmptyString(agentId)) {
    throw new Error('Agent ID cannot be empty');
  }
  return { ok: true, conversations: [] };
}

export async function getConversation(
  agentId: string,
  conversationId: string,
  _options?: GetConversationOptions,
): Promise<GetConversationResponse> {
  if (isEmptyString(agentId)) {
    throw new Error('Agent ID cannot be empty');
  }
  if (isEmptyString(conversationId)) {
    throw new Error('Conversation ID cannot be empty');
  }
  const now = new Date().toISOString();
  return {
    ok: true,
    conversationId,
    title: null,
    createdAt: now,
    updatedAt: now,
    messages: [],
    nextCursor: null,
  };
}

export async function getAgentProfile(
  agentId: string,
  options?: ClientOptions,
): Promise<AgentPublicProfile> {
  if (isEmptyString(agentId)) {
    throw new Error('Agent ID cannot be empty');
  }
  return apiRequest<AgentPublicProfile>('/ai/profile', { method: 'GET' }, options);
}
