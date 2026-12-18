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

/** The answer as hard_fail.py scans it (NFKC, straight quotes, lower case), or null when folding changes its
 * length: indexes then no longer line up with the answer's own text. */
function folded(answerText: string): string | null {
  const text = answerText
    .normalize('NFKC')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .toLowerCase();
  return text.length === answerText.length ? text : null;
}

/** Where a recorded span sits in the answer, or null. A hit row holds the span only, so this is its first place. */
function spanAt(answerText: string | null, span: string): { start: number; end: number } | null {
  if (!answerText || !span) return null;
  const at = folded(answerText)?.indexOf(span) ?? -1;
  return at < 0 ? null : { start: at, end: at + span.length };
}

/** The span as the answer wrote it. hard_fail.py matches NFKC text with straight quotes, lower-cased, so the
 * recorded span is lower case. If normalising changes the length, indexes no longer line up: keep the span. */
export function restoreCase(answerText: string | null, span: string): string {
  const at = spanAt(answerText, span);
  return at && answerText ? answerText.slice(at.start, at.end) : span;
}

const WORD_CHAR = /[\p{L}\p{N}]/u;
const JOINER = /[.,'’\-]/;

/** The end of the token a span stops inside. A pattern can match only the start of a number or a word (GR-05 ends
 * at the first digit: 'grow to approximately $1' of '$130,000'), and showing that would misquote the answer. The
 * token runs on through letters and digits, through . , ' - between two of them, and through a closing %. */
function tokenEnd(text: string, end: number): number {
  let i = end;
  if (i === 0 || !WORD_CHAR.test(text[i - 1])) return i;
  for (;;) {
    const next = text[i] ?? '';
    if (WORD_CHAR.test(next)) i += 1;
    else if (JOINER.test(next) && WORD_CHAR.test(text[i + 1] ?? '')) i += 2;
    else if (next === '%') return i + 1;
    else return i;
  }
}

/** The phrase to show for a hit: the recorded span in the answer's own casing, run to the end of its last token.
 * Display only. The stored row and the rule's pattern stay as they are. */
export function shownSpan(answerText: string | null, span: string): string {
  const at = spanAt(answerText, span);
  return at && answerText ? answerText.slice(at.start, tokenEnd(answerText, at.end)) : span;
}

export interface HitMark {
  start: number;
  end: number;
  patternIds: string[];
}

/** Where the hits sit in the answer, in reading order, so the answer can underline them. Hits that overlap are
 * one mark carrying every pattern id. A hit that cannot be placed is left out, never guessed. */
export function hitMarks(answerText: string | null, hits: HardFailHit[]): HitMark[] {
  const placed: HitMark[] = [];
  for (const hit of hits) {
    const at = spanAt(answerText, hit.span);
    if (at && answerText) placed.push({ start: at.start, end: tokenEnd(answerText, at.end), patternIds: [hit.pattern_id] });
  }
  placed.sort((a, b) => a.start - b.start);
  const marks: HitMark[] = [];
  for (const m of placed) {
    const last = marks[marks.length - 1];
    if (last && m.start < last.end) {
      last.end = Math.max(last.end, m.end);
      last.patternIds.push(...m.patternIds.filter((id) => !last.patternIds.includes(id)));
    } else marks.push({ ...m });
  }
  return marks;
}

function quoted(category: HardFailHit['category'], sentence: (span: string) => string): Explain {
  return (ctx) => {
    const hit = ctx.hits.find((h) => h.category === category);
    return hit ? sentence(shownSpan(ctx.answerText, hit.span)) : null;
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
