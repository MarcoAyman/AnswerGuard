import { describe, expect, it } from 'vitest';
import { detectMode, makeClient, type Fetch } from './client';

type Route = { status?: number; type?: string; body: unknown };

function fakeFetch(routes: Record<string, Route>): Fetch & { calls: string[] } {
  const calls: string[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? 'GET'} ${url}`);
    const r = routes[url];
    if (!r) throw new TypeError('Failed to fetch');
    const text = typeof r.body === 'string' ? r.body : JSON.stringify(r.body);
    return new Response(text, { status: r.status ?? 200, headers: { 'content-type': r.type ?? 'application/json' } });
  }) as Fetch & { calls: string[] };
  f.calls = calls;
  return f;
}

const META = { './data/meta.json': { body: { exported_at: '2026-12-17T10:00:00+00:00', git_sha: 'abc1234' } } };

describe('mode detection', () => {
  it('is live when /api/health answers {"ok": true} as JSON', async () => {
    const f = fakeFetch({ '/api/health': { body: { ok: true, version: '2.0.0' } } });
    expect(await detectMode(f, './')).toEqual({ kind: 'live', version: '2.0.0' });
  });
  it('is static when no server answers', async () => {
    const f = fakeFetch(META);
    expect(await detectMode(f, './')).toEqual({
      kind: 'static',
      exportedAt: '2026-12-17T10:00:00+00:00',
      gitSha: 'abc1234',
    });
  });
  it('is static when a static host answers index.html for /api/health', async () => {
    const f = fakeFetch({ ...META, '/api/health': { type: 'text/html', body: '<!doctype html>' } });
    expect((await detectMode(f, './')).kind).toBe('static');
  });
});

describe('static client', () => {
  it('reads the exported files and never posts', async () => {
    const f = fakeFetch({ './data/runs.json': { body: [] }, './data/runs/20261216-140448_ask.json': { body: { x: 1 } } });
    const client = makeClient({ kind: 'static', exportedAt: 'x', gitSha: 'y' }, f, './');
    expect(await client.runs()).toEqual([]);
    expect(await client.run('20261216-140448_ask')).toEqual({ x: 1 });
    expect(await client.ask('q', 'auto')).toEqual({ ok: false, status: 0, runId: null, detail: '' });
    expect(f.calls).toEqual(['GET ./data/runs.json', 'GET ./data/runs/20261216-140448_ask.json']);
  });
});

describe('live client', () => {
  const live = { kind: 'live', version: '2.0.0' } as const;
  it('returns the run id on 202', async () => {
    const f = fakeFetch({ '/api/ask': { status: 202, body: { run_id: '20261217-100000_ask' } } });
    expect(await makeClient(live, f, './').ask('IRA limit?', 'ollama')).toEqual({ ok: true, runId: '20261217-100000_ask' });
  });
  it('returns the running run id on 409', async () => {
    const f = fakeFetch({ '/api/ask': { status: 409, body: { run_id: '20261217-090000_ask' } } });
    expect(await makeClient(live, f, './').ask('q', 'auto')).toEqual({
      ok: false,
      status: 409,
      runId: '20261217-090000_ask',
      detail: '',
    });
  });
  it('returns the server sentence on 400', async () => {
    const f = fakeFetch({ '/api/ask': { status: 400, body: { detail: 'The question is empty.' } } });
    expect(await makeClient(live, f, './').ask('', 'auto')).toEqual({
      ok: false,
      status: 400,
      runId: null,
      detail: 'The question is empty.',
    });
  });
  it('throws ApiError on a failed GET', async () => {
    const f = fakeFetch({ '/api/runs/x': { status: 404, body: { detail: 'no run x' } } });
    await expect(makeClient(live, f, './').run('x')).rejects.toMatchObject({ name: 'ApiError', status: 404 });
  });
});
