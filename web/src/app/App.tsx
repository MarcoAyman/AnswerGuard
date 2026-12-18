/** The console shell: skip link, header with the models strip, the snapshot banner, and the view the hash names. */

import { useEffect, useRef } from 'react';
import { Header } from '../components/Header';
import { StaticBanner } from '../components/StaticBanner';
import { copy } from '../copy';
import type { View } from '../model/route';
import { LiveRun } from '../views/LiveRun';
import { Overview } from '../views/Overview';
import css from './App.module.css';
import { ConsoleProvider } from './ConsoleContext';
import { useRoute } from './useRoute';

/** Until its own task builds it, a view is its title. */
function Placeholder({ view }: { view: View }) {
  return (
    <section data-testid={`view-${view}`} className={css.placeholder}>
      <h1>{copy.nav[view]}</h1>
    </section>
  );
}

function Shell() {
  const route = useRoute();
  const main = useRef<HTMLElement>(null);
  const first = useRef(true);
  useEffect(() => {
    document.title = `${copy.nav[route.view]} · ${copy.brand}`;
    if (first.current) {
      first.current = false;
      return;
    }
    main.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [route.view]);
  return (
    <>
      <a className={css.skip} href="#main" onClick={(e) => { e.preventDefault(); main.current?.focus(); }}>
        {copy.a11y.skip}
      </a>
      <Header route={route} />
      <StaticBanner />
      <main id="main" ref={main} tabIndex={-1} className={css.main}>
        {route.view === 'overview' ? <Overview /> : route.view === 'live' ? <LiveRun route={route} /> : <Placeholder view={route.view} />}
      </main>
    </>
  );
}

export function App() {
  return (
    <ConsoleProvider>
      <Shell />
    </ConsoleProvider>
  );
}
