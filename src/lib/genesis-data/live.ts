/**
 * Live record store backed by `/api/records/:projectId`, an in-app mutation
 * event bus (immediate refresh on local create/update/delete), and window focus
 * re-validation (no WebSockets or background polling timers).
 */
import { subscribeRecordsChanged } from '../api-client';
import { getNodesIfChanged, type GenesisNode, type NodesIfChanged } from './client';

export interface LiveNodesState {
  nodes: GenesisNode[];
  loading: boolean;
  error: Error | null;
  updatedAt: number | null;
}

export interface LiveNodesOptions {
  /** Retained for option compatibility (unused; refreshes on mutations & focus). */
  refreshEveryMs?: number;
  /** Minimum ms away before window focus triggers a re-check. Default 0 (always re-check on focus). */
  minGapOnReturnMs?: number;
  /** Test seams. */
  fetchIfChanged?: (projectId: string, etag: string | null) => Promise<NodesIfChanged>;
  now?: () => number;
  isVisible?: () => boolean;
  onVisibilityChange?: (listener: () => void) => () => void;
  setInterval?: (fn: () => void, ms: number) => unknown;
  clearInterval?: (handle: unknown) => void;
}

export interface LiveNodes {
  getSnapshot(): LiveNodesState;
  subscribe(listener: () => void): () => void;
  start(): void;
  stop(): void;
  refresh(): Promise<void>;
}

export const DEFAULT_REFRESH_EVERY_MS = 5 * 60 * 1000;
export const DEFAULT_MIN_GAP_ON_RETURN_MS = 0;

function browserVisible(): boolean {
  return typeof document === 'undefined' || document.visibilityState !== 'hidden';
}

function onBrowserFocusOrVisibility(listener: () => void): () => void {
  const cleanups: Array<() => void> = [];
  if (typeof window !== 'undefined') {
    window.addEventListener('focus', listener);
    cleanups.push(() => window.removeEventListener('focus', listener));
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', listener);
    cleanups.push(() => document.removeEventListener('visibilitychange', listener));
  }
  return () => {
    for (const fn of cleanups) fn();
  };
}

export function createLiveNodes(projectId: string, options: LiveNodesOptions = {}): LiveNodes {
  const minGapOnReturnMs = options.minGapOnReturnMs ?? DEFAULT_MIN_GAP_ON_RETURN_MS;
  const fetchIfChanged = options.fetchIfChanged ?? getNodesIfChanged;
  const now = options.now ?? Date.now;
  const isVisible = options.isVisible ?? browserVisible;
  const onFocusOrVisibility = options.onVisibilityChange ?? onBrowserFocusOrVisibility;

  let state: LiveNodesState = { nodes: [], loading: true, error: null, updatedAt: null };
  const listeners = new Set<() => void>();
  let etag: string | null = null;
  let inFlight: Promise<void> | null = null;
  let trailing: Promise<void> | null = null;
  let lastBlurAt: number | null = null;
  let unlistenFocus: (() => void) | null = null;
  let unlistenBus: (() => void) | null = null;
  let started = false;

  function set(patch: Partial<LiveNodesState>) {
    const next = { ...state, ...patch };
    if (
      next.nodes === state.nodes &&
      next.loading === state.loading &&
      next.error === state.error &&
      next.updatedAt === state.updatedAt
    ) {
      return;
    }
    state = next;
    for (const listener of listeners) {
      listener();
    }
  }

  async function runCheck(): Promise<void> {
    try {
      const result = await fetchIfChanged(projectId, etag);
      etag = result.etag;
      if (result.changed) {
        set({ nodes: result.nodes, loading: false, error: null, updatedAt: now() });
      } else {
        set({ loading: false, error: null });
      }
    } catch (err) {
      set({ loading: false, error: err instanceof Error ? err : new Error(String(err)) });
    }
  }

  function check(manual: boolean): Promise<void> {
    if (inFlight != null) {
      if (!manual) return inFlight;
      if (trailing == null) {
        trailing = inFlight.then(() => {
          trailing = null;
          return check(false);
        });
      }
      return trailing;
    }
    inFlight = runCheck().finally(() => {
      inFlight = null;
    });
    return inFlight;
  }

  return {
    getSnapshot: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    start() {
      if (started) return;
      started = true;
      lastBlurAt = isVisible() ? null : now();
      void check(false);

      // Immediately refresh when any component mutates this project/table
      unlistenBus = subscribeRecordsChanged(projectId, () => {
        etag = null;
        void check(true);
      });

      // Re-fetch on window focus / tab return
      unlistenFocus = onFocusOrVisibility(() => {
        if (!isVisible()) {
          lastBlurAt = now();
          return;
        }
        const away = lastBlurAt == null ? minGapOnReturnMs : now() - lastBlurAt;
        lastBlurAt = null;
        if (away >= minGapOnReturnMs) {
          void check(false);
        }
      });
    },
    stop() {
      started = false;
      if (unlistenBus != null) {
        unlistenBus();
        unlistenBus = null;
      }
      if (unlistenFocus != null) {
        unlistenFocus();
        unlistenFocus = null;
      }
    },
    refresh: () => {
      etag = null;
      return check(true);
    },
  };
}
