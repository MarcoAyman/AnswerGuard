/** The Judge scorecard: how often the judge and the gate agree with the human labels. Every figure is a sentence
 * with its n, read from the eval run's metrics.json; the table is counted the way metrics.py counts. */

import { DIMENSIONS, FILES, fileRows, type DisagreementRow, type RunDetail, type Verdict } from '../api/types';
import { useConsole } from '../app/useConsole';
import { useResource } from '../app/useResource';
import { Confusion } from '../components/Confusion';
import { Glyph } from '../components/Glyph';
import { KappaHelp } from '../components/KappaHelp';
import { Mono } from '../components/Mono';
import { ProviderBadge } from '../components/ProviderBadge';
import { Empty, ErrorState, Loading } from '../components/States';
import {
  DIMENSION_LABEL,
  confusionCaption,
  copy,
  dimensionAgreement,
  errorsFigure,
  fromRun,
  hardFailFigure,
  judgeRetrievalFigure,
  kappaFigure,
  proofCaveat,
  proofDecisions,
  proofJudgeOnly,
  retrievalFigure,
  scoreOf,
} from '../copy';
import { runBadge } from '../model/provider';
import { href } from '../model/route';
import { day, latestEval } from '../model/runs';
import { confusionCells, labelRows, type LabelCell } from '../model/scorecard';
import css from './Scorecard.module.css';

function Word({ verdict }: { verdict: Verdict | 'deliver' | 'block' }) {
  const good = verdict === 'PASS' || verdict === 'deliver';
  const text =
    verdict === 'PASS' ? copy.verdict.pass : verdict === 'FAIL' ? copy.verdict.fail : copy.decisionWord[verdict];
  return (
    <span className={css.word} data-good={good}>
      <Glyph name={good ? 'check' : 'stop'} size={13} />
      {text}
    </span>
  );
}

/** The column name inside the cell, for the stacked phone layout where the header row is not on screen. */
function CellLabel({ text }: { text: string }) {
  return (
    <span className={`datalabel ${css.cellLabel}`} aria-hidden="true">
      {text}
    </span>
  );
}

function Differs() {
  return (
    <span className={css.differs} role="img" aria-label={copy.scorecard.disagrees} title={copy.scorecard.disagrees}>
      <Glyph name="warning" size={14} />
    </span>
  );
}

function JudgeCell({ cell }: { cell: LabelCell }) {
  return (
    <td data-differs={cell.agrees === false || undefined}>
      <CellLabel text={copy.table.judge} />
      {cell.judge ? <Word verdict={cell.judge} /> : <span className={css.none}>{copy.card.judgeNoScore}</span>}
      {cell.score !== null && <code className={css.score}>{cell.score}</code>}
      {cell.agrees === false && <Differs />}
    </td>
  );
}

function Table({ detail }: { detail: RunDetail }) {
  const rows = labelRows(detail);
  return (
    <table className={css.table}>
      <thead>
        <tr>
          <th rowSpan={2} scope="col">
            {copy.table.conversation}
          </th>
          {DIMENSIONS.map((d) => (
            <th key={d} colSpan={2} scope="colgroup" className={css.group}>
              {DIMENSION_LABEL[d]}
            </th>
          ))}
          <th colSpan={2} scope="colgroup" className={css.group}>
            {copy.table.decision}
          </th>
        </tr>
        <tr>
          {[...DIMENSIONS, 'decision'].map((d) => (
            <FragmentPair key={d} second={d === 'decision' ? copy.table.gate : copy.table.judge} />
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.conversationId} data-testid="label-row">
            <th scope="row">
              <a href={href({ view: 'live', runId: detail.summary.id, itemId: row.conversationId })}>
                <Mono>{row.conversationId}</Mono>
              </a>
            </th>
            {row.cells.map((cell) => (
              <FragmentCells key={cell.dimension} cell={cell} />
            ))}
            <td data-group={copy.table.decision} className={css.first}>
              <CellLabel text={copy.table.label} />
              <Word verdict={row.goldDecision} />
            </td>
            <td data-differs={row.decisionAgrees === false || undefined}>
              <CellLabel text={copy.table.gate} />
              <Word verdict={row.decision} />
              {row.decisionAgrees === false && <Differs />}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function FragmentPair({ second }: { second: string }) {
  return (
    <>
      <th scope="col" className={css.first}>
        {copy.table.label}
      </th>
      <th scope="col">{second}</th>
    </>
  );
}

function FragmentCells({ cell }: { cell: LabelCell }) {
  return (
    <>
      <td data-group={DIMENSION_LABEL[cell.dimension]} className={css.first}>
        <CellLabel text={copy.table.label} />
        <Word verdict={cell.gold} />
      </td>
      <JudgeCell cell={cell} />
    </>
  );
}

function RunLine({ id, date }: { id: string; date: string }) {
  const [before, after] = fromRun(id, date).split(id);
  return (
    <>
      {before}
      <Mono>{id}</Mono>
      {after}
    </>
  );
}

function Card({ detail }: { detail: RunDetail }) {
  const m = detail.metrics;
  if (!m) return <Empty text={copy.states.noEval} />;
  const changed = detail.integrity_failures.filter((p) => p === FILES.audit || p === FILES.labelled);
  const disagreements = fileRows<DisagreementRow>(detail, FILES.disagreements) ?? [];
  return (
    <>
      <header className={css.head}>
        <h1>{copy.scorecard.title}</h1>
        <p className={css.blind}>{copy.judgeBlind}</p>
        <p className={css.from}>
          <span>
            <RunLine id={detail.summary.id} date={day(detail.summary.started_at)} />
          </span>
          <ProviderBadge badge={runBadge(detail)} />
          <span>
            <span className="datalabel">{copy.models.judge}</span> <Mono>{m.judge_model}</Mono>
          </span>
        </p>
      </header>

      <section className={`${css.section} ${css.split}`}>
        <div className={css.text}>
          <h2>{copy.scorecard.decisionTitle}</h2>
          <p className={css.lead}>
            {proofDecisions(m.decision.agree, m.decision.compared)} <span>{proofCaveat(m.n)}</span>
          </p>
          <p>{proofJudgeOnly(m.decision_judge_only.agree, m.decision_judge_only.compared)}</p>
          <p className={css.fine}>{m.caveat}</p>
          {m.decision.errors > 0 && <p className={css.fine}>{errorsFigure(m.decision.errors, m.n)}</p>}
        </div>
        <Confusion cells={confusionCells(m.decision.confusion, 'decision')} caption={confusionCaption(m.decision.compared)} />
      </section>

      <section className={css.section}>
        <h2>{copy.scorecard.dimensionsTitle}</h2>
        <div className={css.dimensions}>
          {DIMENSIONS.map((d) => {
            const a = m.dimensions[d];
            return (
              <div key={d} className={css.dimension}>
                <h3>{DIMENSION_LABEL[d]}</h3>
                <p className={css.figure}>{dimensionAgreement(a.agree, a.compared)}</p>
                <p className={css.kappa}>
                  {kappaFigure(a.kappa, a.compared)}
                  <KappaHelp />
                </p>
                <Confusion cells={confusionCells(a.confusion, 'dimension')} caption={confusionCaption(a.compared)} />
                {a.errors > 0 && <p className={css.fine}>{errorsFigure(a.errors, m.n)}</p>}
              </div>
            );
          })}
        </div>
      </section>

      <div className={css.pair}>
        <section className={css.section}>
          <h2>{copy.scorecard.hardFailTitle}</h2>
          <p className={css.figure}>{hardFailFigure(m.hard_fail.tp, m.hard_fail.fn, m.hard_fail.fp)}</p>
          <p className={css.fine}>{m.caveat}</p>
        </section>
        <section className={css.section}>
          <h2>{copy.scorecard.retrievalTitle}</h2>
          <p className={css.figure}>{retrievalFigure(m.retrieval.found, m.retrieval.expected, m.retrieval.k)}</p>
          <p className={css.figure}>
            {judgeRetrievalFigure(m.judge_retrieval.found, m.judge_retrieval.expected, m.judge_retrieval.k)}
          </p>
          <p className={css.fine}>{m.judge_retrieval.note}</p>
        </section>
      </div>

      <section className={css.section}>
        <h2>{copy.scorecard.tableTitle}</h2>
        {changed.length > 0 ? (
          <div className={css.changed} data-testid="integrity-note">
            <p>{copy.run.integrityNote}</p>
            {changed.map((p) => (
              <p key={p}>
                <Mono>{p}</Mono> {copy.run.changed}
              </p>
            ))}
          </div>
        ) : (
          <Table detail={detail} />
        )}
      </section>

      <section className={css.section}>
        <h2>{copy.scorecard.disagreementsTitle}</h2>
        {disagreements.length === 0 ? (
          <Empty text={copy.scorecard.noDisagreements} />
        ) : (
          <ul className={css.disagreements}>
            {disagreements.map((row) => (
              <li key={`${row.conversation_id}-${row.dimension}`}>
                <p className={css.dHead}>
                  <a href={href({ view: 'live', runId: detail.summary.id, itemId: row.conversation_id })}>
                    <Mono>{row.conversation_id}</Mono>
                  </a>
                  <b>{row.dimension === 'decision' ? copy.table.decision : DIMENSION_LABEL[row.dimension]}</b>
                </p>
                <p className={css.dVerdicts}>
                  <span>
                    <span className="datalabel">{copy.table.label}</span>
                    <Word verdict={row.gold as Verdict} />
                  </span>
                  <span>
                    <span className="datalabel">{row.dimension === 'decision' ? copy.table.gate : copy.table.judge}</span>
                    <Word verdict={row.judge as Verdict} />
                    {row.score !== null && <span className={css.dScore}>{scoreOf(row.score)}</span>}
                  </span>
                </p>
                {row.rationale && (row.dimension === 'decision' ? <Mono>{row.rationale}</Mono> : <p>{row.rationale}</p>)}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

export function Scorecard() {
  const { client, runs } = useConsole();
  const id = latestEval(runs)?.id ?? null;
  const detail = useResource(id ? () => client.run(id) : null, [client, id]);
  return (
    <div className={css.view} data-testid="view-scorecard">
      {id === null ? (
        <header className={css.head}>
          <h1>{copy.scorecard.title}</h1>
          <Empty text={copy.states.noEval} />
        </header>
      ) : detail.status === 'error' ? (
        <header className={css.head}>
          <h1>{copy.scorecard.title}</h1>
          <ErrorState onRetry={detail.retry} />
        </header>
      ) : detail.data ? (
        <Card detail={detail.data} />
      ) : (
        <header className={css.head}>
          <h1>{copy.scorecard.title}</h1>
          <Loading />
        </header>
      )}
    </div>
  );
}
