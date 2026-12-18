import { describe, expect, it } from 'vitest';
import type { RunDetail } from '../api/types';
import { exportedAudit, exportedModels, exportedRuns, runDetail } from '../testing/exported';
import { REASON_SHORT } from '../copy';
import { NO_FILTER, auditHref, auditRuns, filterAudit, newestFirst, reasonCodes, reasonOption } from './audit';
import { resultCards, selectCard, thresholdOf } from './cards';
import { REASONS } from './reasons';
import { parseRoute } from './route';

const records = exportedAudit();

describe('audit filters', () => {
  it('split every record into deliver or block', () => {
    const block = filterAudit(records, { ...NO_FILTER, decision: 'block' });
    const deliver = filterAudit(records, { ...NO_FILTER, decision: 'deliver' });
    expect(filterAudit(records, NO_FILTER)).toHaveLength(records.length);
    expect(block.every((r) => r.decision.action === 'block')).toBe(true);
    expect(block.length + deliver.length).toBe(records.length);
  });
  it('find every record carrying a reason code', () => {
    for (const code of reasonCodes(records)) {
      const hits = filterAudit(records, { ...NO_FILTER, reason: code });
      expect(hits.length).toBeGreaterThan(0);
      expect(hits.every((r) => r.decision.reasons.includes(code))).toBe(true);
    }
  });
  it('keep one run', () => {
    const run = auditRuns(records)[0];
    expect(filterAudit(records, { ...NO_FILTER, runId: run }).every((r) => r.run_id === run)).toBe(true);
  });
  it('names every known reason code in plain words, and leaves an unknown code as it is', () => {
    expect(Object.keys(REASON_SHORT).sort()).toEqual(Object.keys(REASONS).sort());
    expect(reasonOption('judge.client_focus')).toBe('Client focus score too low · judge.client_focus');
    expect(reasonOption('judge.tone')).toBe('judge.tone');
  });
  it('list newest first', () => {
    const ts = newestFirst(records).map((r) => r.ts);
    expect(ts).toEqual([...ts].sort().reverse());
  });
});

describe('drill-down', () => {
  const ids = new Set(exportedRuns().map((r) => r.id));
  const details = new Map<string, RunDetail>();
  const detailOf = (id: string): RunDetail => {
    if (!details.has(id)) details.set(id, runDetail(id));
    return details.get(id)!;
  };

  it('every record opens the card of its own question in a run of the snapshot', () => {
    for (const rec of records) {
      const route = parseRoute(auditHref(rec));
      expect(route.view).toBe('live');
      expect(ids.has(route.runId!)).toBe(true);
      const d = detailOf(route.runId!);
      const card = selectCard(resultCards(d, thresholdOf(d, exportedModels())), route.itemId);
      expect(card?.question).toBe(rec.question);
    }
  });
});
