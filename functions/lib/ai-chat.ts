import type { Context } from 'hono';
import { AGENT_PROFILE, AGENT_SYSTEM_PROMPT } from './agent-prompt';
import { buildTunnelHeaders, type AppBindings, type Env } from './env';

interface UIMessagePart {
  type?: string;
  text?: string;
}

interface IncomingUIMessage {
  id?: string;
  role?: string;
  content?: string;
  parts?: UIMessagePart[];
}

function extractTextFromMessage(msg: IncomingUIMessage): string {
  if (typeof msg.content === 'string' && msg.content.trim()) {
    return msg.content;
  }
  if (Array.isArray(msg.parts)) {
    return msg.parts
      .filter((p) => p?.type === 'text' && typeof p.text === 'string')
      .map((p) => p.text ?? '')
      .join('');
  }
  return '';
}

async function buildShopContextSnapshot(env: Env): Promise<string> {
  try {
    const [counts, settings, openWorkOrders, lowStockParts, recentQuotes] = await Promise.all([
      env.DB.prepare(
        `SELECT
          (SELECT COUNT(*) FROM customers) AS customers,
          (SELECT COUNT(*) FROM vehicles) AS vehicles,
          (SELECT COUNT(*) FROM work_orders) AS work_orders,
          (SELECT COUNT(*) FROM quotes) AS quotes,
          (SELECT COUNT(*) FROM parts) AS parts,
          (SELECT COUNT(*) FROM vendors) AS vendors`,
      ).first<Record<string, number>>(),
      env.DB.prepare('SELECT default_labor_rate, task_types FROM settings LIMIT 1').first<{
        default_labor_rate: number | null;
        task_types: string | null;
      }>(),
      env.DB.prepare(
        `SELECT id, title, customer, vehicle, status, target_date, start_date, description
         FROM work_orders
         WHERE status NOT IN ('completed', 'cancelled') OR status IS NULL
         ORDER BY updated_at DESC
         LIMIT 30`,
      ).all<Record<string, unknown>>(),
      env.DB.prepare(
        `SELECT title, part_number, category, stock, reorder_point, supplier
         FROM parts
         WHERE reorder_point IS NOT NULL AND stock IS NOT NULL AND stock <= reorder_point
         ORDER BY stock ASC
         LIMIT 25`,
      ).all<Record<string, unknown>>(),
      env.DB.prepare(
        `SELECT status, COUNT(*) AS cnt FROM quotes GROUP BY status`,
      ).all<{ status: string | null; cnt: number }>(),
    ]);

    const lines: string[] = [
      '--- LIVE SHOP CONTEXT (from Cloudflare D1) ---',
      `Totals: ${counts?.customers ?? 0} customers, ${counts?.vehicles ?? 0} vehicles, ${counts?.work_orders ?? 0} work orders, ${counts?.quotes ?? 0} quotes, ${counts?.parts ?? 0} parts, ${counts?.vendors ?? 0} vendors.`,
      `Default Labor Rate: $${settings?.default_labor_rate ?? 80}/hr.`,
    ];

    const quoteBreakdown = (recentQuotes.results ?? [])
      .map((r) => `${r.status || 'unknown'}: ${r.cnt}`)
      .join(', ');
    if (quoteBreakdown) {
      lines.push(`Quotes by status: ${quoteBreakdown}.`);
    }

    const activeWos = openWorkOrders.results ?? [];
    lines.push(`\nOpen/Active Work Orders (${activeWos.length} shown):`);
    for (const wo of activeWos) {
      const target = wo.target_date ? ` | target: ${String(wo.target_date).slice(0, 10)}` : '';
      const start = wo.start_date ? ` | planned: ${String(wo.start_date).slice(0, 10)}` : '';
      lines.push(
        `- [${wo.status || 'unspecified'}] ${wo.title} | Customer: ${wo.customer || 'n/a'} | Vehicle: ${wo.vehicle || 'n/a'}${target}${start}`,
      );
    }

    const lowParts = lowStockParts.results ?? [];
    lines.push(`\nLow-Stock Parts (${lowParts.length}):`);
    if (lowParts.length === 0) {
      lines.push('- None currently at or below reorder point.');
    } else {
      for (const part of lowParts) {
        lines.push(
          `- ${part.title} (${part.category || 'part'}): stock ${part.stock} / reorder ${part.reorder_point}${part.supplier ? ` | supplier: ${part.supplier}` : ''}`,
        );
      }
    }

    return lines.join('\n');
  } catch (err) {
    console.error('[ai-chat] Failed to build D1 context snapshot:', err);
    return '--- LIVE SHOP CONTEXT UNAVAILABLE ---';
  }
}

export function getAgentProfileHandler(c: Context<AppBindings>) {
  return c.json(AGENT_PROFILE);
}

export async function aiChatHandler(c: Context<AppBindings>) {
  const baseUrl = c.env.OPENWEBUI_BASE_URL?.trim().replace(/\/+$/, '');
  const apiKey = c.env.OPENWEBUI_API_KEY?.trim();
  const model = c.env.OPENWEBUI_MODEL?.trim();

  if (!baseUrl || !apiKey || !model) {
    return c.json(
      {
        ok: false,
        configured: false,
        error:
          'Open WebUI chat bridge is not configured (OPENWEBUI_BASE_URL, OPENWEBUI_API_KEY, and OPENWEBUI_MODEL are required).',
      },
      503,
    );
  }

  let body: { messages?: IncomingUIMessage[]; history?: IncomingUIMessage[] };
  try {
    body = (await c.req.json()) as {
      messages?: IncomingUIMessage[];
      history?: IncomingUIMessage[];
    };
  } catch {
    return c.json({ ok: false, error: 'Invalid JSON request body' }, 400);
  }

  const combined = [...(body.history ?? []), ...(body.messages ?? [])];
  const openAiMessages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [];

  const shopSnapshot = await buildShopContextSnapshot(c.env);
  openAiMessages.push({
    role: 'system',
    content: `${AGENT_SYSTEM_PROMPT}\n\n${shopSnapshot}`,
  });

  for (const msg of combined) {
    const role = msg.role === 'assistant' ? 'assistant' : msg.role === 'system' ? 'system' : 'user';
    const text = extractTextFromMessage(msg).trim();
    if (!text) continue;
    openAiMessages.push({ role, content: text });
  }

  let upstreamRes: Response;
  try {
    upstreamRes = await fetch(`${baseUrl}/api/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        ...buildTunnelHeaders(c.env),
      },
      body: JSON.stringify({
        model,
        stream: true,
        messages: openAiMessages,
      }),
    });
  } catch (err) {
    return c.json(
      {
        ok: false,
        error: `Failed to reach Open WebUI: ${err instanceof Error ? err.message : 'Network error'}`,
      },
      502,
    );
  }

  if (!upstreamRes.ok || !upstreamRes.body) {
    const errText = await upstreamRes.text().catch(() => '');
    return c.json(
      {
        ok: false,
        error: `Open WebUI returned HTTP ${upstreamRes.status}: ${errText.slice(0, 300)}`,
      },
      502,
    );
  }

  const upstreamBody = upstreamRes.body;
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const messageId = `msg_${crypto.randomUUID().replace(/-/g, '')}`;
  const textPartId = `txt_${crypto.randomUUID().replace(/-/g, '')}`;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const sendFrame = (payload: unknown) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
      };

      let textStarted = false;
      let buffer = '';

      try {
        sendFrame({ type: 'start', messageId });

        const reader = upstreamBody.getReader();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split(/\r?\n/);
          buffer = lines.pop() ?? '';

          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line || line.startsWith(':') || !line.startsWith('data:')) continue;
            const dataStr = line.slice(5).trim();
            if (!dataStr || dataStr === '[DONE]') continue;

            let chunk: {
              choices?: Array<{
                delta?: { content?: string | null };
                finish_reason?: string | null;
              }>;
            };
            try {
              chunk = JSON.parse(dataStr) as typeof chunk;
            } catch {
              continue;
            }

            const deltaText = chunk.choices?.[0]?.delta?.content;
            if (typeof deltaText === 'string' && deltaText.length > 0) {
              if (!textStarted) {
                sendFrame({ type: 'text-start', id: textPartId });
                textStarted = true;
              }
              sendFrame({ type: 'text-delta', id: textPartId, delta: deltaText });
            }
          }
        }

        if (!textStarted) {
          sendFrame({ type: 'text-start', id: textPartId });
          textStarted = true;
        }
        sendFrame({ type: 'text-end', id: textPartId });
        sendFrame({ type: 'finish', finishReason: 'stop' });
        controller.enqueue(encoder.encode('data: [DONE]\n\n'));
        controller.close();
      } catch (err) {
        sendFrame({
          type: 'error',
          errorText: err instanceof Error ? err.message : 'Streaming interrupted',
        });
        controller.enqueue(encoder.encode('data: [DONE]\n\n'));
        controller.close();
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'x-vercel-ai-ui-message-stream': 'v1',
    },
  });
}
