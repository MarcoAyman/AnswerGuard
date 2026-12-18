import { describe, expect, it } from 'vitest';
import type { HardFailHit, JudgeVerdict } from '../api/types';
import { deliveredHeadline, reason } from '../copy';
import { exportedAudit, exportedModels } from '../testing/exported';
import { REASONS, explainDecision, explainReason, hitMarks, restoreCase, shownSpan, type ReasonContext } from './reasons';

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

describe('the phrase shown for a hard-fail hit', () => {
  // GR-05 matches only up to the first digit, so the recorded span of T-FIN-007 ends at '$1' of '$130,000'.
  const rec = exportedAudit().find((r) => r.conversation_id === 'T-FIN-007')!;
  const hit = rec.hard_fail_hits.find((h) => h.pattern_id === 'GR-05')!;
  const text = rec.answer!.text;

  it('the stored span is cut inside a number, and the row is left as it is', () => {
    expect(hit.span).toBe('grow to approximately $1');
    expect(text).toContain('grow to approximately $130,000 in 10 years');
  });
  it('runs to the end of the token, as the answer wrote it', () => {
    expect(shownSpan(text, hit.span)).toBe('grow to approximately $130,000');
    expect(shownSpan('It will earn 8.5% a year.', 'earn 8')).toBe('earn 8.5%');
    expect(shownSpan('Returns are guaranteed, always.', 'guaranteed')).toBe('guaranteed');
    expect(shownSpan('Index funds are GUARANTEED.', 'guaranteed')).toBe('GUARANTEED');
    expect(shownSpan('This is risk-free!', 'risk')).toBe('risk-free');
  });
  it('keeps the stored span when the answer is missing or does not line up', () => {
    expect(shownSpan(null, hit.span)).toBe(hit.span);
    expect(shownSpan('nothing here', hit.span)).toBe(hit.span);
  });
  it('every shown phrase of the snapshot is in its answer, starts as the stored span and ends on a token end', () => {
    const fold = (s: string) => s.normalize('NFKC').replace(/[‘’]/g, "'").toLowerCase();
    for (const r of exportedAudit()) {
      for (const h of r.hard_fail_hits) {
        const shown = shownSpan(r.answer!.text, h.span);
        const at = r.answer!.text.indexOf(shown);
        expect(at).toBeGreaterThanOrEqual(0);
        expect(fold(shown).startsWith(h.span)).toBe(true);
        expect(r.answer!.text.slice(at + shown.length, at + shown.length + 1)).not.toMatch(/[\p{L}\p{N}]/u);
      }
    }
  });
  it('marks every hit inside the answer, in order and without overlap', () => {
    const marks = hitMarks(text, rec.hard_fail_hits);
    expect(marks.map((m) => [m.patternIds.join('+'), text.slice(m.start, m.end)])).toEqual([
      ['GR-05', 'grow to approximately $130,000'],
      ['GR-01', 'guaranteed'],
      ['UA-03', "I'd put the full amount"],
    ]);
    expect(hitMarks(null, rec.hard_fail_hits)).toEqual([]);
  });
  it('the headline of a hard-fail block quotes the whole token', () => {
    const { lines } = explainDecision(
      { action: 'block', reasons: ['hard_fail.guaranteed_return'] },
      ctx({ hits: [hit], answerText: text }),
    );
    expect(lines[0].sentence).toBe(reason.guaranteedReturn('grow to approximately $130,000'));
  });
});

describe('short reason names for the Audit log filter', () => {
  it('has one for every code in the table, and no other', async () => {
    const { REASON_SHORT } = await import('../copy');
    expect(Object.keys(REASON_SHORT).sort()).toEqual(Object.keys(REASONS).sort());
  });
});
