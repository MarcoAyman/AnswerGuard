/** Ask your own question: the text, where to run it, and one button. The flow itself is model/live.ts. */

import { useId, useState, type Dispatch } from 'react';
import { useConsole } from '../app/useConsole';
import type { AskProvider } from '../api/types';
import { askCounter, copy } from '../copy';
import { ASK_MAX, askMessage, canSubmit, questionLength, type AskEvent, type AskState } from '../model/live';
import { href } from '../model/route';
import { runOnOptions } from '../model/runOn';
import css from './AskForm.module.css';
import { Glyph } from './Glyph';
import { RunOn } from './RunOn';

export function AskForm({ state, dispatch }: { state: AskState; dispatch: Dispatch<AskEvent> }) {
  const { client, models, mode, runs, refreshRuns } = useConsole();
  const id = useId();
  const options = runOnOptions(models, mode, runs);
  const [question, setQuestion] = useState('');
  const [picked, setPicked] = useState<AskProvider | null>(null);
  const value = picked ?? options.find((o) => o.enabled)?.value ?? 'auto';
  const option = options.find((o) => o.value === value);
  const off = mode.kind === 'static';
  const length = questionLength(question);
  const over = length > ASK_MAX;
  const message = askMessage(state);

  const submit = async () => {
    if (!option || !canSubmit(question, state, option)) return;
    dispatch({ type: 'submit' });
    try {
      const result = await client.ask(question, option.value);
      dispatch({ type: 'answer', result });
      if (result.ok) {
        window.location.hash = href({ view: 'live', runId: result.runId });
        void refreshRuns();
      }
    } catch {
      dispatch({ type: 'unreachable' });
    }
  };

  return (
    <form
      className={css.form}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <label className={css.label} htmlFor={`${id}-q`}>
        {copy.ask.label}
      </label>
      <div className={css.field}>
        <textarea
          id={`${id}-q`}
          data-testid="ask-question"
          className={css.question}
          rows={3}
          value={question}
          placeholder={copy.ask.placeholder}
          disabled={off}
          aria-describedby={`${id}-count`}
          aria-invalid={over || undefined}
          onChange={(e) => setQuestion(e.target.value)}
        />
        <p id={`${id}-count`} className={css.counter} data-over={over || undefined}>
          {over && <Glyph name="warning" size={14} />}
          {askCounter(length, ASK_MAX)}
        </p>
      </div>
      <RunOn options={options} value={value} onChange={setPicked} />
      <button
        type="submit"
        className="button button--primary"
        data-testid="ask-submit"
        disabled={!canSubmit(question, state, option)}
      >
        <Glyph name="play" />
        {copy.ask.submit}
      </button>
      <p role="status" className={css.status} data-kind={state.kind}>
        {message}
        {state.kind === 'busy' && state.runId && (
          <a className="textlink" href={href({ view: 'live', runId: state.runId })}>
            {copy.ask.open}
            <Glyph name="chevron" size={14} />
          </a>
        )}
      </p>
    </form>
  );
}
