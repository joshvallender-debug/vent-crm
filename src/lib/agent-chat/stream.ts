import type {
  ErrorEvent,
  FinishEvent,
  MessageState,
  StreamEventHandler,
  StreamOptions,
  TextDeltaEvent,
} from './types';

type EventMap = {
  event: StreamEventHandler;
  'text-delta': (event: TextDeltaEvent) => void;
  finish: (event: FinishEvent) => void;
  error: (event: ErrorEvent) => void;
  open: () => void;
  close: () => void;
};

/**
 * Legacy v1 stream compatibility stub. Active chat uses `agent-chat/v2`
 * (`DefaultChatTransport` -> `/api/ai/chat`).
 */
export class AgentChatStream {
  private conversationId: string;
  private listeners: Map<keyof EventMap, Set<EventMap[keyof EventMap]>> = new Map();
  private messageStates: Map<string, MessageState> = new Map();
  private isOpen = false;

  constructor(_agentId: string, conversationId: string, _options?: StreamOptions) {
    this.conversationId = conversationId;
  }

  clearMessages(): void {
    this.messageStates.clear();
  }

  setConversationId(conversationId: string): void {
    if (this.conversationId === conversationId) return;
    this.conversationId = conversationId;
    this.clearMessages();
  }

  connect(): void {
    if (this.isOpen) return;
    this.isOpen = true;
    this.emit('open');
  }

  disconnect(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.emit('close');
  }

  on<K extends keyof EventMap>(event: K, handler: EventMap[K]): () => void {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event)!.add(handler);
    return () => {
      this.listeners.get(event)?.delete(handler);
    };
  }

  off<K extends keyof EventMap>(event: K, handler: EventMap[K]): void {
    this.listeners.get(event)?.delete(handler);
  }

  get isConnected(): boolean {
    return this.isOpen;
  }

  get messages(): Map<string, MessageState> {
    return new Map(this.messageStates);
  }

  getMessage(id: string): MessageState | undefined {
    return this.messageStates.get(id);
  }

  private emit<K extends keyof EventMap>(event: K, ...args: Parameters<EventMap[K]>): void {
    const handlers = this.listeners.get(event);
    if (!handlers) return;
    handlers.forEach((handler) => {
      (handler as (...a: unknown[]) => void)(...args);
    });
  }
}
