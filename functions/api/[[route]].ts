import { Hono } from 'hono';
import { handle } from 'hono/cloudflare-pages';
import { aiChatHandler, getAgentProfileHandler } from '../lib/ai-chat';
import { authMiddleware } from '../lib/auth';
import type { AppBindings } from '../lib/env';
import { runFlowHandler } from '../lib/flows';
import {
  deleteMediaHandler,
  getMediaHandler,
  listMediaHandler,
  updateMediaHandler,
  uploadMediaHandler,
} from '../lib/media';
import {
  createRecordHandler,
  deleteRecordHandler,
  getRecordHandler,
  listRecordsHandler,
  updateRecordHandler,
} from '../lib/records';

const app = new Hono<AppBindings>().basePath('/api');

// Protect all /api/* routes via Cloudflare Access, X-Webhook-Secret, or local dev fallback
app.use('*', authMiddleware);

// Auth identity
app.get('/auth/me', (c) => {
  const user = c.get('user');
  return c.json({
    ok: true,
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    authMethod: user.authMethod,
  });
});

// D1 Records API (accepts Taskade Project ID or D1 table name)
app.get('/records/:projectOrTable', listRecordsHandler);
app.get('/records/:projectOrTable/:id', getRecordHandler);
app.post('/records/:projectOrTable', createRecordHandler);
app.patch('/records/:projectOrTable/:id', updateRecordHandler);
app.delete('/records/:projectOrTable/:id', deleteRecordHandler);

// R2 Media API
app.get('/media', listMediaHandler);
app.post('/media', uploadMediaHandler);
app.get('/media/:id', getMediaHandler);
app.patch('/media/:id', updateMediaHandler);
app.delete('/media/:id', deleteMediaHandler);

// n8n Flow Proxy & Native Vision Handler
app.post('/flows/:idOrSlug', runFlowHandler);

// Open WebUI AI Chat Bridge & Agent Profile
app.get('/ai/profile', getAgentProfileHandler);
app.post('/ai/chat', aiChatHandler);

app.notFound((c) => c.json({ ok: false, error: 'API route not found' }, 404));

app.onError((err, c) => {
  console.error('[api] Unhandled error:', err);
  return c.json(
    { ok: false, error: err instanceof Error ? err.message : 'Internal server error' },
    500,
  );
});

export const onRequest = handle(app);
