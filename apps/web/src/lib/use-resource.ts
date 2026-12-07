'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

export interface ResourceState<T> {
  data: T | undefined;
  error: Error | null;
  loading: boolean;
  /** True only for the very first load (no data yet). */
  initialLoading: boolean;
  reload: () => Promise<void>;
  /** Optimistically replace local data (e.g. after a mutation response). */
  mutate: (updater: T | ((prev: T | undefined) => T)) => void;
}

/**
 * Minimal data-loading hook: runs `fetcher` on mount and whenever `deps` change,
 * ignores stale responses, and exposes reload / local mutate helpers.
 */
export function useResource<T>(
  fetcher: (() => Promise<T>) | null,
  deps: ReadonlyArray<unknown>,
): ResourceState<T> {
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<Error | null>(null);
  const [loading, setLoading] = useState<boolean>(fetcher !== null);
  const requestRef = useRef(0);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  const run = useCallback(async () => {
    const current = fetcherRef.current;
    if (!current) {
      setLoading(false);
      return;
    }
    const requestId = ++requestRef.current;
    setLoading(true);
    try {
      const result = await current();
      if (requestId !== requestRef.current) return;
      setData(result);
      setError(null);
    } catch (err) {
      if (requestId !== requestRef.current) return;
      setError(err instanceof Error ? err : new Error('Unexpected error'));
    } finally {
      if (requestId === requestRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void run();
  }, deps); // deps are supplied by the caller by design

  const mutate = useCallback((updater: T | ((prev: T | undefined) => T)) => {
    setData((prev) =>
      typeof updater === 'function' ? (updater as (p: T | undefined) => T)(prev) : updater,
    );
  }, []);

  return {
    data,
    error,
    loading,
    initialLoading: loading && data === undefined,
    reload: run,
    mutate,
  };
}
