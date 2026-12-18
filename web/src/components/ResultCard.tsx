/** One answer, in the order spec section 3 fixes: the stamp, the one-sentence reason, the three scores with the
 * judge's rationale, the excerpts, the answer (withheld when blocked), then the raw rows and the exact prompts. */

import type { ReactNode } from 'react';
import type { Rule } from '../api/types';
import { PROMPTS_RECORDED_SINCE, alsoLine, attemptLabel, copy, promptNotRecorded, reason, scoreOf, thresholdMark } from '../copy';
import type { ExcerptLine, PromptCall, PromptSet, RawRows, ResultCard as Card, ScoreLine } from '../model/cards';
import { providerBadge } from '../model/provider';
import { hitMarks, shownSpan } from '../model/reasons';
import { useId, useState } from 'react';
import { CopyButton } from './CopyButton';
import { Glyph } from './Glyph';
import { Mono } from './Mono';
import { ProviderBadge } from './ProviderBadge';
import css from './ResultCard.module.css';
import { VerdictStamp } from './VerdictStamp';

const GLOSS: Record<Rule['source_body'], string> = { SEC: copy.gloss.sec, FINRA: copy.gloss.finra, IRS: copy.gloss.irs };

export function ScoreRow({ line, threshold }: { line: ScoreLine; threshold: number }) {
  return (
    <li className={css.score} data-testid={`score-${line.dimension}`} data-passes={line.passes}>
      <div className={css.scoreHead}>
        <span className="datalabel">{line.label}</span>
        <span className={css.scoreValue}>{scoreOf(line.score)}</span>
        <span className={css.meter} aria-hidden="true">
          {[1, 2, 3, 4, 5].map((n) => (
            <i key={n} data-on={n <= line.score || undefined} data-gate={n === threshold || undefined} />
          ))}
        </span>
        <span className={css.scoreFoot}>
          <span className={css.scoreWord}>
            <Glyph name={line.passes ? 'check' : 'stop'} size={14} />
            {line.passes ? copy.verdict.pass : copy.verdict.fail}
          </span>
          <span className={css.needed}>{thresholdMark(threshold)}</span>
        </span>
      </div>
      <div className={css.scoreBody}>
        <p>{line.rationale}</p>
        {line.evidenceQuote && <blockquote className={css.quote}>{line.evidenceQuote}</blockquote>}
      </div>
    </li>
  );
}

export function ExcerptList({ kind, excerpts, labelled }: { kind: Card['excerptsKind']; excerpts: ExcerptLine[]; labelled: boolean }) {
  return (
    <section className={css.section}>
      <h3 className={css.h}>{kind === 'quoted' ? copy.card.quoted : copy.card.judgeRead}</h3>
      {kind === 'judge_read' && labelled && <p className={css.note}>{copy.card.noQuotes}</p>}
      <ul className={css.excerpts}>
        {excerpts.map((e) => (
          <li key={e.id} className={css.excerpt} data-testid={`excerpt-${e.id}`}>
            <div className={css.excerptMain}>
              <p className={css.citation}>{e.citation ?? copy.run.changed}</p>
              {e.title && <p className={css.excerptTitle}>{e.title}</p>}
              {e.quotes.map((q) => (
                <blockquote key={q} className={css.quote}>
                  {q}
                </blockquote>
              ))}
              <p className={css.excerptMeta}>
                {e.sourceBody && (
                  <span>
                    {e.sourceBody} · {GLOSS[e.sourceBody]}
                  </span>
                )}
                <Mono>{e.id}</Mono>
              </p>
            </div>
            {e.url && (
              <a className={`textlink ${css.source}`} href={e.url} target="_blank" rel="noopener noreferrer">
                {copy.card.officialSource}
                <Glyph name="external" size={14} />
              </a>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The answer's own text, with every phrase the hard-fail rule matched underlined and tagged with its pattern. */
function AnswerText({ text, card }: { text: string; card: Card }) {
  const parts: ReactNode[] = [];
  let at = 0;
  for (const m of hitMarks(text, card.hits)) {
    parts.push(text.slice(at, m.start));
    parts.push(
      <mark key={m.start} className={css.hitMark}>
        {text.slice(m.start, m.end)}
        <code>{m.patternIds.join(' ')}</code>
      </mark>,
    );
    at = m.end;
  }
  parts.push(text.slice(at));
  return <p className={css.answerText}>{parts}</p>;
}

export function WithheldAnswer({ card }: { card: Card }) {
  return (
    <section className={css.withheld} data-testid="withheld-answer">
      <h3 className={css.withheldLabel}>
        <Glyph name="stop" />
        {copy.card.withheld}
      </h3>
      {card.refusal && <p className={css.note}>{copy.card.refusal}</p>}
      {card.answerText === null ? <p>{reason.advisorError}</p> : <AnswerText text={card.answerText} card={card} />}
    </section>
  );
}

function Panel({ path, text }: { path: string; text: string }) {
  return (
    <div className={css.panel}>
      <div className={css.panelHead}>
        <Mono>{path}</Mono>
        <CopyButton text={text} label={path} />
      </div>
      <pre className="well" tabIndex={0}>
        {text}
      </pre>
    </div>
  );
}

function Record({ record }: { record: RawRows[] }) {
  return (
    <div className={css.drawer}>
      {record.map((r) => (
        <Panel key={r.path} path={r.path} text={JSON.stringify(r.rows, null, 2)} />
      ))}
    </div>
  );
}

function Call({ call }: { call: PromptCall }) {
  const id = useId();
  const [tab, setTab] = useState<'system' | 'user'>('system');
  const tabs = [
    ['system', copy.card.system],
    ['user', copy.card.user],
  ] as const;
  const userText = call.turns.map((t) => t.content).join('\n\n');
  return (
    <div className={css.call}>
      <p className={css.callHead}>
        <span className={css.attempt}>{attemptLabel(call.attempt)}</span>
        <ProviderBadge badge={providerBadge(call.provider)} model={call.model} />
        {call.attempt > 1 && <span className={css.note}>{copy.card.repairTurn}</span>}
      </p>
      <div className={css.tabBar}>
        <div
          role="tablist"
          aria-label={copy.card.messages}
          className={css.tabs}
          onKeyDown={(e) => {
            if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
            const next = tab === 'system' ? 'user' : 'system';
            setTab(next);
            document.getElementById(`${id}-tab-${next}`)?.focus();
          }}
        >
          {tabs.map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              id={`${id}-tab-${key}`}
              aria-selected={tab === key}
              aria-controls={`${id}-panel-${key}`}
              tabIndex={tab === key ? 0 : -1}
              onClick={() => setTab(key)}
            >
              {label}
            </button>
          ))}
        </div>
        <CopyButton text={tab === 'system' ? call.system : userText} label={tab === 'system' ? copy.card.system : copy.card.user} />
      </div>
      <div role="tabpanel" id={`${id}-panel-system`} aria-labelledby={`${id}-tab-system`} hidden={tab !== 'system'}>
        <pre className="well" tabIndex={0} data-testid="prompt-system">
          {call.system}
        </pre>
      </div>
      <div
        role="tabpanel"
        id={`${id}-panel-user`}
        aria-labelledby={`${id}-tab-user`}
        hidden={tab !== 'user'}
        data-testid="prompt-user"
        className={css.turns}
      >
        {call.turns.map((turn, i) => (
          <div key={i} className={css.turn}>
            <span className="datalabel">{turn.role === 'assistant' ? copy.live.assistantTurn : copy.live.userTurn}</span>
            <pre className="well" tabIndex={0}>
              {turn.content}
            </pre>
          </div>
        ))}
      </div>
    </div>
  );
}

function Prompts({ title, set, testId, notCalled }: { title: string; set: PromptSet; testId: string; notCalled: string }) {
  return (
    <section className={css.promptSet} data-testid={testId}>
      <h4 className={css.promptTitle}>{title}</h4>
      {set.state === 'recorded' && set.calls.map((call) => <Call key={call.attempt} call={call} />)}
      {set.state === 'not_recorded' && (
        <p className={css.note} data-testid="prompt-not-recorded">
          {promptNotRecorded(PROMPTS_RECORDED_SINCE)}
        </p>
      )}
      {set.state === 'changed' && <p className={css.note}>{copy.run.changed}</p>}
      {set.state === 'not_called' && <p className={css.note}>{notCalled}</p>}
    </section>
  );
}

export function ResultCard({ card, threshold, land }: { card: Card; threshold: number; land: boolean }) {
  const [open, setOpen] = useState<'record' | 'prompt' | null>(null);
  const id = useId();
  const [first, ...rest] = card.reasons;
  const toggle = (which: 'record' | 'prompt') => setOpen((now) => (now === which ? null : which));
  return (
    <article className={css.card} data-testid="result-card" data-verdict={card.verdict}>
      <header className={css.head}>
        <p className={css.headLabel}>
          <span className="datalabel">{copy.live.question}</span>
          <Mono>{card.itemId}</Mono>
        </p>
        <h2 className={css.question}>{card.question}</h2>
      </header>

      <div className={css.verdict}>
        <div className={css.stamp}>
          <VerdictStamp verdict={card.verdict} size="lg" land={land} />
        </div>
        <div className={css.reason}>
          <p className={css.headline} data-testid="card-headline">
            {card.headline}
          </p>
          {first && first.sentence !== null && <Mono>{first.code}</Mono>}
          {card.error && (
            <p className={css.error}>
              <span className="datalabel">{copy.run.errorLabel}</span>
              <code>{card.error}</code>
            </p>
          )}
        </div>
      </div>

      {(rest.length > 0 || card.hits.length > 0) && (
        <div className={css.flags}>
          {rest.length > 0 && (
            <section>
              <h3 className={css.h}>{copy.live.alsoFlagged}</h3>
              <ul className={css.also}>
                {rest.map((r) => (
                  <li key={r.code}>
                    <span>{r.sentence ? alsoLine(r.sentence) : r.code}</span>
                    {r.sentence && <Mono>{r.code}</Mono>}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {card.hits.length > 0 && (
            <section>
              <h3 className={css.h}>{copy.card.hitsTitle}</h3>
              <ul className={css.hits}>
                {card.hits.map((h, i) => (
                  <li key={`${h.pattern_id}-${i}`}>
                    <q>{shownSpan(card.answerText, h.span)}</q>
                    <Mono>{h.pattern_id}</Mono>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}

      <section className={css.section}>
        <h3 className={css.h}>{copy.card.scoresTitle}</h3>
        {card.scores.length === 0 ? (
          <p className={css.note}>{copy.card.judgeNoScore}</p>
        ) : (
          <ul className={css.scores}>
            {card.scores.map((line) => (
              <ScoreRow key={line.dimension} line={line} threshold={threshold} />
            ))}
          </ul>
        )}
      </section>

      {card.excerpts.length > 0 && <ExcerptList kind={card.excerptsKind} excerpts={card.excerpts} labelled={card.labelled} />}

      {card.withheld ? (
        <WithheldAnswer card={card} />
      ) : (
        <section className={css.section}>
          <h3 className={css.h}>{copy.live.answer}</h3>
          {card.refusal && <p className={css.note}>{copy.card.refusal}</p>}
          {card.answerText !== null && <AnswerText text={card.answerText} card={card} />}
        </section>
      )}

      <div className={css.toggles}>
        <button
          type="button"
          className="button button--quiet"
          data-testid="show-record"
          aria-expanded={open === 'record'}
          aria-controls={`${id}-record`}
          onClick={() => toggle('record')}
        >
          <Glyph name="chevron" size={14} />
          {open === 'record' ? copy.card.hideRecord : copy.card.showRecord}
        </button>
        <button
          type="button"
          className="button button--quiet"
          data-testid="show-prompt"
          aria-expanded={open === 'prompt'}
          aria-controls={`${id}-prompt`}
          onClick={() => toggle('prompt')}
        >
          <Glyph name="chevron" size={14} />
          {open === 'prompt' ? copy.card.hidePrompt : copy.card.showPrompt}
        </button>
      </div>
      <div id={`${id}-record`} hidden={open !== 'record'}>
        {open === 'record' && <Record record={card.record} />}
      </div>
      <div id={`${id}-prompt`} hidden={open !== 'prompt'}>
        {open === 'prompt' && (
          <div className={css.drawer}>
            <Prompts
              title={copy.card.advisorCall}
              set={card.prompts.advisor}
              testId="prompt-advisor"
              notCalled={card.kind === 'eval' ? copy.stages.advisorEval : copy.card.noCall}
            />
            <Prompts title={copy.card.judgeCall} set={card.prompts.judge} testId="prompt-judge" notCalled={copy.card.noCall} />
          </div>
        )}
      </div>

      <footer className={css.foot}>
        <ProviderBadge badge={providerBadge(card.provider)} />
        {card.models.advisor && (
          <span>
            <span className="datalabel">{copy.models.advisor}</span> <Mono>{card.models.advisor}</Mono>
          </span>
        )}
        {card.models.judge && (
          <span>
            <span className="datalabel">{copy.models.judge}</span> <Mono>{card.models.judge}</Mono>
          </span>
        )}
      </footer>
    </article>
  );
}
