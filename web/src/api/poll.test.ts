import { describe, expect, it } from 'vitest';
import type { RunDetail, RunStatus } from './types';
import { pollRun } from './poll';

const detail = (status: RunStatus) => ({ summary: { status } }) as unknown as RunDetail;

describe('pollRun', () => {
  it('polls every second until the run is done, reporting every body', async () => {
    const statuses: RunStatus[] = ['running', 'running', 'done'];
    const sleeps: number[] = [];
    const seen: RunStatus[] = [];
    const final = await pollRun({ run: async () => detail(statuses.shift()!) }, 'r', (d) => seen.push(d.summary.status), {
      sleep: async (ms) => void sleeps.push(ms),
    });
    expect(final.summary.status).toBe('done');
    expect(seen).toEqual(['running', 'running', 'done']);
    expect(sleeps).toEqual([1000, 1000]);
  });
  it('stops on failed', async () => {
    const final = await pollRun({ run: async () => detail('failed') }, 'r', () => undefined, { sleep: async () => undefined });
    expect(final.summary.status).toBe('failed');
  });
  it('stops when aborted', async () => {
    const abort = new AbortController();
    const p = pollRun({ run: async () => detail('running') }, 'r', () => abort.abort(), { signal: abort.signal, sleep: async () => undefined });
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
  });
});
