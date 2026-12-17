/** The six stations in words, one sentence each: the scene's text alternative (spec section 3, The path). */

import type { RunKind } from '../api/types';
import { STATIONS, stationSentence, type ReplayPhase } from '../model/scene';
import css from './scene.module.css';

export function StationLegend({ kind, phase, playing }: { kind: RunKind; phase: ReplayPhase; playing: boolean }) {
  return (
    <ol className={css.legend}>
      {STATIONS.map((s, i) => (
        <li
          key={s.id}
          className={css.legendItem}
          data-physical={s.physical}
          aria-current={playing && phase.station === i ? 'step' : undefined}
        >
          <span className={css.legendTitle}>{s.title}</span>
          <span className={css.legendSentence}>{stationSentence(s.id, kind)}</span>
        </li>
      ))}
    </ol>
  );
}
