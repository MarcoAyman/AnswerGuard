/** What a station found, in words, shown beside it once its action has played: the comb's hits, the judge's three
 * scores, the gate's verdict. Used by the 3D label layer and by the SVG path. Never the VerdictStamp and never the
 * score-* test ids: those belong to the result strip and the result card. */

import { Glyph } from '../components/Glyph';
import { copy, scoreOf } from '../copy';
import { actionProgress, type ReplayPhase, type SceneState, type StationId } from '../model/scene';
import css from './scene.module.css';
import { GATE_RESTS, dialSweep, pinFall } from './timing';

const INDEX: Record<StationId, number> = { retrieve: 0, press: 1, comb: 2, dials: 3, gate: 4, audit: 5 };

export function readout(id: StationId, state: SceneState | null, phase: ReplayPhase): React.ReactNode {
  if (!state) return null;
  const p = actionProgress(phase, INDEX[id]);
  if (id === 'comb') {
    const landed = state.pins.filter((_, k) => pinFall(p, k) >= 1);
    if (landed.length === 0) return null;
    return (
      <ul className={css.readout}>
        {landed.map((pin, k) => (
          <li key={`${pin.patternId}-${k}`} className={css.hit}>
            <i className={css.hitMark} />
            <code>{pin.patternId}</code>
            <q className={css.hitSpan}>{pin.span}</q>
          </li>
        ))}
      </ul>
    );
  }
  if (id === 'dials') {
    const settled = state.dials.filter((d, k) => d.score !== null && dialSweep(p, k) >= 1);
    if (settled.length === 0) return null;
    return (
      <ul className={css.readout}>
        {settled.map((d) => (
          <li key={d.dimension} className={css.score} data-passes={d.passes}>
            <Glyph name={d.passes ? 'check' : 'stop'} size={13} />
            <span className={css.scoreLabel}>{d.label}</span>
            <span className={css.scoreValue}>{scoreOf(d.score as number)}</span>
            <span className={css.scoreWord}>{d.passes ? copy.verdict.pass : copy.verdict.fail}</span>
          </li>
        ))}
      </ul>
    );
  }
  if (id === 'gate') {
    if (p < GATE_RESTS) return null;
    return (
      <p className={css.gateWord} data-gate={state.gate}>
        <Glyph name={state.gate === 'open' ? 'check' : 'stop'} size={15} />
        <span>{state.verdictWord}</span>
      </p>
    );
  }
  return null;
}

export function Readout({ id, state, phase }: { id: StationId; state: SceneState | null; phase: ReplayPhase }) {
  return <>{readout(id, state, phase)}</>;
}

