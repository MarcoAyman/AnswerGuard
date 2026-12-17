/** Spec decision 2: the UI polls GET /api/runs/{id} every second and stops on done or failed. */

import type { Client } from './client';
import type { RunDetail } from './types';

export interface PollOptions {
  intervalMs?: number;
  signal?: AbortSignal;
  sleep?: (ms: number) => Promise<void>;
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function stopIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException('polling stopped', 'AbortError');
}

export async function pollRun(
  client: Pick<Client, 'run'>,
  runId: string,
  onUpdate: (detail: RunDetail) => void,
  options: PollOptions = {},
): Promise<RunDetail> {
  const { intervalMs = 1000, signal, sleep = wait } = options;
  for (;;) {
    stopIfAborted(signal);
    const detail = await client.run(runId);
    stopIfAborted(signal);
    onUpdate(detail);
    if (detail.summary.status !== 'running') return detail;
    await sleep(intervalMs);
  }
}
