/** The Overview (spec section 3, first screen): the problem in one sentence, the path every answer takes with a
 * real blocked answer replayed through it, the models, the evidence, and the proof. Every number is read from the
 * run or the dataset; none is typed here. */

import { useCallback, useMemo, useRef, useState } from 'react';
import { useConsole } from '../app/useConsole';
import { useResource } from '../app/useResource';
import { Glossed } from '../components/Glossed';
import { Glyph } from '../components/Glyph';
import { ModelsStrip } from '../components/ModelsStrip';
import { Empty, ErrorState, Loading } from '../components/States';
import { VerdictStamp } from '../components/VerdictStamp';
import { copy, evidenceLine, fromRun, proofCaveat, proofDecisions, proofJudgeOnly, scoreOf } from '../copy';
import { pickReplay, resultCards, thresholdOf, type ResultCard } from '../model/cards';
import { href } from '../model/route';
import { day, exampleRun, latestEval } from '../model/runs';
import { ScenePanel } from '../scene/ScenePanel';
import type { ReplayStatus } from '../scene/useReplay';
import css from './Overview.module.css';

const HERO_SENTENCES = copy.hero.title.split(/(?<=\.)\s+/);

function ResultStrip({ card }: { card: ResultCard }) {
  return (
    <div className={css.result}>
      <div className={css.stamp}>
        <VerdictStamp verdict={card.verdict} size="lg" land />
      </div>
      <div className={css.resultBody}>
        <p className={css.headline} data-testid="card-headline">
          {card.headline}
        </p>
        <p className={css.question}>
          <span className={css.smallLabel}>{copy.live.question}</span>
          {card.question}
        </p>
        {card.scores.length > 0 && (
          <ul className={css.scores}>
            {card.scores.map((s) => (
              <li key={s.dimension} data-testid={`score-${s.dimension}`} data-passes={s.passes}>
                <span className={css.smallLabel}>{s.label}</span>
                <span className={css.scoreValue}>{scoreOf(s.score)}</span>
                <span className={css.scoreWord}>
                  <Glyph name={s.passes ? 'check' : 'stop'} size={14} />
                  {s.passes ? copy.verdict.pass : copy.verdict.fail}
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className={css.resultMeta}>
          <code>{card.itemId}</code>
          <a className="textlink" href={href({ view: 'live', runId: card.runId, itemId: card.itemId })}>
            {copy.overview.replayOpen}
            <Glyph name="chevron" size={14} />
          </a>
        </p>
      </div>
    </div>
  );
}

export function Overview() {
  const { client, models, runs } = useConsole();
  const exampleId = exampleRun(runs)?.id ?? null;
  const latestId = latestEval(runs)?.id ?? null;
  const example = useResource(exampleId ? () => client.run(exampleId) : null, [client, exampleId]);
  const sameRun = latestId !== null && latestId === exampleId;
  const other = useResource(latestId && !sameRun ? () => client.run(latestId) : null, [client, latestId, sameRun]);
  const latest = sameRun ? example : other;
  const dataset = useResource(() => client.dataset(), [client]);

  const replayCard = useMemo(
    () => (example.data ? pickReplay(resultCards(example.data, thresholdOf(example.data, models))) : null),
    [example.data, models],
  );
  const [playKey, setPlayKey] = useState(0);
  const [status, setStatus] = useState<ReplayStatus>('idle');
  const onStatus = useCallback((next: ReplayStatus) => setStatus(next), []);
  const path = useRef<HTMLElement>(null);
  const replay = () => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    path.current?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
    setPlayKey((n) => n + 1);
  };
  const noReplay = exampleId === null || (example.status === 'ready' && replayCard === null);
  const canReplay = replayCard !== null;
  const m = latest.data?.metrics ?? null;

  return (
    <div data-testid="view-overview">
      <section className={css.hero}>
        <h1 className={css.title}>
          {HERO_SENTENCES.map((sentence, i) => (
            <span key={sentence}>
              {sentence}
              {i < HERO_SENTENCES.length - 1 ? ' ' : ''}
            </span>
          ))}
        </h1>
        <div className={css.actions}>
          <button type="button" className="button button--primary" data-testid="hero-replay" disabled={!canReplay} onClick={replay}>
            <Glyph name="play" />
            {copy.hero.replay}
          </button>
          <a className="button" data-testid="hero-ask" href={href({ view: 'live' })}>
            {copy.hero.ask}
          </a>
          {noReplay && <p className={css.note}>{copy.overview.noReplay}</p>}
        </div>
      </section>

      <section className={css.section} ref={path} aria-labelledby="path-title">
        <div className={css.sectionHead}>
          <h2 id="path-title">{copy.path.title}</h2>
          {status === 'done' && (
            <button type="button" className="button button--quiet" onClick={replay}>
              <Glyph name="play" size={14} />
              {copy.path.replay}
            </button>
          )}
        </div>
        {example.status === 'error' ? (
          <ErrorState onRetry={example.retry} />
        ) : (
          <ScenePanel card={replayCard} playKey={playKey} onStatus={onStatus} />
        )}
        {status === 'done' && replayCard && <ResultStrip card={replayCard} />}
      </section>

      <section className={css.section}>
        <ModelsStrip variant="panel" />
      </section>

      <div className={css.pair}>
        <section className={css.section} aria-labelledby="evidence-title">
          <h2 id="evidence-title">{copy.evidence.title}</h2>
          {dataset.status === 'loading' && <Loading />}
          {dataset.status === 'error' && <ErrorState onRetry={dataset.retry} />}
          {dataset.data && (
            <>
              <p className={css.lead}>
                <Glossed text={evidenceLine(dataset.data.excerpts.length, dataset.data.conversations.length)} />
              </p>
              <a className="textlink" href={href({ view: 'evidence' })}>
                {copy.overview.evidenceLink}
                <Glyph name="chevron" size={14} />
              </a>
            </>
          )}
        </section>

        <section className={css.section} aria-labelledby="proof-title" data-testid="proof-decisions">
          <h2 id="proof-title">{copy.overview.proofTitle}</h2>
          {latestId === null ? (
            <Empty text={copy.states.noEval} />
          ) : latest.status === 'loading' ? (
            <Loading />
          ) : latest.status === 'error' ? (
            <ErrorState onRetry={latest.retry} />
          ) : m === null ? (
            <Empty text={copy.states.noEval} />
          ) : (
            <>
              <p className={css.lead}>
                {proofDecisions(m.decision.agree, m.decision.compared)} <span>{proofCaveat(m.n)}</span>
              </p>
              <p>{proofJudgeOnly(m.decision_judge_only.agree, m.decision_judge_only.compared)}</p>
              <p className={css.fine}>{m.caveat}</p>
              <p className={css.fine}>
                <RunLine id={latest.data.summary.id} date={day(latest.data.summary.started_at)} />
              </p>
              <a className="textlink" href={href({ view: 'scorecard' })}>
                {copy.overview.proofLink}
                <Glyph name="chevron" size={14} />
              </a>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

/** "From eval run <id> on <date>." with the id in mono. */
function RunLine({ id, date }: { id: string; date: string }) {
  const [before, after] = fromRun(id, date).split(id);
  return (
    <>
      {before}
      <code>{id}</code>
      {after}
    </>
  );
}
