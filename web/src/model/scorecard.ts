/** The Judge scorecard's table and confusion grids, compared the way metrics.py compares them: a dimension agrees
 * when the judge's verdict equals the label; the decision agrees when "block" equals "any label is FAIL"; a judge
 * error (no verdict, or an error.* reason) agrees with nothing and is left out of the count. FAIL and block are
 * the positive class: tp = both say FAIL, fp = only the judge (or gate), fn = only the label. */

import {
  DIMENSIONS,
  FILES,
  fileRows,
  type AuditRecord,
  type Confusion,
  type Conversation,
  type Dimension,
  type RunDetail,
  type Verdict,
} from '../api/types';
import { copy } from '../copy';

export interface LabelCell {
  dimension: Dimension;
  gold: Verdict;
  judge: Verdict | null;
  score: number | null;
  agrees: boolean | null;
}

export interface LabelRow {
  conversationId: string;
  cells: LabelCell[];
  goldDecision: 'deliver' | 'block';
  decision: 'deliver' | 'block';
  decisionAgrees: boolean | null;
}

export function labelRows(detail: RunDetail): LabelRow[] {
  const gold = new Map((fileRows<Conversation>(detail, FILES.labelled) ?? []).map((c) => [c.id, c.gold]));
  const rows: LabelRow[] = [];
  for (const rec of fileRows<AuditRecord>(detail, FILES.audit) ?? []) {
    const labels = rec.conversation_id ? gold.get(rec.conversation_id) : undefined;
    if (!rec.conversation_id || !labels) continue;
    const cells = DIMENSIONS.map((d) => {
      const v = rec.verdict?.[d] ?? null;
      return { dimension: d, gold: labels[d], judge: v?.verdict ?? null, score: v?.score ?? null, agrees: v ? v.verdict === labels[d] : null };
    });
    const goldDecision = DIMENSIONS.some((d) => labels[d] === 'FAIL') ? 'block' : 'deliver';
    const errored = rec.decision.reasons.some((r) => r.startsWith('error.'));
    rows.push({
      conversationId: rec.conversation_id,
      cells,
      goldDecision,
      decision: rec.decision.action,
      decisionAgrees: errored ? null : rec.decision.action === goldDecision,
    });
  }
  return rows;
}

export interface ConfusionCell {
  label: string;
  count: number;
  agrees: boolean;
}

export function confusionCells(c: Confusion, kind: 'dimension' | 'decision'): ConfusionCell[] {
  const l =
    kind === 'decision'
      ? {
          tp: copy.decisionConfusion.bothBlock,
          fp: copy.decisionConfusion.gateOnly,
          fn: copy.decisionConfusion.labelOnly,
          tn: copy.decisionConfusion.bothDeliver,
        }
      : {
          tp: copy.scorecard.confusion.bothFail,
          fp: copy.scorecard.confusion.judgeOnly,
          fn: copy.scorecard.confusion.labelOnly,
          tn: copy.scorecard.confusion.bothPass,
        };
  return [
    { label: l.tp, count: c.tp, agrees: true },
    { label: l.fp, count: c.fp, agrees: false },
    { label: l.fn, count: c.fn, agrees: false },
    { label: l.tn, count: c.tn, agrees: true },
  ];
}
