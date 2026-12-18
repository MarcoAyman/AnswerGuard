/** One decision of the audit log, read as a sentence: when, the verdict, the question, the plain reason with its
 * code, where it ran and in which run. The whole row opens that answer's card. */

import type { AuditRecord } from '../api/types';
import { auditHref } from '../model/audit';
import { providerBadge } from '../model/provider';
import { explainReason } from '../model/reasons';
import css from './AuditRow.module.css';
import { Mono } from './Mono';
import { ProviderBadge } from './ProviderBadge';
import { VerdictStamp } from './VerdictStamp';

export function AuditRow({ record, passThreshold }: { record: AuditRecord; passThreshold: number }) {
  const code = record.decision.reasons[0];
  const line = code
    ? explainReason(code, {
        hits: record.hard_fail_hits,
        verdict: record.verdict,
        passThreshold,
        answerText: record.answer?.text ?? null,
      })
    : null;
  const more = record.decision.reasons.length - 1;
  return (
    <li>
      <a className={css.row} data-testid="audit-row" href={auditHref(record)}>
        <code className={css.time}>{record.ts.slice(0, 19).replace('T', ' ')}</code>
        <span className={css.stamp}>
          <VerdictStamp
            size="sm"
            land={false}
            verdict={record.decision.action === 'deliver' ? 'delivered' : 'blocked'}
          />
        </span>
        <span className={css.question}>{record.question}</span>
        <span className={css.reason}>
          {line && (
            <>
              <span>{line.sentence ?? line.code}</span>
              <span className={css.codes}>
                {line.sentence && <Mono>{line.code}</Mono>}
                {more > 0 && <span>+{more}</span>}
              </span>
            </>
          )}
        </span>
        <span className={css.provider}>
          <ProviderBadge badge={providerBadge(record.provider)} />
        </span>
        <code className={css.run}>{record.run_id}</code>
      </a>
    </li>
  );
}
