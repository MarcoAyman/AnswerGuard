/** The Audit log's filters and drill-down (every audit record across the listed runs, spec section 6). */

import type { AuditRecord } from '../api/types';
import { REASON_SHORT } from '../copy';
import { href } from './route';

export const ALL = 'all';

export interface AuditFilter {
  decision: 'all' | 'deliver' | 'block';
  /** A reason code, or ALL. */
  reason: string;
  /** A run id, or ALL. */
  runId: string;
}

export const NO_FILTER: AuditFilter = { decision: 'all', reason: ALL, runId: ALL };

export function filterAudit(records: AuditRecord[], f: AuditFilter): AuditRecord[] {
  return records.filter(
    (r) =>
      (f.decision === 'all' || r.decision.action === f.decision) &&
      (f.reason === ALL || r.decision.reasons.includes(f.reason)) &&
      (f.runId === ALL || r.run_id === f.runId),
  );
}

export const reasonCodes = (records: AuditRecord[]): string[] =>
  [...new Set(records.flatMap((r) => r.decision.reasons))].sort();

export const auditRuns = (records: AuditRecord[]): string[] => [...new Set(records.map((r) => r.run_id))];

/** A filter option's text: the plain name with the code beside it; an unknown code alone, never an invented name. */
export const reasonOption = (code: string): string =>
  Object.hasOwn(REASON_SHORT, code) ? `${REASON_SHORT[code]} · ${code}` : code;

/** ISO timestamps from one writer sort as text. */
export const newestFirst = (records: AuditRecord[]): AuditRecord[] =>
  [...records].sort((a, b) => b.ts.localeCompare(a.ts));

/** The record's result card. A one-question ask run has no conversation id; its run has a single card. */
export const auditHref = (rec: AuditRecord): string =>
  href({ view: 'live', runId: rec.run_id, itemId: rec.conversation_id });
