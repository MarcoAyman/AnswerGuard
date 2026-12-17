import { useCallback, useEffect, useState } from 'react';

export type Resource<T> =
  | { status: 'loading'; data: null; error: null }
  | { status: 'ready'; data: T; error: null }
  | { status: 'error'; data: null; error: Error };

/** Loads one body, again whenever a key changes; retry() loads it again. An answer that arrives after the keys
 * changed is dropped. load = null waits (for example until the client is connected). */
export function useResource<T>(
  load: (() => Promise<T>) | null,
  keys: readonly unknown[],
): Resource<T> & { retry: () => void } {
  const [state, setState] = useState<Resource<T>>({ status: 'loading', data: null, error: null });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!load) return;
    let current = true;
    setState({ status: 'loading', data: null, error: null });
    load().then(
      (data) => {
        if (current) setState({ status: 'ready', data, error: null });
      },
      (error: unknown) => {
        if (current) setState({ status: 'error', data: null, error: error instanceof Error ? error : new Error(String(error)) });
      },
    );
    return () => {
      current = false;
    };
  }, [...keys, attempt, load === null]);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { ...state, retry };
}
