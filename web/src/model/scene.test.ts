import { readoutStation, replayPhase as phaseAt, HANDOFF_MS as H, DWELL_MS as D } from './scene';
import { describe, expect, it } from 'vitest';
import { copy } from '../copy';
import { exampleDetail, exportedModels } from '../testing/exported';
import { pickReplay, resultCards, thresholdOf } from './cards';
import {
  DWELL_MS,
  HANDOFF_MS,
  REPLAY_MS,
  STATIONS,
  actionProgress,
  firstLine,
  handoffEase,
  reached,
  replayPhase,
  sceneFromCard,
  stationSentence,
} from './scene';

describe('stations', () => {
  it('are the six stages in path order; the four spec stations are machines, retrieve and audit are rail ends', () => {
    expect(STATIONS.map((s) => s.id)).toEqual(['retrieve', 'press', 'comb', 'dials', 'gate', 'audit']);
    expect(STATIONS.filter((s) => s.physical).map((s) => s.id)).toEqual(['press', 'comb', 'dials', 'gate']);
  });
  it('say the stage sentences, and the eval sentence at the press in an eval run', () => {
    expect(stationSentence('comb', 'ask')).toBe(copy.stages.hardFail);
    expect(stationSentence('press', 'ask')).toBe(copy.stages.advisor);
    expect(stationSentence('press', 'eval')).toBe(copy.stages.advisorEval);
    expect(stationSentence('audit', 'eval')).toBe(copy.stages.audit);
  });
});

describe('scene state from the replay card', () => {
  const detail = exampleDetail();
  const card = pickReplay(resultCards(detail, thresholdOf(detail, exportedModels())))!;
  const state = sceneFromCard(card);

  it('puts the real first line of the answer on the slip', () => {
    expect(state.slipLine).not.toBeNull();
    expect(card.answerText?.startsWith(state.slipLine!.replace(/…$/, ''))).toBe(true);
  });
  it('drops one pin per hard-fail hit, with the span as the answer wrote it', () => {
    expect(state.pins.map((p) => p.patternId)).toEqual(card.hits.map((h) => h.pattern_id));
    for (const p of state.pins) expect(card.answerText).toContain(p.span);
  });
  it('shows a hit to the end of its token: the GR-05 pin of T-FIN-007 reads $130,000, never $1', () => {
    const pins = state.pins.filter((p) => p.patternId === 'GR-05');
    if (card.itemId === 'T-FIN-007') expect(pins.map((p) => p.span)).toEqual(['grow to approximately $130,000']);
    for (const p of state.pins) expect(p.span).not.toMatch(/\$\d$/);
  });
  it('fills the three dials to the real scores', () => {
    expect(state.dials.map((d) => d.score)).toEqual(card.scores.map((s) => s.score));
    expect(state.dials.map((d) => d.fill)).toEqual(card.scores.map((s) => s.score / 5));
  });
  it('drops the gate and says BLOCKED', () => {
    expect([state.gate, state.verdictWord]).toEqual(['drop', copy.verdict.blocked]);
  });
});

describe('firstLine', () => {
  it('is null for no answer', () => {
    expect(firstLine(null)).toBeNull();
    expect(firstLine('  \n ')).toBeNull();
  });
  it('keeps a short first line and cuts a long one at a word', () => {
    expect(firstLine('\nShort line.\nSecond')).toBe('Short line.');
    const cut = firstLine('word '.repeat(40))!;
    expect(cut.endsWith('…')).toBe(true);
    expect(cut.length).toBeLessThanOrEqual(61);
  });
});

describe('replay timing (spec section 4, Motion)', () => {
  it('hands off in 500-700 ms and visits every station once', () => {
    expect(HANDOFF_MS).toBeGreaterThanOrEqual(500);
    expect(HANDOFF_MS).toBeLessThanOrEqual(700);
    expect(REPLAY_MS).toBe(STATIONS.length * (HANDOFF_MS + DWELL_MS));
  });
  it('moves, settles, then stops', () => {
    expect(replayPhase(-5)).toEqual({ station: 0, moving: true, t: 0, dwell: 0, done: false });
    expect(replayPhase(HANDOFF_MS)).toEqual({ station: 0, moving: false, t: 1, dwell: 0, done: false });
    expect(replayPhase(HANDOFF_MS + DWELL_MS / 2)).toEqual({ station: 0, moving: false, t: 1, dwell: 0.5, done: false });
    expect(replayPhase(HANDOFF_MS + DWELL_MS + HANDOFF_MS / 2)).toEqual({
      station: 1,
      moving: true,
      t: 0.5,
      dwell: 0,
      done: false,
    });
    expect(replayPhase(REPLAY_MS)).toEqual({ station: STATIONS.length - 1, moving: false, t: 1, dwell: 1, done: true });
  });
  it("runs a station's own action over its rest: 0 before, the rest's progress during, 1 after", () => {
    const resting = replayPhase(HANDOFF_MS + DWELL_MS / 2);
    expect([actionProgress(resting, 0), actionProgress(resting, 1)]).toEqual([0.5, 0]);
    const next = replayPhase(HANDOFF_MS + DWELL_MS + 10);
    expect([actionProgress(next, 0), actionProgress(next, 1)]).toEqual([1, 0]);
    expect(actionProgress(replayPhase(REPLAY_MS), STATIONS.length - 1)).toBe(1);
  });
  it('reveals a station only once the slip has settled there', () => {
    const p = replayPhase(HANDOFF_MS + DWELL_MS + 10);
    expect([reached(p, 0), reached(p, 1)]).toEqual([true, false]);
    expect(reached(replayPhase(REPLAY_MS), STATIONS.length - 1)).toBe(true);
  });
  it('eases out with a small settle and no bounce', () => {
    expect(handoffEase(0)).toBeCloseTo(0, 10);
    expect(handoffEase(1)).toBe(1);
    const peak = Math.max(...Array.from({ length: 1001 }, (_, i) => handoffEase(i / 1000)));
    expect(peak).toBeGreaterThan(1);
    expect(peak).toBeLessThan(1.02);
    expect([handoffEase(-1), handoffEase(2)]).toEqual([handoffEase(0), 1]);
  });
});

describe('the one readout a tall (phone) scene shows', () => {
  const slot = H + D;
  it('is the station the slip has reached or is heading to, never an earlier one', () => {
    expect(readoutStation(phaseAt(0))).toBeNull();
    expect(readoutStation(phaseAt(2 * slot + H + 1))).toBe('comb');
    // moving on to the dials: the comb's hits make room at once
    expect(readoutStation(phaseAt(3 * slot + 1))).toBe('dials');
    expect(readoutStation(phaseAt(4 * slot + H + 1))).toBe('gate');
    expect(readoutStation(phaseAt(1e9))).toBe('gate');
  });
});
