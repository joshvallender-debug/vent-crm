export interface Env {
  DB: D1Database;
  MEDIA_BUCKET: R2Bucket;
  N8N_BASE_URL?: string;
  N8N_WEBHOOK_SECRET?: string;
  OPENWEBUI_BASE_URL?: string;
  OPENWEBUI_API_KEY?: string;
  OPENWEBUI_MODEL?: string;
  OPENWEBUI_VISION_MODEL?: string;
  DEV_AUTH_EMAIL?: string;
  ENVIRONMENT?: string;
  CF_ACCESS_CLIENT_ID?: string;
  CF_ACCESS_CLIENT_SECRET?: string;
  CF_ACCESS_TEAM_DOMAIN?: string;
  CF_ACCESS_AUD?: string;
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: 'admin';
  authMethod: 'cloudflare-access' | 'webhook-secret' | 'local-dev';
}

export interface AppVariables {
  user: AuthUser;
}

export type AppBindings = {
  Bindings: Env;
  Variables: AppVariables;
};

/**
 * Returns Cloudflare Access Service Token headers when configured so Workers
 * can authenticate through Access-protected Cloudflare Tunnels to n8n / Open WebUI.
 */
export function buildTunnelHeaders(env: Env): Record<string, string> {
  const headers: Record<string, string> = {};
  if (env.CF_ACCESS_CLIENT_ID && env.CF_ACCESS_CLIENT_SECRET) {
    headers['CF-Access-Client-Id'] = env.CF_ACCESS_CLIENT_ID;
    headers['CF-Access-Client-Secret'] = env.CF_ACCESS_CLIENT_SECRET;
  }
  return headers;
}
