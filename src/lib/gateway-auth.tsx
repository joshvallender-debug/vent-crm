/**
 * No-op compatibility shim replacing the legacy Taskade fetch/XHR interceptor.
 * Authentication is now handled via Cloudflare Access cookies on same-origin `/api/*` requests.
 */

export const SIGN_IN_REQUIRED_MARKER = 'Sign in to the app to continue';

export function setGatewayIdToken(_token: string | null): void {
  // No-op: Cloudflare Access authenticates requests via HTTP-only cookies.
}

export function isSignInRefusal(status: number, bodyText: string): boolean {
  return status === 401 && bodyText.includes(SIGN_IN_REQUIRED_MARKER);
}

export function isSignInRequired(): boolean {
  return false;
}

export function subscribeSignInRequired(_listener: () => void): () => void {
  return () => {};
}

export function useSignInRequired(): boolean {
  return false;
}

export function GatewayAuthSync(): null {
  return null;
}
