/** Every run the console can open, newest first, each with the provider its manifests recorded. */

import type { RunSummary } from '../api/types';
import { copy } from '../copy';
import { summaryBadge } from '../model/provider';
import { href } from '../model/route';
import { day, runOutcome, runTitle } from '../model/runs';
import { Glyph, type GlyphName } from './Glyph';
import { ProviderBadge } from './ProviderBadge';
import css from './RunPicker.module.css';
import { Empty } from './States';

export const STATUS_GLYPH: Record<RunSummary['status'] | 'pending', GlyphName> = {
  done: 'check',
  running: 'play',
  pending: 'chevron',
  failed: 'stop',
};

export function RunPicker({ runs, selectedId }: { runs: RunSummary[]; selectedId: string | null }) {
  return (
    <nav className={css.picker} aria-label={copy.run.listTitle}>
      <h2 className={css.title}>{copy.run.listTitle}</h2>
      {runs.length === 0 ? (
        <Empty text={copy.states.noRuns} />
      ) : (
        <ul className={css.list}>
          {runs.map((s) => {
            const outcome = runOutcome(s);
            return (
              <li key={s.id}>
                <a
                  className={css.row}
                  data-testid="run-row"
                  data-run-id={s.id}
                  href={href({ view: 'live', runId: s.id })}
                  aria-current={s.id === selectedId ? 'page' : undefined}
                >
                  <span className={css.name}>{runTitle(s)}</span>
                  <span className={css.meta}>
                    <ProviderBadge badge={summaryBadge(s)} />
                    <code>{day(s.started_at)}</code>
                    <span className={css.state} data-status={s.status}>
                      <Glyph name={STATUS_GLYPH[s.status]} size={14} />
                      {copy.stageStatus[s.status]}
                    </span>
                  </span>
                  {(outcome || s.is_example) && (
                    <span className={css.outcome}>
                      {outcome}
                      {s.is_example && <span className={css.example}>{copy.run.example}</span>}
                    </span>
                  )}
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </nav>
  );
}
