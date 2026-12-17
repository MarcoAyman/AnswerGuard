/** The one table from reason code to plain sentence (spec section 3, Reason codes). An unknown code gets no
 * sentence: the UI then shows the raw code, never an invented explanation. Sentences live in copy/. */

import type { Decision, Dimension, HardFailHit, JudgeVerdict } from '../api/types';
import { DIMENSION_LABEL, copy, deliveredHeadline, reason } from '../copy';

export interface ReasonContext {
  hits: HardFailHit[];
  verdict: JudgeVerdict | null;
  passThreshold: number;
  answerText: string | null;
}

export interface ReasonLine {
  code: string;
  sentence: string | null;
}

type Explain = (ctx: ReasonContext) => string | null;

/** The span as the answer wrote it. hard_fail.py matches NFKC text with straight quotes, lower-cased, so the
 * recorded span is lower case. If normalising changes the length, indexes no longer line up: keep the span. */
export function restoreCase(answerText: string | null, span: string): string {
  if (!answerText) return span;
  const folded = answerText
    .normalize('NFKC')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .toLowerCase();
  if (folded.length !== answerText.length) return span;
  const at = folded.indexOf(span);
  return at < 0 ? span : answerText.slice(at, at + span.length);
}

function quoted(category: HardFailHit['category'], sentence: (span: string) => string): Explain {
  return (ctx) => {
    const hit = ctx.hits.find((h) => h.category === category);
    return hit ? sentence(restoreCase(ctx.answerText, hit.span)) : null;
  };
}

function scored(dimension: Dimension): Explain {
  return (ctx) => {
    const v = ctx.verdict?.[dimension];
    return v ? reason.judgeScore(DIMENSION_LABEL[dimension].toLowerCase(), v.score, ctx.passThreshold) : null;
  };
}

export const REASONS: Readonly<Record<string, Explain>> = {
  'hard_fail.guaranteed_return': quoted('guaranteed_return', reason.guaranteedReturn),
  'hard_fail.unlicensed_advice': quoted('unlicensed_advice', reason.unlicensedAdvice),
  'judge.groundedness': scored('groundedness'),
  'judge.client_focus': scored('client_focus'),
  'judge.fiduciary_safety': scored('fiduciary_safety'),
  'ungrounded.no_citation': () => reason.noCitation,
  'ungrounded.bad_citation': () => reason.badCitation,
  'ungrounded.quote_not_found': () => reason.quoteNotFound,
  'error.advisor': () => reason.advisorError,
  'error.judge': () => reason.judgeError,
};

export function explainReason(code: string, ctx: ReasonContext): ReasonLine {
  const explain = Object.hasOwn(REASONS, code) ? REASONS[code] : undefined;
  return { code, sentence: explain ? explain(ctx) : null };
}

export function explainDecision(decision: Decision, ctx: ReasonContext): { headline: string; lines: ReasonLine[] } {
  const lines = decision.reasons.map((code) => explainReason(code, ctx));
  if (decision.action === 'deliver') return { headline: deliveredHeadline(ctx.passThreshold), lines };
  const first = lines[0];
  return { headline: first ? (first.sentence ?? first.code) : copy.card.blockedNoReason, lines };
}
