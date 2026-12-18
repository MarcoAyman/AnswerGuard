import { describe, expect, it } from 'vitest';
import { copy } from '../copy';
import { ASK_MAX, askMessage, askReducer, canSubmit, questionLength, type AskState } from './live';
import type { RunOnOption } from './runOn';

const on: RunOnOption = { value: 'ollama', label: 'Local Ollama', enabled: true, reason: null };
const off: RunOnOption = { ...on, enabled: false, reason: 'No NVIDIA key on this machine.' };
const idle: AskState = { kind: 'idle' };
const submitting: AskState = { kind: 'submitting' };

describe('the ask flow (POST /api/ask, then polling)', () => {
  it('202 starts the new run', () => {
    expect(askReducer(submitting, { type: 'answer', result: { ok: true, runId: 'r1' } })).toEqual({
      kind: 'running',
      runId: 'r1',
    });
  });
  it('409 points at the run that is still live', () => {
    const s = askReducer(submitting, { type: 'answer', result: { ok: false, status: 409, runId: 'r0', detail: '' } });
    expect(s).toEqual({ kind: 'busy', runId: 'r0' });
    expect(askMessage(s)).toBe(copy.ask.busy);
  });
  it('clears the busy note once the other run stops', () => {
    const busy: AskState = { kind: 'busy', runId: 'r0' };
    expect(askReducer(busy, { type: 'progress', runId: 'r0', status: 'running' })).toBe(busy);
    expect(askReducer(busy, { type: 'progress', runId: 'r9', status: 'done' })).toBe(busy);
    expect(askReducer(busy, { type: 'progress', runId: 'r0', status: 'done' })).toEqual({ kind: 'idle' });
  });
  it("400 shows the server's own sentence", () => {
    const result = { ok: false, status: 400, runId: null, detail: 'The question is empty.' } as const;
    expect(askMessage(askReducer(submitting, { type: 'answer', result }))).toBe('The question is empty.');
  });
  it('an unreachable server is an error, never a pretend run', () => {
    expect(askReducer(submitting, { type: 'unreachable' })).toEqual({ kind: 'rejected', message: copy.states.error });
  });
  it('finishes only when its own run stops running', () => {
    const running: AskState = { kind: 'running', runId: 'r1' };
    expect(askReducer(running, { type: 'progress', runId: 'r1', status: 'running' })).toBe(running);
    expect(askReducer(running, { type: 'progress', runId: 'r9', status: 'done' })).toBe(running);
    expect(askReducer(running, { type: 'progress', runId: 'r1', status: 'failed' })).toEqual({
      kind: 'finished',
      runId: 'r1',
      status: 'failed',
    });
    expect(askMessage(running)).toBe(copy.ask.started);
  });
  it('ignores a second submit while one is in flight', () => {
    expect(askReducer(submitting, { type: 'submit' })).toBe(submitting);
    expect(askReducer(idle, { type: 'submit' })).toEqual(submitting);
  });
});

describe('the submit button', () => {
  it('needs a non-blank question within the limit and an enabled provider', () => {
    expect(canSubmit('How much can I contribute to an IRA for 2024?', idle, on)).toBe(true);
    expect(canSubmit('   ', idle, on)).toBe(false);
    expect(canSubmit('x'.repeat(ASK_MAX), idle, on)).toBe(true);
    expect(canSubmit('x'.repeat(ASK_MAX + 1), idle, on)).toBe(false);
    expect(canSubmit('q', idle, off)).toBe(false);
    expect(canSubmit('q', idle, undefined)).toBe(false);
    expect(canSubmit('q', { kind: 'running', runId: 'r' }, on)).toBe(false);
  });
  it("counts characters as the server's len() does", () => {
    expect(questionLength('💶💶')).toBe(2);
  });
});
