import { ulid } from 'ulidx';
import type { CreateConversationResponse, SendMessageResponse } from './types';

export interface ClientOptions {
  baseUrl?: string;
}

function isEmptyString(value: string | null | undefined): boolean {
  return value == null || value.trim().length === 0;
}

export async function createConversation(
  agentId: string,
  _options?: ClientOptions,
): Promise<CreateConversationResponse> {
  if (isEmptyString(agentId)) {
    throw new Error('Agent ID cannot be empty');
  }
  return { ok: true, conversationId: ulid() };
}

export async function sendMessage(
  agentId: string,
  conversationId: string,
  text: string,
  options?: ClientOptions,
): Promise<SendMessageResponse> {
  if (isEmptyString(agentId)) {
    throw new Error('Agent ID cannot be empty');
  }
  if (isEmptyString(conversationId)) {
    throw new Error('Conversation ID cannot be empty');
  }
  const trimmedText = text.trim();
  if (isEmptyString(trimmedText)) {
    throw new Error('Message text cannot be empty');
  }

  const baseUrl = (options?.baseUrl ?? '').replace(/\/+$/, '');
  const messageId = ulid();
  const response = await fetch(`${baseUrl}/api/ai/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({
      agentId,
      conversationId,
      messages: [{ id: messageId, role: 'user', parts: [{ type: 'text', text: trimmedText }] }],
      history: [],
    }),
  });

  if (!response.ok) {
    const responseText = await response.text().catch(() => '');
    throw new Error(`Failed to send message: ${response.status} ${responseText.slice(0, 200)}`);
  }

  return { ok: true, messageId };
}
