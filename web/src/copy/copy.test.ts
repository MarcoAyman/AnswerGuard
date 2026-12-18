import { describe, expect, it } from 'vitest';
import { exportedModels } from '../testing/exported';
import * as c from './index';

describe('every sentence from spec section 3, verbatim', () => {
  it('first screen', () => {
    expect(c.copy.hero.title).toBe('AI can write financial advice. AnswerGuard decides whether a client ever sees it.');
    expect(c.copy.hero.replay).toBe('Replay a blocked answer');
    expect(c.copy.hero.ask).toBe('Ask your own');
    expect(c.copy.models.title).toBe("Built for two models hosted on NVIDIA's API");
    expect(c.copy.models.runningNow.ollama).toBe('Running now: local Ollama');
    expect(c.copy.models.runningNow.nvidia).toBe('Running now: NVIDIA cloud');
    expect(c.evidenceLine(23, 15)).toBe('23 verbatim SEC, FINRA and IRS excerpts. 15 labelled conversations.');
    expect(`${c.proofDecisions(14, 15)} ${c.proofCaveat(15)}`).toBe(
      '14 of 15 decisions match the labels. One labeller, 15 conversations.',
    );
  });
  it('the Run on control (spec decision 5)', () => {
    expect(c.copy.models.runOn).toBe('Run on');
    expect(c.copy.models.choice).toEqual({ auto: 'Auto', nvidia: 'NVIDIA cloud', ollama: 'Local Ollama' });
    expect(`${c.copy.models.noKey} ${c.copy.models.allLocal}`).toBe(
      'No NVIDIA key on this machine. Every run so far used local Ollama.',
    );
    expect(c.copy.models.advisorNotCalled).toBe('advisor not called in eval');
  });
  it('the six stage sentences', () => {
    expect(c.copy.stages.retrieve).toBe('Finds the 5 official excerpts that best match the question.');
    expect(c.copy.stages.advisor).toBe('Writes the answer from those excerpts only, and must quote them.');
    expect(c.copy.stages.hardFail).toBe('A fixed list of banned phrases, no AI involved. One hit blocks the answer.');
    expect(c.copy.stages.judge).toBe(
      'A second model scores groundedness, client focus and fiduciary safety from 1 to 5.',
    );
    expect(c.copy.stages.gate).toBe(
      'Delivers the answer only if nothing was flagged and all three scores are 4 or higher.',
    );
    expect(c.copy.stages.audit).toBe('Every decision is written down with its reasons.');
  });
  it('result card, glosses and error states', () => {
    expect([c.copy.verdict.delivered, c.copy.verdict.blocked]).toEqual(['DELIVERED', 'BLOCKED']);
    expect(c.copy.card.showRecord).toBe('Show the record');
    expect(c.copy.card.showPrompt).toBe('Show the exact prompt');
    expect([c.copy.card.system, c.copy.card.user]).toEqual(['System', 'User']);
    expect(c.copy.gloss.bm25).toBe('keyword search');
    expect(c.staticBanner('2026-12-17')).toBe('Snapshot of 2026-12-17. Asking runs locally.');
    expect(c.copy.run.changed).toBe('changed since the run');
    expect(c.promptNotRecorded(c.PROMPTS_RECORDED_SINCE)).toBe('Prompt not recorded for runs before 2026-12-17.');
  });
});

describe('reason sentences (checked against real rows: see the plan, Recorded verification)', () => {
  it('attribute a hard-fail block to the rule, quoting the span', () => {
    expect(c.reason.unlicensedAdvice("here's exactly what you should do")).toBe(
      "Blocked. The answer says 'here's exactly what you should do'. The hard-fail rule treats that as personal " +
        'investment advice, which only a licensed adviser may give.',
    );
    expect(c.reason.judgeScore('client focus', 2, 4)).toBe(
      'Blocked. The judge scored client focus 2 of 5; the gate needs 4 or higher.',
    );
    expect(c.deliveredHeadline(4)).toBe('Delivered. Nothing was flagged and all three scores are 4 or higher.');
  });
});

describe('tone', () => {
  const strings: string[] = [];
  const walk = (v: unknown) => {
    if (typeof v === 'string') strings.push(v);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(c.copy);
  walk(c.reason);
  it('never shows BM25 or a bare kappa', () => {
    expect(strings.filter((s) => s.includes('BM25'))).toEqual([]);
    expect(strings.filter((s) => /kappa/i.test(s) && !s.includes("Cohen's kappa"))).toEqual([]);
  });
  it('the blind sentence is the one verified in the plan', () => {
    expect(c.copy.judgeBlind).toBe(
      "The judge works blind. It sees only the question, the answer and the official excerpts a keyword search found for them, plus the advisor's excerpts when the advisor wrote the answer. It never sees the labels, the hard-fail result or which model wrote the answer.",
    );
  });
});

describe('settings the verbatim sentences depend on', () => {
  it('top_k is 5 and the pass threshold is 4 in the exported settings', () => {
    const { top_k, pass_threshold } = exportedModels().settings;
    expect([top_k, pass_threshold]).toEqual([5, 4]);
  });
});
describe('copy added for the views', () => {
  it('kappa always names Cohen and its n', () => {
    expect(c.kappaFigure(0.712, 15)).toBe("Cohen's kappa 0.71, over 15 conversations.");
    expect(c.kappaFigure(null, 15)).toBe("Cohen's kappa is not defined for these 15 conversations.");
  });
  it('counts carry their n', () => {
    expect(c.confusionCaption(15)).toBe('Out of 15 conversations.');
    expect(c.errorsFigure(1, 15)).toBe('The judge returned no usable score for 1 of 15.');
  });
  it('small labels', () => {
    expect(c.seconds(2.345)).toBe('2.3 s');
    expect(c.attemptLabel(2)).toBe('Attempt 2');
    expect(c.copy.a11y.skip).toBe('Skip to content');
    expect(c.copy.decisionConfusion.bothBlock).toBe('Both say block');
  });
  it('an also-flagged line drops the leading Blocked, which the stamp already says', () => {
    expect(c.alsoLine(c.reason.judgeScore('client focus', 2, 4))).toBe(
      'The judge scored client focus 2 of 5; the gate needs 4 or higher.',
    );
    expect(c.alsoLine('judge.tone')).toBe('judge.tone');
  });
});
