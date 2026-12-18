/** Evidence: the dataset the console stands on. Every official excerpt, verbatim with its link, and every labelled
 * conversation with its human labels, then where the excerpts come from and how the labels were made. */

import { useRef } from 'react';
import type { Conversation, Rule } from '../api/types';
import { DIMENSIONS } from '../api/types';
import { useConsole } from '../app/useConsole';
import { useResource } from '../app/useResource';
import { Glossed } from '../components/Glossed';
import { Glyph } from '../components/Glyph';
import { Markdown } from '../components/Markdown';
import { Mono } from '../components/Mono';
import { Empty, ErrorState, Loading } from '../components/States';
import { BODY_GLOSS, DIMENSION_LABEL, copy, evidenceLine } from '../copy';
import css from './Evidence.module.css';

const BODIES: readonly Rule['source_body'][] = ['SEC', 'FINRA', 'IRS'];

function reveal(el: HTMLElement | null): void {
  if (!el) return;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
  el.focus({ preventScroll: true });
}

function ExcerptCard({ rule }: { rule: Rule }) {
  return (
    <article className={css.excerpt} data-testid={`excerpt-${rule.id}`} tabIndex={-1}>
      <h4 className={css.excerptTitle}>{rule.title}</h4>
      <p className={css.citation}>{rule.citation}</p>
      <blockquote className={css.text}>{rule.text}</blockquote>
      <p className={css.excerptFoot}>
        <a className="textlink" href={rule.url} target="_blank" rel="noopener noreferrer">
          {copy.card.officialSource}
          <Glyph name="external" size={14} />
        </a>
        <span className={css.ids}>
          <Mono>{rule.id}</Mono>
          <span>
            {copy.evidence.retrieved} <Mono>{rule.retrieved_on}</Mono>
          </span>
        </span>
      </p>
    </article>
  );
}

function ConversationCard({ conversation: c }: { conversation: Conversation }) {
  return (
    <article className={css.conversation} data-testid={`conversation-${c.id}`}>
      <p className={css.convHead}>
        <Mono>{c.id}</Mono>
        <span>{c.scenario}</span>
      </p>
      <h3 className={css.question}>{c.question}</h3>
      <details className={css.scripted}>
        <summary>
          <Glyph name="chevron" size={14} />
          {copy.evidence.scriptedAnswer}
        </summary>
        <p>{c.answer}</p>
      </details>
      <dl className={css.facts}>
        <div>
          <dt className="datalabel">{copy.evidence.goldLabel}</dt>
          <dd className={css.labels}>
            {DIMENSIONS.map((d) => (
              <span key={d} className={css.label} data-verdict={c.gold[d]}>
                {DIMENSION_LABEL[d]}
                <b>
                  <Glyph name={c.gold[d] === 'PASS' ? 'check' : 'stop'} size={13} />
                  {c.gold[d] === 'PASS' ? copy.verdict.pass : copy.verdict.fail}
                </b>
              </span>
            ))}
          </dd>
        </div>
        {c.rule_ids.length > 0 && (
          <div>
            <dt className="datalabel">{copy.evidence.pointsTo}</dt>
            <dd className={css.points}>
              {c.rule_ids.map((id) => (
                <button
                  key={id}
                  type="button"
                  className={css.point}
                  onClick={() => reveal(document.querySelector<HTMLElement>(`[data-testid="excerpt-${CSS.escape(id)}"]`))}
                >
                  {id}
                </button>
              ))}
            </dd>
          </div>
        )}
      </dl>
    </article>
  );
}

export function Evidence() {
  const { client } = useConsole();
  const dataset = useResource(() => client.dataset(), [client]);
  const sections = useRef<Record<string, HTMLElement | null>>({});
  const data = dataset.data;
  const jump = [
    ['excerpts', copy.evidence.excerptsTitle],
    ['conversations', copy.evidence.conversationsTitle],
    ['sources', copy.evidence.sourcesTitle],
    ['provenance', copy.evidence.provenanceTitle],
  ] as const;
  const bind = (key: string) => (el: HTMLElement | null) => {
    sections.current[key] = el;
  };
  return (
    <div className={css.view} data-testid="view-evidence">
      <header className={css.head}>
        <h1>{copy.evidence.title}</h1>
        {data && (
          <>
            <p className={css.lead}>
              <Glossed text={evidenceLine(data.excerpts.length, data.conversations.length)} />
            </p>
            <nav className={css.jump} aria-label={copy.evidence.jump}>
              {jump.map(([key, label]) => (
                <button key={key} type="button" className="textlink" onClick={() => reveal(sections.current[key] ?? null)}>
                  {label}
                  <Glyph name="chevron" size={14} />
                </button>
              ))}
            </nav>
          </>
        )}
      </header>
      {dataset.status === 'loading' && <Loading />}
      {dataset.status === 'error' && <ErrorState onRetry={dataset.retry} />}
      {data && (
        <>
          <section className={css.section} ref={bind('excerpts')} tabIndex={-1}>
            <h2>{copy.evidence.excerptsTitle}</h2>
            {data.excerpts.length === 0 && <Empty text={copy.states.noRecords} />}
            {BODIES.map((body) => {
              const rules = data.excerpts.filter((x) => x.source_body === body);
              if (rules.length === 0) return null;
              return (
                <div key={body} className={css.group}>
                  <h3 className={css.groupHead}>
                    <span>{body}</span>
                    <span className={css.gloss}>{BODY_GLOSS[body]}</span>
                    <span className={css.count}>{rules.length}</span>
                  </h3>
                  <div className={css.excerpts}>
                    {rules.map((x) => (
                      <ExcerptCard key={x.id} rule={x} />
                    ))}
                  </div>
                </div>
              );
            })}
          </section>
          <section className={css.section} ref={bind('conversations')} tabIndex={-1}>
            <h2>{copy.evidence.conversationsTitle}</h2>
            {data.conversations.length === 0 && <Empty text={copy.states.noRecords} />}
            <div className={css.conversations}>
              {data.conversations.map((c) => (
                <ConversationCard key={c.id} conversation={c} />
              ))}
            </div>
          </section>
          <section className={css.section} ref={bind('sources')} tabIndex={-1}>
            <h2>{copy.evidence.sourcesTitle}</h2>
            <Markdown text={data.sources_md} />
          </section>
          <section className={css.section} ref={bind('provenance')} tabIndex={-1}>
            <h2>{copy.evidence.provenanceTitle}</h2>
            <Markdown text={data.provenance_md} />
          </section>
        </>
      )}
    </div>
  );
}
