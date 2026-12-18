/** The Ask flow of the Live run view as a pure state machine (spec section 6, POST /api/ask; section 7), so every
 * state is unit-tested without a browser. The view dispatches; polling reports progress. */

import type { AskResult } from '../api/client';
import type { RunStatus } from '../api/types';
import { copy } from '../copy';
import type { RunOnOption } from './runOn';

/** The server's limit (api.py MAX_QUESTION), counted in code points as Python's len() counts. */
export const ASK_MAX = 2000;
export const questionLength = (question: string): number => [...question].length;

export type AskState =
  | { kind: 'idle' }
  | { kind: 'submitting' }
  | { kind: 'running'; runId: string }
  | { kind: 'finished'; runId: string; status: 'done' | 'failed' }
  | { kind: 'busy'; runId: string | null }
  | { kind: 'rejected'; message: string };

export type AskEvent =
  | { type: 'submit' }
  | { type: 'answer'; result: AskResult }
  | { type: 'unreachable' }
  | { type: 'progress'; runId: string; status: RunStatus }
  | { type: 'reset' };

export function askReducer(state: AskState, event: AskEvent): AskState {
  switch (event.type) {
    case 'submit':
      return state.kind === 'submitting' || state.kind === 'running' ? state : { kind: 'submitting' };
    case 'answer': {
      if (state.kind !== 'submitting') return state;
      const r = event.result;
      if (r.ok) return { kind: 'running', runId: r.runId };
      if (r.status === 409) return { kind: 'busy', runId: r.runId };
      return { kind: 'rejected', message: r.detail || copy.states.error };
    }
    case 'unreachable':
      return state.kind === 'submitting' ? { kind: 'rejected', message: copy.states.error } : state;
    case 'progress':
      if (state.kind === 'busy' && state.runId === event.runId && event.status !== 'running') return { kind: 'idle' };
      if (state.kind !== 'running' || state.runId !== event.runId || event.status === 'running') return state;
      return { kind: 'finished', runId: event.runId, status: event.status };
    case 'reset':
      return { kind: 'idle' };
  }
}

export function canSubmit(question: string, state: AskState, option: RunOnOption | undefined): boolean {
  return (
    question.trim().length > 0 &&
    questionLength(question) <= ASK_MAX &&
    option?.enabled === true &&
    state.kind !== 'submitting' &&
    state.kind !== 'running'
  );
}

/** The status line under the Ask box; null shows nothing. */
export function askMessage(state: AskState): string | null {
  if (state.kind === 'running') return copy.ask.started;
  if (state.kind === 'busy') return copy.ask.busy;
  if (state.kind === 'rejected') return state.message;
  return null;
}
