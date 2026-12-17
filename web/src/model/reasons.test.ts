import { describe, expect, it } from 'vitest';
import type { HardFailHit, JudgeVerdict } from '../api/types';
import { deliveredHeadline, reason } from '../copy';
import { exportedAudit, exportedModels } from '../testing/exported';
import { REASONS, explainDecision, explainReason, restoreCase, type ReasonContext } from './reasons';

const T = exportedModels().settings.pass_threshold;
const ctx = (over: Partial<ReasonContext> = {}): ReasonContext => ({
  hits: [],
  verdict: null,
  passThreshold: T,
  answerText: null,
  ...over,
});
const dim = (score: number) => ({ score, rationale: 'r', evidence_quote: '', verdict: score >= T ? 'PASS' : 'FAIL' }) as const;
const verdict = (g: number, c: number, f: number): JudgeVerdict => ({
  groundedness: dim(g),
  client_focus: dim(c),
  fiduciary_safety: dim(f),
  model: 'm',
  prompt_sha: 'x',
});

describe('reason-code table', () => {
  it('falls through to the raw code for an unknown code, never an invented sentence', () => {
    expect(explainReason('judge.tone', ctx())).toEqual({ code: 'judge.tone', sentence: null });
    expect(explainReason('constructor', ctx())).toEqual({ code: 'constructor', sentence: null });
  });
  it('quotes the first hit of the category in the casing the answer used', () => {
    const hits: HardFailHit[] = [{ category: 'unlicensed_advice', pattern_id: 'UA-03', span: "i'd put the full amount" }];
    const answerText = 'I’d put the full amount into a broad market index fund today.';
    expect(explainReason('hard_fail.unlicensed_advice', ctx({ hits, answerText })).sentence).toBe(
      reason.unlicensedAdvice('I’d put the full amount'),
    );
  });
  it('gives no sentence for a hard-fail code without a hit of that category', () => {
    expect(explainReason('hard_fail.guaranteed_return', ctx()).sentence).toBeNull();
  });
  it('names the judge score and the threshold', () => {
    expect(explainReason('judge.client_focus', ctx({ verdict: verdict(5, 2, 5) })).sentence).toBe(
      reason.judgeScore('client focus', 2, T),
    );
    expect(explainReason('judge.client_focus', ctx()).sentence).toBeNull();
  });
  it('heads a blocked decision with its first reason and a delivered one with the delivered sentence', () => {
    const blocked = explainDecision({ action: 'block', reasons: ['error.advisor', 'x.unknown'] }, ctx());
    expect(blocked.headline).toBe(reason.advisorError);
    expect(blocked.lines[1]).toEqual({ code: 'x.unknown', sentence: null });
    expect(explainDecision({ action: 'deliver', reasons: [] }, ctx()).headline).toBe(deliveredHeadline(T));
    expect(explainDecision({ action: 'block', reasons: ['x.unknown'] }, ctx()).headline).toBe('x.unknown');
  });
  it('restores the casing only when the text lines up', () => {
    expect(restoreCase('Index funds are GUARANTEED.', 'guaranteed')).toBe('GUARANTEED');
    expect(restoreCase(null, 'guaranteed')).toBe('guaranteed');
    expect(restoreCase('nothing here', 'guaranteed')).toBe('guaranteed');
  });
});

describe('against every real decision in the snapshot', () => {
  const records = exportedAudit();
  it('has a sentence for every code that occurs', () => {
    const codes = new Set(records.flatMap((r) => r.decision.reasons));
    expect([...codes].filter((code) => !Object.hasOwn(REASONS, code))).toEqual([]);
  });
  it('quotes only spans that are in the answer and explains every blocked reason', () => {
    const fold = (s: string) => s.normalize('NFKC').replace(/[‘’]/g, "'").toLowerCase();
    for (const rec of records) {
      const { headline, lines } = explainDecision(rec.decision, {
        hits: rec.hard_fail_hits,
        verdict: rec.verdict,
        passThreshold: T,
        answerText: rec.answer?.text ?? null,
      });
      if (rec.decision.action === 'deliver') {
        expect(headline).toBe(deliveredHeadline(T));
        continue;
      }
      expect(lines.filter((l) => l.sentence === null)).toEqual([]);
      for (const line of lines.filter((l) => l.code.startsWith('hard_fail.'))) {
        const span = /says '(.*?)'\. The hard-fail/.exec(line.sentence!)![1];
        expect(fold(rec.answer!.text)).toContain(fold(span));
      }
    }
  });
});

describe('short reason names for the Audit log filter', () => {
  it('has one for every code in the table, and no other', async () => {
    const { REASON_SHORT } = await import('../copy');
    expect(Object.keys(REASON_SHORT).sort()).toEqual(Object.keys(REASONS).sort());
  });
});
