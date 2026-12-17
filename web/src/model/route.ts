/** Hash routes: '#/<view>[/<runId>[/<itemId>]]'. Hash routing keeps the URL path at '/', so the same build works
 * under FastAPI, `vite preview` and any static host with no rewrite rules. */

export type View = 'overview' | 'live' | 'evidence' | 'scorecard' | 'audit';
export const VIEWS: readonly View[] = ['overview', 'live', 'evidence', 'scorecard', 'audit'];

export interface Route {
  view: View;
  runId: string | null;
  itemId: string | null;
}

function decode(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

export function parseRoute(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decode);
  const first = parts[0] ?? '';
  if (!(VIEWS as readonly string[]).includes(first)) return { view: 'overview', runId: null, itemId: null };
  return { view: first as View, runId: parts[1] ?? null, itemId: parts[2] ?? null };
}

export function href(route: { view: View; runId?: string | null; itemId?: string | null }): string {
  const parts = [route.view, route.runId ?? null, route.runId ? (route.itemId ?? null) : null];
  return '#/' + parts.filter((p): p is string => !!p).map(encodeURIComponent).join('/');
}
