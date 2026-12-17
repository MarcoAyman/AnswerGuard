/** Run summaries and the stage timeline, as the views show them. */

import type { RunDetail, RunKind, RunSummary, StageName, StageStatus } from '../api/types';
import { allQuestionsTitle, copy, evalTitle, outcomeLine } from '../copy';

export interface TimelineStep {
  number: number;
  name: StageName;
  title: string;
  sentences: string[];
  status: StageStatus;
  durationS: number | null;
  counts: Record<string, number>;
  provider: string | null;
  model: string | null;
}

const SENTENCES: Record<StageName, (kind: RunKind) => string[]> = {
  load: () => [copy.stages.load],
  retrieve: () => [copy.stages.retrieve],
  advise: (kind) => [kind === 'eval' ? copy.stages.advisorEval : copy.stages.advisor],
  hard_fail: () => [copy.stages.hardFail],
  judge: () => [copy.stages.judge],
  decide: () => [copy.stages.gate, copy.stages.audit],
  evaluate: () => [copy.stages.evaluate],
};

export function stageTimeline(detail: RunDetail): TimelineStep[] {
  return detail.stages.map((s) => ({
    number: s.number,
    name: s.name,
    title: copy.stageTitle[s.name],
    sentences: SENTENCES[s.name](detail.summary.kind),
    status: s.status,
    durationS: s.manifest?.duration_s ?? null,
    counts: s.manifest?.counts ?? {},
    provider: s.manifest?.provider ?? null,
    model: s.manifest?.model ?? null,
  }));
}

export const failingStep = (steps: TimelineStep[]): TimelineStep | null => steps.find((s) => s.status === 'failed') ?? null;
export const latestEval = (runs: RunSummary[]): RunSummary | null =>
  runs.find((r) => r.kind === 'eval' && r.status === 'done') ?? null;
export const exampleRun = (runs: RunSummary[]): RunSummary | null => runs.find((r) => r.is_example) ?? null;
export const day = (iso: string | null): string => (iso ? iso.slice(0, 10) : '');

export function runTitle(s: RunSummary): string {
  if (s.kind === 'eval') return s.n_items !== null ? evalTitle(s.n_items) : copy.run.evalUntitled;
  if (s.question) return s.question;
  return s.n_items !== null ? allQuestionsTitle(s.n_items) : copy.run.askUntitled;
}

export function runOutcome(s: RunSummary): string | null {
  if (s.n_items === null || s.n_blocked === null || s.n_delivered === null) return null;
  return outcomeLine(s.n_blocked, s.n_delivered, s.n_items);
}
