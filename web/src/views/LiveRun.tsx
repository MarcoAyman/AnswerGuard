/** The Live run view: ask a question, pick a run, and read what each stage did and why each answer was delivered
 * or blocked. A running run is polled once a second (spec decision 2) and its stages appear as they finish. */

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { pollRun } from '../api/poll';
import type { RunDetail } from '../api/types';
import { useConsole } from '../app/useConsole';
import { useResource } from '../app/useResource';
import { AskForm } from '../components/AskForm';
import { Glyph } from '../components/Glyph';
import { ItemList } from '../components/ItemList';
import { Mono } from '../components/Mono';
import { ResultCard } from '../components/ResultCard';
import { RunHeader } from '../components/RunHeader';
import { RunPicker } from '../components/RunPicker';
import { StageTimeline } from '../components/StageTimeline';
import { Empty, ErrorState, Loading } from '../components/States';
import { copy } from '../copy';
import { resultCards, selectCard, thresholdOf, type ResultCard as Card } from '../model/cards';
import { askReducer } from '../model/live';
import type { Route } from '../model/route';
import { ScenePanel } from '../scene/ScenePanel';
import type { ReplayStatus } from '../scene/useReplay';
import css from './LiveRun.module.css';

/** The selected answer: its path through the scene, then its card. Keyed by the answer, so a new one starts idle. */
function Answer({ card, threshold, fresh, reveal }: { card: Card; threshold: number; fresh: boolean; reveal: 'no' | 'jump' | 'glide' }) {
  const [playKey, setPlayKey] = useState(0);
  const [status, setStatus] = useState<ReplayStatus>('idle');
  const onStatus = useCallback((next: ReplayStatus) => setStatus(next), []);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (reveal === 'no') return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    root.current?.scrollIntoView({ behavior: reveal === 'glide' && !reduced ? 'smooth' : 'auto', block: 'start' });
  }, [reveal]);
  return (
    <div className={css.answer} ref={root}>
      <div className={css.sceneHead}>
        <h2>{copy.path.title}</h2>
        <button type="button" className="button button--quiet" disabled={status === 'playing'} onClick={() => setPlayKey((n) => n + 1)}>
          <Glyph name="play" size={14} />
          {copy.live.replayCard}
        </button>
      </div>
      <ScenePanel card={card} playKey={playKey} onStatus={onStatus} compact />
      <ResultCard card={card} threshold={threshold} land={fresh || (playKey > 0 && status === 'done')} />
    </div>
  );
}

function Run({ detail, route, fresh }: { detail: RunDetail; route: Route; fresh: boolean }) {
  const { models } = useConsole();
  const threshold = thresholdOf(detail, models);
  const cards = useMemo(
    () => (detail.summary.status === 'failed' ? [] : resultCards(detail, threshold)),
    [detail, threshold],
  );
  const selected = selectCard(cards, route.itemId);
  // An answer named in the address is shown at once; one picked from the list is glided to.
  const picks = useRef(0);
  const key = selected ? `${selected.runId}/${selected.itemId}` : '';
  const last = useRef(key);
  if (last.current !== key) {
    last.current = key;
    picks.current += 1;
  }
  const reveal = route.itemId === null || selected?.itemId !== route.itemId ? 'no' : picks.current === 0 ? 'jump' : 'glide';
  return (
    <>
      <RunHeader detail={detail} />
      <section className={css.section} aria-labelledby="stages-title">
        <h2 id="stages-title">{copy.live.stagesTitle}</h2>
        <StageTimeline detail={detail} />
        {detail.integrity_failures.length > 0 && (
          <div className={css.integrity} data-testid="integrity-note">
            <p>
              <Glyph name="warning" />
              {copy.run.integrityNote}
            </p>
            <ul>
              {detail.integrity_failures.map((path) => (
                <li key={path}>
                  <Mono>{path}</Mono> <span>{copy.run.changed}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
      {cards.length > 1 && (
        <section className={css.section} aria-labelledby="items-title">
          <h2 id="items-title">{copy.live.itemsTitle}</h2>
          <ItemList cards={cards} selectedId={selected?.itemId ?? null} />
        </section>
      )}
      {selected && <Answer key={key} card={selected} threshold={threshold} fresh={fresh} reveal={reveal} />}
    </>
  );
}

export function LiveRun({ route }: { route: Route }) {
  const { client, runs, refreshRuns } = useConsole();
  const id = route.runId ?? runs[0]?.id ?? null;
  const detail = useResource(id ? () => client.run(id) : null, [client, id]);
  const [polled, setPolled] = useState<{ id: string; detail: RunDetail } | null>(null);
  const [ask, dispatch] = useReducer(askReducer, { kind: 'idle' });
  const [fresh, setFresh] = useState<string | null>(null);
  const [pollFailed, setPollFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const shown = polled?.id === id ? polled.detail : detail.data;
  const running = shown?.summary.status === 'running';

  useEffect(() => {
    if (!id || !running) return;
    const stop = new AbortController();
    setPollFailed(false);
    pollRun(
      client,
      id,
      (next) => {
        setPolled({ id, detail: next });
        dispatch({ type: 'progress', runId: id, status: next.summary.status });
      },
      { signal: stop.signal },
    ).then(
      (final) => {
        if (final.summary.status === 'done') setFresh(id);
        void refreshRuns();
      },
      () => {
        if (!stop.signal.aborted) setPollFailed(true);
      },
    );
    return () => stop.abort();
  }, [client, id, running, attempt, refreshRuns]);

  return (
    <div className={css.view} data-testid="view-live">
      <aside className={css.side}>
        <AskForm state={ask} dispatch={dispatch} />
        <RunPicker runs={runs} selectedId={id} />
      </aside>
      <div className={css.main}>
        {id === null ? (
          <>
            <h1>{copy.nav.live}</h1>
            <Empty text={copy.states.noRuns} />
          </>
        ) : shown ? (
          <>
            <Run detail={shown} route={route} fresh={fresh === id} />
            {pollFailed && <ErrorState onRetry={() => setAttempt((n) => n + 1)} />}
          </>
        ) : detail.status === 'error' ? (
          <ErrorState onRetry={detail.retry} />
        ) : (
          <Loading />
        )}
      </div>
    </div>
  );
}
