/** Static mode only: says this is a snapshot, of which day and commit, and that asking needs the local console. */

import { useConsole } from '../app/useConsole';
import { staticBanner } from '../copy';
import { day } from '../model/runs';
import css from './StaticBanner.module.css';

export function StaticBanner() {
  const { mode } = useConsole();
  if (mode.kind !== 'static') return null;
  return (
    <div className={css.banner} data-testid="static-banner" role="status">
      <div className={css.inner}>
        <span>{staticBanner(day(mode.exportedAt))}</span>
        <code className={css.sha}>{mode.gitSha}</code>
      </div>
    </div>
  );
}
