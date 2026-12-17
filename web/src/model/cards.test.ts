import { describe, expect, it } from 'vitest';
import { FILES, type AuditRecord, type RequestRow, type RunDetail } from '../api/types';
import { exampleDetail, exportedModels, exportedRuns, repoText, runDetail } from '../testing/exported';
import { pickReplay, resultCards, selectCard, thresholdOf, type ResultCard } from './cards';

const models = exportedModels();
const cardsOf = (d: RunDetail): ResultCard[] => resultCards(d, thresholdOf(d, models));

describe('result cards from the example eval run', () => {
  const detail = exampleDetail();
  const cards = cardsOf(detail);

  it('has one card per audit record, with the item ids of decisions.jsonl', () => {
    const decisions = detail.files[FILES.decisions] as { item_id: string; action: string }[];
    expect(cards.map((c) => c.itemId)).toEqual(decisions.map((d) => d.item_id));
    expect(cards.map((c) => (c.verdict === 'delivered' ? 'deliver' : 'block'))).toEqual(decisions.map((d) => d.action));
  });

  it('gives every blocked card a headline and at least one reason line', () => {
    for (const c of cards.filter((x) => x.verdict === 'blocked')) {
      expect(c.headline.length).toBeGreaterThan(0);
      expect(c.reasons.length).toBeGreaterThan(0);
      expect(c.withheld).toBe(true);
    }
  });

  it('shows three scores with rationales when the judge answered', () => {
    for (const c of cards.filter((x) => x.scores.length > 0)) {
      expect(c.scores.map((s) => s.dimension)).toEqual(['groundedness', 'client_focus', 'fiduciary_safety']);
      for (const s of c.scores) {
        expect(s.rationale.length).toBeGreaterThan(0);
        expect(s.passes).toBe(s.score >= thresholdOf(detail, models));
      }
    }
  });

  it('shows the excerpts the judge read for labelled answers, each with citation and official link', () => {
    for (const c of cards) {
      expect(c.labelled).toBe(true);
      expect(c.excerptsKind).toBe('judge_read');
      expect(c.excerpts.length).toBeGreaterThan(0);
      for (const e of c.excerpts) {
        expect(e.citation).toBeTruthy();
        expect(e.url).toMatch(/^https:\/\//);
      }
    }
  });

  it('never calls the advisor in eval, and shows the exact judge prompt from requests.jsonl', () => {
    const system = repoText('prompts/judge.system.md');
    for (const c of cards) {
      expect(c.prompts.advisor).toEqual({ state: 'not_called', calls: [] });
      expect(c.prompts.judge.state).toBe('recorded');
      for (const call of c.prompts.judge.calls) {
        expect(call.system).toBe(system);
        expect(call.turns[0].role).toBe('user');
        expect(call.turns[0].content).toContain(c.question);
      }
    }
  });

  it('keeps the raw rows of the item for "Show the record", requests excluded', () => {
    for (const c of cards) {
      const paths = c.record.map((r) => r.path);
      expect(paths).toContain(FILES.audit);
      expect(paths).toContain(FILES.decisions);
      expect(paths).not.toContain(FILES.judgeRequests);
      for (const r of c.record) expect(r.rows.length).toBeGreaterThan(0);
    }
  });

  it('replays the first blocked card with a hard-fail hit and three scores', () => {
    const pick = pickReplay(cards);
    const first = cards.find((c) => c.verdict === 'blocked' && c.hits.length > 0 && c.scores.length === 3);
    expect(pick).not.toBeNull();
    expect(pick?.itemId).toBe(first?.itemId); // T-FIN-007 in the 2026-12-16 example run
  });

  it('selects a card by item id, else the first card', () => {
    expect(selectCard(cards, cards[2].itemId)).toBe(cards[2]);
    expect(selectCard(cards, 'no-such-item')).toBe(cards[0]);
    expect(selectCard([], null)).toBeNull();
  });
});

describe('result cards from ask runs', () => {
  const asks = exportedRuns()
    .filter((r) => r.kind === 'ask')
    .map((r) => runDetail(r.id));

  // skipIf, not expect(length > 0): a later `make export` may hold no quoting or no pre-recording ask run.
  const quoting = asks.flatMap(cardsOf).filter((c) => c.excerptsKind === 'quoted');
  it.skipIf(quoting.length === 0)('quote the excerpts the answer quotes, every quote under its own excerpt', () => {
    for (const c of quoting) {
      const rec = c.record.find((r) => r.path === FILES.audit)!.rows[0] as AuditRecord;
      const quoted = rec.answer!.quotes.map((q) => q.text).sort();
      expect(c.excerpts.flatMap((e) => e.quotes).sort()).toEqual(quoted);
    }
  });

  it('say "not recorded" for runs made before prompts were recorded, never a reconstruction', () => {
    const old = asks.filter((d) => !Object.hasOwn(d.files, FILES.advisorRequests));
    for (const c of old.flatMap(cardsOf)) {
      expect(c.prompts.advisor).toEqual({ state: 'not_recorded', calls: [] });
      expect(c.prompts.judge).toEqual({ state: 'not_recorded', calls: [] });
    }
  });

  it('show the advisor and judge system prompts exactly as sent in new ask runs', () => {
    const recorded = asks.filter((d) => Object.hasOwn(d.files, FILES.advisorRequests));
    expect(recorded.length).toBeGreaterThan(0);
    const advisor = repoText('prompts/advisor.system.md');
    for (const c of recorded.flatMap(cardsOf)) {
      expect(c.prompts.advisor.state).toBe('recorded');
      for (const call of c.prompts.advisor.calls) expect(call.system).toBe(advisor);
    }
  });
});

describe('prompt states built from crafted files', () => {
  const base = exampleDetail();
  const item = (base.files[FILES.decisions] as { item_id: string }[])[0].item_id;
  const sys = { role: 'system', content: 'S' } as const;
  const user = { role: 'user', content: 'U' } as const;
  const row = (attempt: number, messages: RequestRow['messages']): RequestRow => ({
    item_id: item,
    messages,
    model: 'm',
    provider: 'ollama',
    attempt,
  });
  const crafted = (files: Record<string, unknown[]>, integrity: string[] = []): RunDetail => ({
    ...base,
    summary: { ...base.summary, kind: 'ask' },
    files: { ...base.files, ...files },
    integrity_failures: integrity,
  });
  const withoutRequests = Object.fromEntries(
    Object.entries(base.files).filter(([p]) => p !== FILES.judgeRequests && p !== FILES.advisorRequests),
  );

  it('a run with no requests file says "not recorded" for both agents', () => {
    const card = cardsOf({ ...crafted({}), files: withoutRequests })[0];
    expect(card.prompts.advisor).toEqual({ state: 'not_recorded', calls: [] });
    expect(card.prompts.judge).toEqual({ state: 'not_recorded', calls: [] });
  });

  it('a changed requests file is "changed", never shown', () => {
    const d = { ...crafted({}, [FILES.judgeRequests]), files: withoutRequests };
    expect(cardsOf(d)[0].prompts.judge).toEqual({ state: 'changed', calls: [] });
  });

  it('a JSON repair turn is the second call, with every turn after the system message', () => {
    const d = crafted({
      [FILES.judgeRequests]: [
        row(1, [sys, user]),
        row(2, [sys, user, { role: 'assistant', content: 'not json' }, { role: 'user', content: 'fix' }]),
      ],
    });
    const calls = cardsOf(d)[0].prompts.judge.calls;
    expect(calls.map((c) => c.attempt)).toEqual([1, 2]);
    expect(calls[1].system).toBe('S');
    expect(calls[1].turns.map((t) => t.role)).toEqual(['user', 'assistant', 'user']);
  });

  it('a recorded file with no row for the item means the model was not called for it', () => {
    const d = crafted({ [FILES.judgeRequests]: [] });
    expect(cardsOf(d)[0].prompts.judge).toEqual({ state: 'not_called', calls: [] });
  });

  it('a changed rules file keeps the excerpt ids and drops their citations', () => {
    const files = Object.fromEntries(Object.entries(base.files).filter(([p]) => p !== FILES.rules));
    const d = { ...crafted({}, [FILES.rules]), files };
    const card = cardsOf(d)[0];
    expect(card.excerpts.length).toBeGreaterThan(0);
    for (const e of card.excerpts) expect([e.id.length > 0, e.citation, e.url]).toEqual([true, null, null]);
  });
});
