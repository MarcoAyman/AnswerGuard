/** Names the two NVIDIA-hosted models the console is built for and, beside them, where runs really ran. "Built
 * for NVIDIA" never stands alone on a screen whose runs were all local (spec section 4, Never). */

import { useConsole } from '../app/useConsole';
import { copy } from '../copy';
import { allRunsLocal, providerBadge } from '../model/provider';
import { runOnOptions } from '../model/runOn';
import { Glyph } from './Glyph';
import css from './ModelsStrip.module.css';
import { ProviderBadge } from './ProviderBadge';

export function ModelsStrip({ variant }: { variant: 'strip' | 'panel' }) {
  const { models, mode, runs } = useConsole();
  const target = models.profiles.nvidia;
  const local = models.profiles.ollama;
  const allLocal = allRunsLocal(runs);
  const reasons = [
    ...new Set(
      runOnOptions(models, mode, runs)
        .filter((o) => !o.enabled && o.reason)
        .map((o) => o.reason as string),
    ),
  ];
  const runningNow = mode.kind === 'live' && (
    <p className={css.running} data-testid="running-now">
      <ProviderBadge testId="next-run-badge" badge={providerBadge(models.next_run_provider)} />
      <span>{copy.models.runningNow[models.next_run_provider]}</span>
      <span className={css.muted}>{models.reason}</span>
    </p>
  );
  const allLocalLine = (
    <p className={css.local} data-testid="all-local">
      <Glyph name="chip" />
      <span>{copy.models.allLocal}</span>
    </p>
  );

  if (variant === 'strip') {
    return (
      <div className={css.strip} data-testid="models-strip">
        <div className={css.stripInner}>
          <p className={css.title}>
            <span className={css.cloud}>
              <Glyph name="cloud" />
            </span>
            {copy.models.title}
          </p>
          <p className={css.pair}>
            <span className={css.role}>{copy.models.advisor}</span>
            <code>{target.advisor_model}</code>
          </p>
          <p className={css.pair}>
            <span className={css.role}>{copy.models.judge}</span>
            <code>{target.judge_model}</code>
          </p>
          {allLocal && allLocalLine}
          {runningNow}
        </div>
      </div>
    );
  }

  const reasonSaysLocal = reasons.some((r) => r.endsWith(copy.models.allLocal));
  return (
    <div className={css.panel} data-testid="models-strip">
      <div className={css.target}>
        <h2 className={css.panelTitle}>
          <span className={css.cloud}>
            <Glyph name="cloud" size={22} />
          </span>
          {copy.models.title}
        </h2>
        <dl className={css.agents}>
          <div>
            <dt className={css.role}>{copy.models.advisor}</dt>
            <dd>
              <code className={css.big}>{target.advisor_model}</code>
              <p className={css.muted}>{copy.stages.advisor}</p>
            </dd>
          </div>
          <div>
            <dt className={css.role}>{copy.models.judge}</dt>
            <dd>
              <code className={css.big}>{target.judge_model}</code>
              <p className={css.muted}>{copy.stages.judge}</p>
            </dd>
          </div>
        </dl>
      </div>
      <div className={css.machine}>
        <h3 className={css.machineTitle}>
          <span className={css.chip}>
            <Glyph name="chip" size={18} />
          </span>
          {copy.models.localTitle}
        </h3>
        <dl className={css.localAgents}>
          <div>
            <dt className={css.role}>{copy.models.advisor}</dt>
            <dd>
              <code>{local.advisor_model}</code>
            </dd>
          </div>
          <div>
            <dt className={css.role}>{copy.models.judge}</dt>
            <dd>
              <code>{local.judge_model}</code>
            </dd>
          </div>
        </dl>
        {allLocal && !reasonSaysLocal && allLocalLine}
        {runningNow}
        {reasons.map((r) => (
          <p key={r} className={css.reason}>
            {r}
          </p>
        ))}
      </div>
    </div>
  );
}
