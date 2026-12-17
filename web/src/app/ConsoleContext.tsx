/** What every view shares: the data client, its mode (live or static), the models body and the run list. */

import { createContext, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { connect, type Client, type Mode } from '../api/client';
import type { ModelsBody, RunSummary } from '../api/types';
import { ErrorState, Loading } from '../components/States';
import { useResource } from './useResource';

export interface ConsoleState {
  client: Client;
  mode: Mode;
  models: ModelsBody;
  runs: RunSummary[];
  refreshRuns(): Promise<void>;
}

export const ConsoleContext = createContext<ConsoleState | null>(null);

async function boot(): Promise<{ client: Client; models: ModelsBody; runs: RunSummary[] }> {
  const client = await connect();
  const [models, runs] = await Promise.all([client.models(), client.runs()]);
  return { client, models, runs };
}

export function ConsoleProvider({ children }: { children: ReactNode }) {
  const booted = useResource(boot, []);
  const [runs, setRuns] = useState<RunSummary[] | null>(null);
  const client = booted.data?.client ?? null;
  useEffect(() => setRuns(null), [client]);
  const refreshRuns = useCallback(async () => {
    if (client) setRuns(await client.runs());
  }, [client]);
  const state = useMemo<ConsoleState | null>(
    () =>
      booted.data
        ? {
            client: booted.data.client,
            mode: booted.data.client.mode,
            models: booted.data.models,
            runs: runs ?? booted.data.runs,
            refreshRuns,
          }
        : null,
    [booted.data, runs, refreshRuns],
  );
  if (booted.status === 'error') return <ErrorState page onRetry={booted.retry} />;
  if (!state) return <Loading page />;
  return <ConsoleContext.Provider value={state}>{children}</ConsoleContext.Provider>;
}
