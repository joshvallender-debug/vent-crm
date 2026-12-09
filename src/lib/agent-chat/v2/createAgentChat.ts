import { Chat } from '@ai-sdk/react';
import {
  DefaultChatTransport,
  lastAssistantMessageIsCompleteWithApprovalResponses,
  lastAssistantMessageIsCompleteWithToolCalls,
  UIMessage,
  isToolUIPart,
} from 'ai';
import { ulid } from 'ulidx';

import type { ClientOptions } from './client';

export type ExtractInputMessagesResult = {
  history: UIMessage[];
  messages: UIMessage[];
};

function extractInputMessages(messages: UIMessage[]): ExtractInputMessagesResult {
  if (messages.length === 0) {
    return { history: messages, messages: [] };
  }

  const lastMessageIndex = messages.length - 1;
  const lastMessage = messages[lastMessageIndex];
  if (lastMessage == null) {
    return { history: messages, messages: [] };
  }

  if (lastMessage.role === 'user') {
    const history = messages.slice(0, lastMessageIndex);
    return { history, messages: [lastMessage] };
  }

  if (lastMessage.role === 'assistant') {
    const parts = lastMessage.parts;
    if (parts != null && parts.length > 0) {
      const lastPart = parts[parts.length - 1];
      if (lastPart != null && isToolUIPart(lastPart)) {
        if (lastPart.state === 'output-available' || lastPart.state === 'output-error') {
          const history = messages.slice(0, lastMessageIndex);
          return { history, messages: [lastMessage] };
        }
      }
    }
  }

  const history = messages.slice(0, lastMessageIndex);
  return { history, messages: [lastMessage] };
}

const MAX_HISTORY_MESSAGES = 12;

/**
 * Creates a Vercel AI SDK `Chat` instance backed by Cloudflare Pages Functions
 * `/api/ai/chat` (bridging to self-hosted Open WebUI + live D1 shop context).
 */
export function createAgentChat(
  agentId: string,
  conversationId: string,
  options?: ClientOptions,
): Chat<UIMessage> {
  const baseUrl = (options?.baseUrl ?? '').replace(/\/+$/, '');
  const api = `${baseUrl}/api/ai/chat`;

  const chatState = new Chat<UIMessage>({
    messages: [],
    transport: new DefaultChatTransport({
      api,
      credentials: 'same-origin',
      prepareSendMessagesRequest: (opts) => {
        const { history, messages } = extractInputMessages(opts.messages);

        const maxHistory = Math.max(0, MAX_HISTORY_MESSAGES - messages.length);
        const trimmedHistory = maxHistory === 0 ? [] : history.slice(-maxHistory);

        return {
          body: {
            agentId,
            conversationId,
            messages,
            history: trimmedHistory,
          },
        };
      },
    }),
    id: conversationId,
    generateId: ulid,
    sendAutomaticallyWhen: (opts) => {
      const shouldSendAutomatically =
        lastAssistantMessageIsCompleteWithToolCalls(opts) ||
        lastAssistantMessageIsCompleteWithApprovalResponses(opts);
      if (!shouldSendAutomatically) {
        return false;
      }
      if (chatState.error != null) {
        return false;
      }
      return true;
    },
  });

  return chatState;
}
