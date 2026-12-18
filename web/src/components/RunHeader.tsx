/** The selected run in one glance: what it was, where it ran, with which models, and how it came out. */

import type { RunDetail } from '../api/types';
import { copy, seconds } from '../copy';
import { runBadge } from '../model/provider';
import { runOutcome, runTitle } from '../model/runs';
import { Mono } from './Mono';
import { ProviderBadge } from './ProviderBadge';
import css from './RunHeader.module.css';

export function RunHeader({ detail }: { detail: RunDetail }) {
  const s = detail.summary;
  const outcome = runOutcome(s);
  return (
    <header className={css.header}>
      <h1 className={css.title} data-long={runTitle(s).length > 70 || undefined}>
        {runTitle(s)}
      </h1>
      {outcome && <p className={css.outcome}>{outcome}</p>}
      <dl className={css.facts}>
        <div className={css.wide}>
          <dt className="datalabel">{copy.table.provider}</dt>
          <dd>
            <ProviderBadge badge={runBadge(detail)} />
          </dd>
        </div>
        <div>
          <dt className="datalabel">{copy.models.advisor}</dt>
          <dd>{s.advisor_model ? <Mono>{s.advisor_model}</Mono> : <span className={css.none}>{copy.models.advisorNotCalled}</span>}</dd>
        </div>
        {s.judge_model && (
          <div>
            <dt className="datalabel">{copy.models.judge}</dt>
            <dd>
              <Mono>{s.judge_model}</Mono>
            </dd>
          </div>
        )}
        {s.started_at && (
          <div>
            <dt className="datalabel">{copy.live.startedAt}</dt>
            <dd>
              <Mono>{s.started_at.slice(0, 19).replace('T', ' ')}</Mono>
            </dd>
          </div>
        )}
        <div>
          <dt className="datalabel">{copy.live.duration}</dt>
          <dd>
            <Mono>{seconds(s.duration_s)}</Mono>
          </dd>
        </div>
        {s.git_sha && (
          <div>
            <dt className="datalabel">{copy.live.commit}</dt>
            <dd>
              <Mono>{s.git_sha}</Mono>
            </dd>
          </div>
        )}
        <div>
          <dt className="datalabel">{copy.audit.run}</dt>
          <dd>
            <Mono>{s.id}</Mono>
          </dd>
        </div>
      </dl>
    </header>
  );
}
