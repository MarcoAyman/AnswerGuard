/** The console's one data client. Live mode talks to /api; static mode reads the same bodies from data/ (written
 * by `make export`). The mode is picked once, from GET /api/health (spec section 5). */

import type { AskProvider, AuditRecord, DatasetBody, HealthBody, MetaBody, ModelsBody, RunDetail, RunSummary } from './types';

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
export type Mode = { kind: 'live'; version: string } | { kind: 'static'; exportedAt: string; gitSha: string };
export type AskResult = { ok: true; runId: string } | { ok: false; status: number; runId: string | null; detail: string };

export interface Client {
  readonly mode: Mode;
  models(): Promise<ModelsBody>;
  dataset(): Promise<DatasetBody>;
  runs(): Promise<RunSummary[]>;
  run(id: string): Promise<RunDetail>;
  audit(): Promise<AuditRecord[]>;
  ask(question: string, provider: AskProvider): Promise<AskResult>;
}

export class ApiError extends Error {
  readonly status: number;
  readonly url: string;
  constructor(status: number, url: string) {
    super(`${url} answered ${status}`);
    this.name = 'ApiError';
    this.status = status;
    this.url = url;
  }
}

const ACCEPT = { Accept: 'application/json' };

async function getJson<T>(f: Fetch, url: string): Promise<T> {
  const res = await f(url, { headers: ACCEPT });
  if (!res.ok) throw new ApiError(res.status, url);
  return (await res.json()) as T;
}

/** Live when GET /api/health answers {"ok": true} as JSON. Anything else (no server, or a static host that serves
 * index.html for every path) means static mode, described by data/meta.json. */
export async function detectMode(f: Fetch, base: string): Promise<Mode> {
  try {
    // '*/*' lets a static host that falls back to index.html answer 200 with HTML (read as static below) rather
    // than 404, which the browser would log as a console error.
    const res = await f('/api/health', { headers: { Accept: 'application/json, */*;q=0.1' } });
    if (res.ok && (res.headers.get('content-type') ?? '').includes('application/json')) {
      const body = (await res.json()) as Partial<HealthBody>;
      if (body.ok === true) return { kind: 'live', version: String(body.version ?? '') };
    }
  } catch {
    // no server answered: static mode
  }
  const meta = await getJson<MetaBody>(f, `${base}data/meta.json`);
  return { kind: 'static', exportedAt: meta.exported_at, gitSha: meta.git_sha };
}

export function makeClient(mode: Mode, f: Fetch, base: string): Client {
  if (mode.kind === 'live') {
    return {
      mode,
      models: () => getJson(f, '/api/models'),
      dataset: () => getJson(f, '/api/dataset'),
      runs: () => getJson(f, '/api/runs'),
      run: (id) => getJson(f, `/api/runs/${encodeURIComponent(id)}`),
      audit: () => getJson(f, '/api/audit'),
      ask: async (question, provider) => {
        const res = await f('/api/ask', {
          method: 'POST',
          headers: { ...ACCEPT, 'Content-Type': 'application/json' },
          body: JSON.stringify({ question, provider }),
        });
        const body = (await res.json().catch(() => ({}))) as { run_id?: string; detail?: unknown };
        if (res.status === 202 && body.run_id) return { ok: true, runId: body.run_id };
        const detail = typeof body.detail === 'string' ? body.detail : '';
        return { ok: false, status: res.status, runId: body.run_id ?? null, detail };
      },
    };
  }
  const data = (path: string) => `${base}data/${path}`;
  return {
    mode,
    models: () => getJson(f, data('models.json')),
    dataset: () => getJson(f, data('dataset.json')),
    runs: () => getJson(f, data('runs.json')),
    run: (id) => getJson(f, data(`runs/${encodeURIComponent(id)}.json`)),
    audit: () => getJson(f, data('audit.json')),
    ask: async () => ({ ok: false, status: 0, runId: null, detail: '' }),
  };
}

export async function connect(
  f: Fetch = (url, init) => fetch(url, init),
  base: string = import.meta.env.BASE_URL,
): Promise<Client> {
  return makeClient(await detectMode(f, base), f, base);
}
