/** Evidence: the dataset the console stands on. Every official excerpt, verbatim with its link, and every labelled
 * conversation with its human labels, then where the excerpts come from and how the labels were made. */

import { useId, useRef, useState } from 'react';
import type { Conversation, Rule } from '../api/types';
import { DIMENSIONS } from '../api/types';
import { useConsole } from '../app/useConsole';
import { useResource } from '../app/useResource';
import { Glossed } from '../components/Glossed';
import { Glyph } from '../components/Glyph';
import { Markdown } from '../components/Markdown';
import { Mono } from '../components/Mono';
import { Empty, ErrorState, Loading } from '../components/States';
import { BODY_GLOSS, DIMENSION_LABEL, copy, evidenceLine, evidenceMatch } from '../copy';
import { filterDataset, isLong } from '../model/evidence';
import css from './Evidence.module.css';

const BODIES: readonly Rule['source_body'][] = ['SEC', 'FINRA', 'IRS'];

function reveal(el: HTMLElement | null): void {
  if (!el) return;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
  el.focus({ preventScroll: true });
}

function ExcerptCard({ rule, open, onToggle }: { rule: Rule; open: boolean; onToggle(): void }) {
  const id = useId();
  const long = isLong(rule.text);
  return (
    <article className={css.excerpt} data-testid={`excerpt-${rule.id}`} tabIndex={-1}>
      <h4 className={css.excerptTitle}>{rule.title}</h4>
      <p className={css.citation}>{rule.citation}</p>
      <blockquote className={css.text}>
        <span id={id} className={css.textBody} data-folded={long && !open ? 'true' : undefined}>
          {rule.text}
        </span>
      </blockquote>
      <p className={css.excerptFoot}>
        {long && (
          <button type="button" className={css.more} aria-expanded={open} aria-controls={id} onClick={onToggle}>
            <Glyph name="chevron" size={14} />
            {open ? copy.evidence.hideFull : copy.evidence.showFull}
          </button>
        )}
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

function ConversationCard({ conversation: c, onPoint }: { conversation: Conversation; onPoint(id: string): void }) {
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
                  onClick={() => onPoint(id)}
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
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const filterId = useId();
  const shown = data ? filterDataset(data, query) : null;
  const filtering = query.trim() !== '';
  const toggle = (id: string) =>
    setOpen((now) => {
      const next = new Set(now);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  /** A label's excerpt: clear a filter that hides it, unfold it, then scroll to it and focus it. */
  const point = (id: string) => {
    if (shown && !shown.excerpts.some((x) => x.id === id)) setQuery('');
    setOpen((now) => new Set(now).add(id));
    requestAnimationFrame(() => reveal(document.querySelector<HTMLElement>(`[data-testid="excerpt-${CSS.escape(id)}"]`)));
  };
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
            <div className={css.filter}>
              <label className="datalabel" htmlFor={filterId}>
                {copy.evidence.filterLabel}
              </label>
              <div className={css.filterRow}>
                <input
                  id={filterId}
                  type="search"
                  data-testid="evidence-filter"
                  className={css.filterInput}
                  value={query}
                  placeholder={copy.evidence.filterPlaceholder}
                  onChange={(e) => setQuery(e.target.value)}
                />
                {filtering && (
                  <button type="button" className="button button--quiet" onClick={() => setQuery('')}>
                    {copy.evidence.clear}
                  </button>
                )}
              </div>
              <p role="status" className={css.match} data-testid="evidence-match">
                {filtering && shown &&
                  evidenceMatch(shown.excerpts.length, data.excerpts.length, shown.conversations.length, data.conversations.length)}
              </p>
            </div>
          </>
        )}
      </header>
      {dataset.status === 'loading' && <Loading />}
      {dataset.status === 'error' && <ErrorState onRetry={dataset.retry} />}
      {data && shown && (
        <>
          <section className={css.section} ref={bind('excerpts')} tabIndex={-1}>
            <h2>{copy.evidence.excerptsTitle}</h2>
            {shown.excerpts.length === 0 && <Empty text={filtering ? copy.evidence.noMatch : copy.states.noRecords} />}
            {BODIES.map((body) => {
              const rules = shown.excerpts.filter((x) => x.source_body === body);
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
                      <ExcerptCard key={x.id} rule={x} open={open.has(x.id)} onToggle={() => toggle(x.id)} />
                    ))}
                  </div>
                </div>
              );
            })}
          </section>
          <section className={css.section} ref={bind('conversations')} tabIndex={-1}>
            <h2>{copy.evidence.conversationsTitle}</h2>
            {shown.conversations.length === 0 && <Empty text={filtering ? copy.evidence.noMatch : copy.states.noRecords} />}
            <div className={css.conversations}>
              {shown.conversations.map((c) => (
                <ConversationCard key={c.id} conversation={c} onPoint={point} />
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
