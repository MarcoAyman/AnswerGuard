/** The header: wordmark, the five views, and the models strip that says what the console is built for and where
 * its runs really ran. */

import { copy } from '../copy';
import { VIEWS, href, type Route } from '../model/route';
import css from './Header.module.css';
import { ModelsStrip } from './ModelsStrip';

/** A hallmark punch: a cut-corner cartouche with a tick, in brass. */
function Hallmark() {
  return (
    <svg className={css.mark} width="22" height="22" viewBox="0 0 22 22" fill="none" aria-hidden="true" focusable="false">
      <path d="M6 1.75h10L20.25 6v10L16 20.25H6L1.75 16V6L6 1.75Z" stroke="currentColor" strokeWidth="1.5" />
      <path d="m6.6 11.3 3 3 5.8-6.4" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Header({ route }: { route: Route }) {
  return (
    <header className={css.header}>
      <div className={css.bar}>
        <a className={css.brand} href={href({ view: 'overview' })}>
          <Hallmark />
          <span>{copy.brand}</span>
        </a>
        <nav className={css.nav} aria-label={copy.a11y.views}>
          {VIEWS.map((view) => (
            <a key={view} href={href({ view })} aria-current={route.view === view ? 'page' : undefined}>
              {copy.nav[view]}
            </a>
          ))}
        </nav>
      </div>
      <ModelsStrip variant="strip" />
    </header>
  );
}
