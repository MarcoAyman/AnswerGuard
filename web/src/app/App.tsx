/** The console shell: skip link, header with the models strip, the snapshot banner, and the view the hash names. */

import { useEffect, useRef } from 'react';
import { Header } from '../components/Header';
import { StaticBanner } from '../components/StaticBanner';
import { copy } from '../copy';
import { AuditLog } from '../views/AuditLog';
import { Evidence } from '../views/Evidence';
import { LiveRun } from '../views/LiveRun';
import { Overview } from '../views/Overview';
import { Scorecard } from '../views/Scorecard';
import css from './App.module.css';
import { ConsoleProvider } from './ConsoleContext';
import { useRoute } from './useRoute';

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
        {route.view === 'overview' && <Overview />}
        {route.view === 'live' && <LiveRun route={route} />}
        {route.view === 'evidence' && <Evidence />}
        {route.view === 'scorecard' && <Scorecard />}
        {route.view === 'audit' && <AuditLog />}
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
