import { describe, expect, it } from 'vitest';
import type { RunSummary } from '../api/types';
import { allQuestionsTitle, copy, evalTitle, outcomeLine } from '../copy';
import { exampleDetail, exportedRuns } from '../testing/exported';
import { day, exampleRun, failingStep, latestEval, runOutcome, runTitle, stageTimeline } from './runs';

describe('stage timeline', () => {
  const steps = stageTimeline(exampleDetail());
  it('has the 7 eval stages with titles and sentences', () => {
    expect(steps.map((s) => s.name)).toEqual(['load', 'retrieve', 'advise', 'hard_fail', 'judge', 'decide', 'evaluate']);
    expect(steps.map((s) => s.title)).toEqual(['Load', 'Retrieve', 'Advisor', 'Hard-fail rule', 'Judge', 'Gate', 'Evaluate']);
    expect(steps[2].sentences).toEqual([copy.stages.advisorEval]);
    expect(steps[5].sentences).toEqual([copy.stages.gate, copy.stages.audit]);
    expect(steps.every((s) => s.status === 'done' && s.durationS !== null)).toBe(true);
    expect(failingStep(steps)).toBeNull();
  });
  it('finds the failing stage of a failed run', () => {
    const d = structuredClone(exampleDetail());
    d.stages[4].status = 'failed';
    d.stages[5].status = 'pending';
    expect(failingStep(stageTimeline(d))?.name).toBe('judge');
  });
});

describe('run list helpers', () => {
  const base = { status: 'done', is_example: false, n_items: 1, n_blocked: 1, n_delivered: 0, question: 'Q?' };
  const row = (over: Partial<RunSummary>) => ({ ...base, ...over }) as RunSummary;
  it('picks the latest finished eval and the example from the snapshot', () => {
    const runs = exportedRuns();
    expect(latestEval(runs)?.kind).toBe('eval');
    expect(exampleRun(runs)?.is_example).toBe(true);
  });
  it('titles runs plainly', () => {
    expect(runTitle(row({ kind: 'eval', n_items: 15 }))).toBe(evalTitle(15));
    expect(runTitle(row({ kind: 'ask', question: 'IRA limit?' }))).toBe('IRA limit?');
    expect(runTitle(row({ kind: 'ask', question: null, n_items: 15 }))).toBe(allQuestionsTitle(15));
    expect(runTitle(row({ kind: 'eval', n_items: null }))).toBe(copy.run.evalUntitled);
  });
  it('states the outcome with its n, or nothing before the gate ran', () => {
    expect(runOutcome(row({ kind: 'ask' }))).toBe(outcomeLine(1, 0, 1));
    expect(runOutcome(row({ kind: 'ask', n_blocked: null }))).toBeNull();
  });
  it('shows the day of a timestamp', () => {
    expect(day('2026-12-16T12:37:53.571712Z')).toBe('2026-12-16');
    expect(day(null)).toBe('');
  });
});
