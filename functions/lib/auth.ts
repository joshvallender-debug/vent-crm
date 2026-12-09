import type { MiddlewareHandler } from 'hono';
import type { AppBindings, AuthUser, Env } from './env';

interface JwkKey extends JsonWebKey {
  kid?: string;
  alg?: string;
  kty: string;
}

interface JwksCache {
  teamDomain: string;
  keys: JwkKey[];
  expiresAt: number;
}

const JWKS_TTL_MS = 5 * 60 * 1000;
let jwksCache: JwksCache | null = null;

function normalizeTeamDomain(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function base64UrlToUint8Array(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const binary = atob(padded + '='.repeat(padLen));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function decodeBase64UrlJson<T>(segment: string): T | null {
  try {
    const text = new TextDecoder().decode(base64UrlToUint8Array(segment));
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

async function fetchJwks(teamDomain: string, forceRefresh = false): Promise<JwkKey[]> {
  const now = Date.now();
  if (
    !forceRefresh &&
    jwksCache &&
    jwksCache.teamDomain === teamDomain &&
    jwksCache.expiresAt > now
  ) {
    return jwksCache.keys;
  }

  const res = await fetch(`${teamDomain}/cdn-cgi/access/certs`, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch Cloudflare Access certs: HTTP ${res.status}`);
  }
  const body = (await res.json()) as { keys?: JwkKey[] };
  const keys = Array.isArray(body.keys) ? body.keys : [];
  jwksCache = {
    teamDomain,
    keys,
    expiresAt: now + JWKS_TTL_MS,
  };
  return keys;
}

interface AccessJwtPayload {
  email?: string;
  sub?: string;
  aud?: string | string[];
  iss?: string;
  exp?: number;
  nbf?: number;
}

async function verifyCloudflareAccessJwt(
  token: string,
  teamDomainRaw: string,
  expectedAud: string,
): Promise<AccessJwtPayload | null> {
  const segments = token.split('.');
  if (segments.length !== 3) return null;

  const [headerSeg, payloadSeg, sigSeg] = segments;
  const header = decodeBase64UrlJson<{ kid?: string; alg?: string }>(headerSeg);
  const payload = decodeBase64UrlJson<AccessJwtPayload>(payloadSeg);
  if (!header || !payload) return null;
  if (header.alg && header.alg !== 'RS256') return null;

  const teamDomain = normalizeTeamDomain(teamDomainRaw);
  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp === 'number' && payload.exp < nowSec - 30) return null;
  if (typeof payload.nbf === 'number' && payload.nbf > nowSec + 30) return null;

  const audList = Array.isArray(payload.aud)
    ? payload.aud
    : typeof payload.aud === 'string'
      ? [payload.aud]
      : [];
  if (!audList.includes(expectedAud)) return null;

  if (payload.iss && normalizeTeamDomain(payload.iss) !== teamDomain) return null;

  let keys = await fetchJwks(teamDomain, false);
  let matchingKey = header.kid ? keys.find((k) => k.kid === header.kid) : keys[0];
  if (!matchingKey && header.kid) {
    keys = await fetchJwks(teamDomain, true);
    matchingKey = keys.find((k) => k.kid === header.kid);
  }
  if (!matchingKey) return null;

  const cryptoKey = await crypto.subtle.importKey(
    'jwk',
    matchingKey,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify'],
  );

  const signingInput = new TextEncoder().encode(`${headerSeg}.${payloadSeg}`);
  const signature = base64UrlToUint8Array(sigSeg);
  const valid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    signature,
    signingInput,
  );

  return valid ? payload : null;
}

function timingSafeEqual(a: string, b: string): boolean {
  const aBytes = new TextEncoder().encode(a);
  const bBytes = new TextEncoder().encode(b);
  if (aBytes.length !== bBytes.length) return false;
  let diff = 0;
  for (let i = 0; i < aBytes.length; i++) {
    diff |= aBytes[i] ^ bBytes[i];
  }
  return diff === 0;
}

function nameFromEmail(email: string): string {
  const local = email.split('@')[0] || 'Staff';
  return local
    .split(/[._-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function buildUser(
  email: string,
  authMethod: AuthUser['authMethod'],
  sub?: string,
): AuthUser {
  return {
    id: sub || email,
    email,
    name: nameFromEmail(email),
    role: 'admin',
    authMethod,
  };
}

function isLocalDevRequest(requestUrl: string, env: Env): boolean {
  if (env.ENVIRONMENT === 'development') return true;
  try {
    const url = new URL(requestUrl);
    return url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  } catch {
    return false;
  }
}

export const authMiddleware: MiddlewareHandler<AppBindings> = async (c, next) => {
  const env = c.env;

  // Path 1: Machine-to-machine n8n writeback via shared X-Webhook-Secret
  const providedSecret = c.req.header('X-Webhook-Secret');
  if (
    providedSecret &&
    env.N8N_WEBHOOK_SECRET &&
    env.N8N_WEBHOOK_SECRET.trim().length > 0 &&
    timingSafeEqual(providedSecret, env.N8N_WEBHOOK_SECRET)
  ) {
    c.set('user', {
      id: 'n8n-service',
      email: 'n8n@automation.local',
      name: 'n8n Automation',
      role: 'admin',
      authMethod: 'webhook-secret',
    });
    await next();
    return;
  }

  // Path 2: Cloudflare Access user session
  const cfEmail = c.req.header('Cf-Access-Authenticated-User-Email')?.trim();
  const cfJwt = c.req.header('Cf-Access-Jwt-Assertion')?.trim();
  const hasJwtValidationConfig = Boolean(
    env.CF_ACCESS_TEAM_DOMAIN?.trim() && env.CF_ACCESS_AUD?.trim(),
  );

  if (cfJwt && hasJwtValidationConfig) {
    try {
      const payload = await verifyCloudflareAccessJwt(
        cfJwt,
        env.CF_ACCESS_TEAM_DOMAIN!,
        env.CF_ACCESS_AUD!,
      );
      if (!payload) {
        return c.json({ ok: false, error: 'Invalid Cloudflare Access JWT' }, 401);
      }
      const email = payload.email || cfEmail || 'staff@access.local';
      c.set('user', buildUser(email, 'cloudflare-access', payload.sub));
      await next();
      return;
    } catch {
      return c.json({ ok: false, error: 'Failed to verify Cloudflare Access JWT' }, 401);
    }
  }

  if (cfEmail) {
    if (hasJwtValidationConfig) {
      // Require JWT assertion whenever JWT validation is explicitly configured
      return c.json({ ok: false, error: 'Missing Cloudflare Access JWT assertion' }, 401);
    }
    c.set('user', buildUser(cfEmail, 'cloudflare-access'));
    await next();
    return;
  }

  // Path 3: Local development fallback ONLY on localhost/127.0.0.1 or ENVIRONMENT=development
  if (isLocalDevRequest(c.req.url, env)) {
    const devEmail = env.DEV_AUTH_EMAIL?.trim() || 'dev@local';
    c.set('user', buildUser(devEmail, 'local-dev'));
    await next();
    return;
  }

  return c.json({ ok: false, error: 'Unauthorized' }, 401);
};
