/**
 * Clean application shell error boundaries (`GenesisRoot`, `GenesisSection`, `GenesisNotFound`)
 * backed by `GenesisAuth` (`/api/auth/me`) without legacy Taskade runtime plumbing.
 */
import * as React from 'react';
import { ErrorBoundary as ReactErrorBoundary, type FallbackProps } from 'react-error-boundary';
import { Link, useInRouterContext } from 'react-router-dom';
import { GenesisAuth } from './genesis-auth';

export type GenesisErrorCode =
  | 'error.boundary'
  | 'error.runtime_error'
  | 'error.unhandled_promise';

const errorIds = new WeakMap<object, string>();
let lastPrimitiveError: string | null = null;
let lastPrimitiveErrorId: string | null = null;

function randomErrorId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID().replace(/-/g, '');
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
}

export function getGenesisErrorId(error: unknown): string {
  if (typeof error === 'object' && error != null) {
    const existing = errorIds.get(error);
    if (existing != null) return existing;
    const id = randomErrorId();
    errorIds.set(error, id);
    return id;
  }
  const key = String(error);
  if (lastPrimitiveError === key && lastPrimitiveErrorId != null) {
    return lastPrimitiveErrorId;
  }
  lastPrimitiveError = key;
  lastPrimitiveErrorId = randomErrorId();
  return lastPrimitiveErrorId;
}

export function getGenesisAppLifecycleLogger(): null {
  return null;
}

export function reportGenesisError(
  code: GenesisErrorCode,
  error: unknown,
  componentStack?: string | null,
): string {
  const errorId = getGenesisErrorId(error);
  console.error(`[vEnt CRM] ${code} (${errorId})`, error, componentStack || '');
  return errorId;
}

function ErrorFallback({
  error,
  resetErrorBoundary,
  sectionName,
}: FallbackProps & { sectionName?: string }) {
  const errorId = getGenesisErrorId(error);
  const message = error instanceof Error ? error.message : String(error);
  return (
    <div
      role="alert"
      className="flex min-h-[240px] flex-col items-center justify-center gap-3 rounded-xl border border-border bg-card p-6 text-center text-card-foreground"
    >
      <h2 className="text-lg font-semibold">
        {sectionName ? `${sectionName} encountered an error` : 'Something went wrong'}
      </h2>
      <p className="max-w-md text-sm text-muted-foreground">{message}</p>
      <p className="font-mono text-xs text-muted-foreground">Error ID: {errorId}</p>
      <button
        type="button"
        onClick={resetErrorBoundary}
        className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90"
      >
        Try again
      </button>
    </div>
  );
}

export interface GenesisSectionProps {
  name: string;
  children: React.ReactNode;
}

export function GenesisSection({ name, children }: GenesisSectionProps) {
  return (
    <ReactErrorBoundary
      fallbackRender={(props) => <ErrorFallback {...props} sectionName={name} />}
      onError={(error, info) => {
        reportGenesisError('error.boundary', error, info.componentStack);
      }}
    >
      <React.Suspense
        fallback={
          <div className="flex min-h-[200px] items-center justify-center text-sm text-muted-foreground">
            Loading {name}...
          </div>
        }
      >
        {children}
      </React.Suspense>
    </ReactErrorBoundary>
  );
}

export function GenesisNotFound() {
  const inRouter = useInRouterContext();
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="text-2xl font-bold">Page not found</h1>
      <p className="text-sm text-muted-foreground">
        The page you requested could not be found.
      </p>
      {inRouter ? (
        <Link
          to="/"
          className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
        >
          Back to Dashboard
        </Link>
      ) : (
        <a
          href="/"
          className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
        >
          Back to Dashboard
        </a>
      )}
    </div>
  );
}

export function GenesisRoot({ children }: { children: React.ReactNode }) {
  return (
    <ReactErrorBoundary
      fallbackRender={(props) => <ErrorFallback {...props} />}
      onError={(error, info) => {
        reportGenesisError('error.boundary', error, info.componentStack);
      }}
    >
      <GenesisAuth>{children}</GenesisAuth>
    </ReactErrorBoundary>
  );
}
