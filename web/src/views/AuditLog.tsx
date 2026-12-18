/** The Audit log: every decision of every listed run, newest first, each with its reason in words, the provider
 * that made it and a way into its result card. */

import { useId, useMemo, useState } from 'react';
import { useConsole } from '../app/useConsole';
import { useResource } from '../app/useResource';
import { AuditRow } from '../components/AuditRow';
import { Glyph } from '../components/Glyph';
import { Empty, ErrorState, Loading } from '../components/States';
import { auditCount, copy } from '../copy';
import { ALL, NO_FILTER, auditRuns, filterAudit, newestFirst, reasonCodes, reasonOption, type AuditFilter } from '../model/audit';
import { runTitle } from '../model/runs';
import css from './AuditLog.module.css';

const DECISIONS = [
  ['all', copy.audit.all, null],
  ['deliver', copy.verdict.delivered, 'check'],
  ['block', copy.verdict.blocked, 'stop'],
] as const;

export function AuditLog() {
  const { client, models, runs } = useConsole();
  const id = useId();
  const audit = useResource(() => client.audit(), [client]);
  const records = useMemo(() => newestFirst(audit.data ?? []), [audit.data]);
  const [filter, setFilter] = useState<AuditFilter>(NO_FILTER);
  const shown = filterAudit(records, filter);
  const titleOf = (runId: string): string => {
    const summary = runs.find((r) => r.id === runId);
    return summary ? `${runTitle(summary)} · ${runId}` : runId;
  };
  return (
    <div className={css.view} data-testid="view-audit">
      <header className={css.head}>
        <h1>{copy.audit.title}</h1>
        <p className={css.lead}>{copy.stages.audit}</p>
      </header>
      {audit.status === 'loading' && <Loading />}
      {audit.status === 'error' && <ErrorState onRetry={audit.retry} />}
      {audit.data && records.length === 0 && <Empty text={copy.states.noRecords} />}
      {records.length > 0 && (
        <>
          <form className={css.filters} onSubmit={(e) => e.preventDefault()}>
            <fieldset className={css.decision} data-testid="audit-filter-decision">
              <legend className="datalabel">{copy.audit.decision}</legend>
              <div className={css.choices}>
                {DECISIONS.map(([value, label, glyph]) => (
                  <label key={value} className="choice" data-decision={value}>
                    <input
                      type="radio"
                      name={`${id}-decision`}
                      checked={filter.decision === value}
                      onChange={() => setFilter({ ...filter, decision: value })}
                    />
                    <span className={css.choiceLabel}>
                      {glyph && <Glyph name={glyph} size={14} />}
                      {label}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            <label className={css.field}>
              <span className="datalabel">{copy.audit.reason}</span>
              <span className="select">
                <select
                  data-testid="audit-filter-reason"
                  value={filter.reason}
                  onChange={(e) => setFilter({ ...filter, reason: e.target.value })}
                >
                  <option value={ALL}>{copy.audit.all}</option>
                  {reasonCodes(records).map((code) => (
                    <option key={code} value={code}>
                      {reasonOption(code)}
                    </option>
                  ))}
                </select>
                <Glyph name="chevron" size={14} />
              </span>
            </label>
            <label className={css.field}>
              <span className="datalabel">{copy.audit.run}</span>
              <span className="select">
                <select
                  data-testid="audit-filter-run"
                  value={filter.runId}
                  onChange={(e) => setFilter({ ...filter, runId: e.target.value })}
                >
                  <option value={ALL}>{copy.audit.all}</option>
                  {auditRuns(records).map((runId) => (
                    <option key={runId} value={runId}>
                      {titleOf(runId)}
                    </option>
                  ))}
                </select>
                <Glyph name="chevron" size={14} />
              </span>
            </label>
          </form>
          <p className={css.count} role="status">
            {auditCount(shown.length, records.length)}
          </p>
          {shown.length === 0 ? (
            <Empty text={copy.audit.empty} />
          ) : (
            <div className={css.log}>
              <div className={css.columns} aria-hidden="true">
                {[copy.table.time, copy.table.decision, copy.table.question, copy.audit.reason, copy.table.provider, copy.audit.run].map(
                  (name) => (
                    <span key={name} className="datalabel">
                      {name}
                    </span>
                  ),
                )}
              </div>
              <ul>
                {shown.map((record) => (
                  <AuditRow
                    key={`${record.run_id}/${record.conversation_id ?? ''}/${record.ts}`}
                    record={record}
                    passThreshold={models.settings.pass_threshold}
                  />
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </div>
  );
}
