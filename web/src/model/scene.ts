/** The Assay scene's state (spec section 4, 3D scene): what the slip, the comb's pins, the judge's three dials and
 * the gate show for one result card, and where the slip is at a given replay time. The R3F scene and the SVG
 * fallback both draw from this, so they show the same stations and states. No React, no three. */

import { DIMENSIONS, type Dimension, type RunKind } from '../api/types';
import { DIMENSION_LABEL, copy } from '../copy';
import type { ResultCard } from './cards';
import { shownSpan } from './reasons';

export type StationId = 'retrieve' | 'press' | 'comb' | 'dials' | 'gate' | 'audit';

export interface Station {
  id: StationId;
  title: string;
  /** The four spec stations are machines on the rail. Retrieve and audit are markers at its two ends. */
  physical: boolean;
}

export const STATIONS: readonly Station[] = [
  { id: 'retrieve', title: copy.stageTitle.retrieve, physical: false },
  { id: 'press', title: copy.stageTitle.advise, physical: true },
  { id: 'comb', title: copy.stageTitle.hard_fail, physical: true },
  { id: 'dials', title: copy.stageTitle.judge, physical: true },
  { id: 'gate', title: copy.stageTitle.decide, physical: true },
  { id: 'audit', title: copy.stationAudit, physical: false },
];

const SENTENCE: Record<StationId, string> = {
  retrieve: copy.stages.retrieve,
  press: copy.stages.advisor,
  comb: copy.stages.hardFail,
  dials: copy.stages.judge,
  gate: copy.stages.gate,
  audit: copy.stages.audit,
};

export const stationSentence = (id: StationId, kind: RunKind): string =>
  id === 'press' && kind === 'eval' ? copy.stages.advisorEval : SENTENCE[id];

export interface Pin {
  patternId: string;
  span: string;
}

export interface Dial {
  dimension: Dimension;
  label: string;
  score: number | null;
  /** 0..1: the arc filled when the slip reaches the dials. */
  fill: number;
  passes: boolean | null;
}

export interface SceneState {
  slipLine: string | null;
  pins: Pin[];
  dials: Dial[];
  gate: 'open' | 'drop';
  verdictWord: string;
}

/** Teeth on the comb. A hit drops the first teeth, one per hit; more hits than teeth add teeth. */
export const COMB_TEETH = 7;
export const SLIP_CHARS = 60;

/** The answer's first non-empty line, cut at a word boundary to fit the slip. */
export function firstLine(text: string | null, max: number = SLIP_CHARS): string | null {
  const line = text
    ?.split('\n')
    .map((l) => l.trim())
    .find((l) => l.length > 0);
  if (!line) return null;
  if (line.length <= max) return line;
  const cut = line.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return (space > max / 2 ? cut.slice(0, space) : cut).trimEnd() + '…';
}

export function sceneFromCard(card: ResultCard): SceneState {
  const byDimension = new Map(card.scores.map((s) => [s.dimension, s]));
  return {
    slipLine: firstLine(card.answerText),
    pins: card.hits.map((h) => ({ patternId: h.pattern_id, span: shownSpan(card.answerText, h.span) })),
    dials: DIMENSIONS.map((d) => {
      const s = byDimension.get(d);
      return {
        dimension: d,
        label: DIMENSION_LABEL[d],
        score: s?.score ?? null,
        fill: s ? s.score / 5 : 0,
        passes: s ? s.passes : null,
      };
    }),
    gate: card.verdict === 'delivered' ? 'open' : 'drop',
    verdictWord: card.verdict === 'delivered' ? copy.verdict.delivered : copy.verdict.blocked,
  };
}

/** Station handoffs take 500-700 ms with a settle (spec section 4, Motion); the slip then rests at the station. */
export const HANDOFF_MS = 600;
/** The rest at a station: long enough for its action (pin drop, dial sweep, shutter) to play and be read. */
export const DWELL_MS = 700;
export const REPLAY_MS = STATIONS.length * (HANDOFF_MS + DWELL_MS);

export interface ReplayPhase {
  /** Index into STATIONS: the station the slip is moving to, or resting at. */
  station: number;
  moving: boolean;
  /** 0..1 progress of the current handoff (1 while resting). */
  t: number;
  /** 0..1 progress of the rest at the station (0 while moving, 1 when the replay is over). */
  dwell: number;
  done: boolean;
}

export function replayPhase(elapsedMs: number): ReplayPhase {
  const ms = Math.max(0, elapsedMs);
  if (ms >= REPLAY_MS) return { station: STATIONS.length - 1, moving: false, t: 1, dwell: 1, done: true };
  const slot = HANDOFF_MS + DWELL_MS;
  const station = Math.floor(ms / slot);
  const within = ms - station * slot;
  return within < HANDOFF_MS
    ? { station, moving: true, t: within / HANDOFF_MS, dwell: 0, done: false }
    : { station, moving: false, t: 1, dwell: (within - HANDOFF_MS) / DWELL_MS, done: false };
}

/** The one station whose readout a tall scene has room for: the last of comb, dials and gate that the slip has
 * reached or is heading to. An earlier station's readout makes room as soon as the slip moves on. */
export function readoutStation(phase: ReplayPhase): 'comb' | 'dials' | 'gate' | null {
  const order = ['gate', 'dials', 'comb'] as const;
  return order.find((id) => STATIONS.findIndex((s) => s.id === id) <= phase.station) ?? null;
}

/** Has the slip settled at (or passed) station i, so the station shows its result? */
export const reached = (phase: ReplayPhase, i: number): boolean =>
  i < phase.station || (i === phase.station && !phase.moving);

/** 0..1 progress of station i's own action (press closing, pin falling, dial sweeping, shutter moving): 0 until
 * the slip settles there, the rest's progress while it rests there, 1 once it has moved on. */
export const actionProgress = (phase: ReplayPhase, i: number): number =>
  i < phase.station ? 1 : i === phase.station && !phase.moving ? phase.dwell : 0;

/** The handoff curve: ease-out that runs at most 1.25 % past the mark and settles back. Never a bounce. */
export function handoffEase(t: number): number {
  const c1 = 0.6;
  const c3 = c1 + 1;
  const u = Math.min(1, Math.max(0, t)) - 1;
  return 1 + c3 * u ** 3 + c1 * u ** 2;
}
