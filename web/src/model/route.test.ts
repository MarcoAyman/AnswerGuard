import { describe, expect, it } from 'vitest';
import { href, parseRoute } from './route';

describe('hash routes', () => {
  it('opens the Overview for an empty or unknown hash', () => {
    expect(parseRoute('')).toEqual({ view: 'overview', runId: null, itemId: null });
    expect(parseRoute('#/nope/x')).toEqual({ view: 'overview', runId: null, itemId: null });
  });
  it('reads a view, a run and an item', () => {
    expect(parseRoute('#/live/20261216-140448_ask/ask-1')).toEqual({
      view: 'live',
      runId: '20261216-140448_ask',
      itemId: 'ask-1',
    });
    expect(parseRoute('#/audit')).toEqual({ view: 'audit', runId: null, itemId: null });
  });
  it('round-trips through href', () => {
    const route = { view: 'live', runId: '20261216-133753_eval', itemId: 'T-FIN-007' } as const;
    expect(parseRoute(href(route))).toEqual(route);
    expect(href({ view: 'evidence' })).toBe('#/evidence');
  });
  it('survives a malformed escape', () => {
    expect(parseRoute('#/live/%E0%A4%A').view).toBe('live');
  });
});
