import { describe, expect, it } from 'vitest';
import { DIMENSIONS } from '../api/types';
import { copy } from '../copy';
import { exampleDetail } from '../testing/exported';
import { confusionCells, labelRows } from './scorecard';

describe('the label table of the example eval run', () => {
  const detail = exampleDetail();
  const m = detail.metrics!;
  const rows = labelRows(detail);

  it('has one row per labelled conversation', () => {
    expect(rows).toHaveLength(m.n);
  });
  it('reproduces the decision agreement in metrics.json', () => {
    const compared = rows.filter((r) => r.decisionAgrees !== null);
    expect([compared.filter((r) => r.decisionAgrees).length, compared.length]).toEqual([
      m.decision.agree,
      m.decision.compared,
    ]);
  });
  it("reproduces each dimension's agreement in metrics.json", () => {
    for (const d of DIMENSIONS) {
      const cells = rows.map((r) => r.cells.find((c) => c.dimension === d)!).filter((c) => c.agrees !== null);
      expect([cells.filter((c) => c.agrees).length, cells.length]).toEqual([
        m.dimensions[d].agree,
        m.dimensions[d].compared,
      ]);
    }
  });
});

describe('confusion cells', () => {
  it('name each cell in plain words and keep its count', () => {
    expect(confusionCells({ tp: 5, fp: 1, fn: 2, tn: 7 }, 'dimension').map((c) => [c.label, c.count])).toEqual([
      [copy.scorecard.confusion.bothFail, 5],
      [copy.scorecard.confusion.judgeOnly, 1],
      [copy.scorecard.confusion.labelOnly, 2],
      [copy.scorecard.confusion.bothPass, 7],
    ]);
    expect(confusionCells({ tp: 1, fp: 0, fn: 0, tn: 0 }, 'decision')[0].label).toBe(copy.decisionConfusion.bothBlock);
  });
  it('add up to the n compared', () => {
    const m = exampleDetail().metrics!;
    expect(confusionCells(m.decision.confusion, 'decision').reduce((s, c) => s + c.count, 0)).toBe(m.decision.compared);
  });
});
