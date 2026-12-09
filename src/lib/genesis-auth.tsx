/**
 * Lightweight Cloudflare Access authentication provider backed by `GET /api/auth/me`.
 * Preserves exported symbols for drop-in compatibility with existing components.
 */
import * as React from 'react';
import { apiRequest } from './api-client';

export type GenesisRole = 'admin' | 'member';
export type SignupMode = 'open' | 'invite';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: GenesisRole;
  authMethod?: string;
}

export interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  error: Error | null;
  refresh: () => Promise<void>;
}

const AuthContext = React.createContext<AuthContextValue>({
  user: null,
  loading: false,
  error: null,
  refresh: async () => {},
});

export function useAuthUser(): AuthContextValue {
  return React.useContext(AuthContext);
}

export function useGenesisRole(): GenesisRole | null {
  const { user } = React.useContext(AuthContext);
  return user?.role ?? 'admin';
}

export function GenesisAuth({ children }: { children: React.ReactNode }) {
  const [user, setUser] = React.useState<AuthUser | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<Error | null>(null);

  const refresh = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const me = await apiRequest<AuthUser & { ok?: boolean }>('/auth/me', { method: 'GET' });
      if (me && typeof me.email === 'string') {
        setUser({
          id: me.id || me.email,
          email: me.email,
          name: me.name || me.email,
          role: me.role === 'member' ? 'member' : 'admin',
          authMethod: me.authMethod,
        });
      } else {
        setUser(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err : new Error(String(err)));
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void refresh();
  }, [refresh]);

  const value = React.useMemo<AuthContextValue>(
    () => ({ user, loading, error, refresh }),
    [user, loading, error, refresh],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function RequireRole({
  role,
  children,
}: {
  role: GenesisRole;
  children: React.ReactNode;
}) {
  const currentRole = useGenesisRole();
  if (role === 'admin' && currentRole !== 'admin') {
    return null;
  }
  return <>{children}</>;
}

export type GenesisSignInOptions = {
  returnTo?: string;
  screenHint?: 'login' | 'signup';
};

export const LOGIN_PATH = '/login';
export const SIGNUP_PATH = '/signup';

export function hasSigninCallbackParams(_search: string): boolean {
  return false;
}

export function isSafeAppPath(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith('/') && !value.startsWith('//');
}

export function readReturnTo(state: unknown): string | null {
  if (state && typeof state === 'object' && 'returnTo' in state) {
    const val = (state as { returnTo?: unknown }).returnTo;
    return isSafeAppPath(val) ? val : null;
  }
  return null;
}

export function signinLandingUrl(current: URL, returnTo: string | null): URL {
  return new URL(returnTo && isSafeAppPath(returnTo) ? returnTo : '/', current.origin);
}

export function isSignedOutError(_error: unknown): boolean {
  return false;
}

export function isNoSessionRenewError(_error: unknown): boolean {
  return false;
}

export function signInHints(options?: GenesisSignInOptions): Record<string, string> {
  return options?.screenHint ? { screen_hint: options.screenHint } : {};
}

export async function signInToApp(_options?: GenesisSignInOptions): Promise<void> {
  window.location.reload();
}

export async function signUpToApp(_options?: GenesisSignInOptions): Promise<void> {
  window.location.reload();
}

export function readEntryReturnTo(next: string | null, _origin: string): string {
  return next && isSafeAppPath(next) ? next : '/';
}

export function startAuthEntry(_create: boolean): void {
  window.location.reload();
}

export function AuthEntryFallback({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

export function readSignupMode(_metadata: unknown): SignupMode | null {
  return 'invite';
}

export async function getSignupMode(): Promise<SignupMode | null> {
  return 'invite';
}

export function useSignupMode(): SignupMode | null | undefined {
  return 'invite';
}

export function signInRequiredHint(_mode: SignupMode | null | undefined): string {
  return 'Sign in through Cloudflare Access to continue.';
}

export function SignInRequiredScreen() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background p-6 text-center text-foreground">
      <h1 className="text-xl font-semibold">Authentication required</h1>
      <p className="max-w-md text-sm text-muted-foreground">
        Please sign in via Cloudflare Access to access vEnt Auto CRM.
      </p>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
      >
        Reload
      </button>
    </div>
  );
}
