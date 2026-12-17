/** Result cards (spec section 3, "Result card order"): one per item of a run, holding what the card shows in its
 * order: verdict stamp, one-sentence reason, three scores with rationales, excerpts with citation and link, the
 * answer (withheld when blocked), and the raw rows and exact prompts behind two toggles. Built from the run's own
 * files only. A run has cards once stage 5 wrote audit.jsonl; a run that stopped earlier has none. */

import {
  DIMENSIONS,
  FILES,
  fileRows,
  type AuditRecord,
  type DecisionRow,
  type Dimension,
  type HardFailHit,
  type Message,
  type ModelsBody,
  type RequestRow,
  type Rule,
  type RunDetail,
  type RunKind,
  type Verdict,
} from '../api/types';
import { DIMENSION_LABEL } from '../copy';
import { explainDecision, type ReasonLine } from './reasons';

export interface ScoreLine {
  dimension: Dimension;
  label: string;
  score: number;
  verdict: Verdict;
  passes: boolean;
  rationale: string;
  evidenceQuote: string;
}

export interface ExcerptLine {
  id: string;
  /** null when the run's rules.jsonl has no such id or failed its integrity check: the id is shown alone. */
  citation: string | null;
  title: string | null;
  url: string | null;
  sourceBody: Rule['source_body'] | null;
  /** The answer's quotes from this excerpt ('quoted' cards); empty for the excerpts the judge read. */
  quotes: string[];
}

export type PromptState = 'recorded' | 'not_recorded' | 'changed' | 'not_called';

export interface PromptCall {
  attempt: number;
  model: string;
  provider: string;
  system: string;
  /** Every message after the system message, in order: user, then (repair turn) assistant and user. */
  turns: Message[];
}

export interface PromptSet {
  state: PromptState;
  calls: PromptCall[];
}

export interface RawRows {
  path: string;
  rows: unknown[];
}

export interface ResultCard {
  runId: string;
  kind: RunKind;
  itemId: string;
  question: string;
  verdict: 'delivered' | 'blocked';
  headline: string;
  reasons: ReasonLine[];
  hits: HardFailHit[];
  scores: ScoreLine[];
  excerptsKind: 'quoted' | 'judge_read';
  excerpts: ExcerptLine[];
  answerText: string | null;
  labelled: boolean;
  refusal: boolean;
  withheld: boolean;
  error: string | null;
  provider: string;
  models: Record<string, string>;
  prompts: { advisor: PromptSet; judge: PromptSet };
  record: RawRows[];
}

/** The gate's threshold for this run: the one its metrics recorded (eval), else the current setting. */
export const thresholdOf = (detail: RunDetail, models: ModelsBody): number =>
  detail.metrics?.pass_threshold ?? models.settings.pass_threshold;

const RECORD_FILES = [FILES.retrieval, FILES.answers, FILES.hardFail, FILES.verdicts, FILES.decisions] as const;

function toCall(row: RequestRow): PromptCall {
  return {
    attempt: row.attempt,
    model: row.model,
    provider: row.provider,
    system: row.messages
      .filter((m) => m.role === 'system')
      .map((m) => m.content)
      .join('\n\n'),
    turns: row.messages.filter((m) => m.role !== 'system'),
  };
}

function promptSet(detail: RunDetail, agent: 'advisor' | 'judge', itemId: string): PromptSet {
  if (agent === 'advisor' && detail.summary.kind === 'eval') return { state: 'not_called', calls: [] };
  const path = agent === 'advisor' ? FILES.advisorRequests : FILES.judgeRequests;
  if (detail.integrity_failures.includes(path)) return { state: 'changed', calls: [] };
  const rows = fileRows<RequestRow>(detail, path);
  if (rows === null) return { state: 'not_recorded', calls: [] };
  const calls = rows.filter((r) => r.item_id === itemId).map(toCall);
  return { state: calls.length > 0 ? 'recorded' : 'not_called', calls };
}

function excerptLines(rec: AuditRecord, rules: Map<string, Rule>): Pick<ResultCard, 'excerptsKind' | 'excerpts'> {
  const quotes = rec.answer?.quotes ?? [];
  const line = (id: string): ExcerptLine => {
    const rule = rules.get(id);
    return {
      id,
      citation: rule?.citation ?? null,
      title: rule?.title ?? null,
      url: rule?.url ?? null,
      sourceBody: rule?.source_body ?? null,
      quotes: quotes.filter((q) => q.rule_id === id).map((q) => q.text),
    };
  };
  if (quotes.length === 0) return { excerptsKind: 'judge_read', excerpts: rec.judge_evidence_ids.map(line) };
  const ids = [...new Set([...(rec.answer?.cited_rule_ids ?? []), ...quotes.map((q) => q.rule_id)])];
  return { excerptsKind: 'quoted', excerpts: ids.map(line) };
}

function scoreLines(rec: AuditRecord, passThreshold: number): ScoreLine[] {
  const verdict = rec.verdict;
  if (!verdict) return [];
  return DIMENSIONS.map((d) => ({
    dimension: d,
    label: DIMENSION_LABEL[d],
    score: verdict[d].score,
    verdict: verdict[d].verdict,
    passes: verdict[d].score >= passThreshold,
    rationale: verdict[d].rationale,
    evidenceQuote: verdict[d].evidence_quote,
  }));
}

function recordRows(detail: RunDetail, itemId: string, rec: AuditRecord): RawRows[] {
  const rows: RawRows[] = [];
  for (const path of RECORD_FILES) {
    const mine = (fileRows<{ item_id?: string }>(detail, path) ?? []).filter((r) => r.item_id === itemId);
    if (mine.length > 0) rows.push({ path, rows: mine });
  }
  rows.push({ path: FILES.audit, rows: [rec] });
  return rows;
}

export function resultCards(detail: RunDetail, passThreshold: number): ResultCard[] {
  const audit = fileRows<AuditRecord>(detail, FILES.audit) ?? [];
  const decisions = fileRows<DecisionRow>(detail, FILES.decisions) ?? [];
  const rules = new Map((fileRows<Rule>(detail, FILES.rules) ?? []).map((r) => [r.id, r]));
  return audit.map((rec, i) => {
    // stage 5 writes decisions.jsonl and audit.jsonl in the same item order
    const itemId = decisions[i]?.item_id ?? rec.conversation_id ?? `item-${i + 1}`;
    const answerText = rec.answer?.text ?? null;
    const { headline, lines } = explainDecision(rec.decision, {
      hits: rec.hard_fail_hits,
      verdict: rec.verdict,
      passThreshold,
      answerText,
    });
    const blocked = rec.decision.action === 'block';
    return {
      runId: detail.summary.id,
      kind: detail.summary.kind,
      itemId,
      question: rec.question,
      verdict: blocked ? 'blocked' : 'delivered',
      headline,
      reasons: lines,
      hits: rec.hard_fail_hits,
      scores: scoreLines(rec, passThreshold),
      ...excerptLines(rec, rules),
      answerText,
      labelled: rec.answer?.source === 'labelled',
      refusal: rec.answer?.out_of_scope ?? false,
      withheld: blocked,
      error: rec.error,
      provider: rec.provider,
      models: rec.models,
      prompts: { advisor: promptSet(detail, 'advisor', itemId), judge: promptSet(detail, 'judge', itemId) },
      record: recordRows(detail, itemId, rec),
    };
  });
}

/** "Replay a blocked answer" (spec section 5, Export): a blocked card that shows every station at work (a hit on
 * the comb and three scores on the dials), else any blocked card with scores, else any blocked card. */
export function pickReplay(cards: ResultCard[]): ResultCard | null {
  const blocked = cards.filter((c) => c.verdict === 'blocked');
  return (
    blocked.find((c) => c.hits.length > 0 && c.scores.length === 3) ??
    blocked.find((c) => c.scores.length === 3) ??
    blocked[0] ??
    null
  );
}

/** The card a route names, else the run's first card (a one-question run has exactly one). */
export const selectCard = (cards: ResultCard[], itemId: string | null): ResultCard | null =>
  cards.find((c) => c.itemId === itemId) ?? cards[0] ?? null;
