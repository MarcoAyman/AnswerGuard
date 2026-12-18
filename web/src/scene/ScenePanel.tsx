/** The path every answer takes, as a figure: the dark inset with the 3D scene (or the SVG path under reduced
 * motion or without WebGL), station labels and readouts laid over it, and the six sentences under it. */

import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { copy } from '../copy';
import type { ResultCard } from '../model/cards';
import { STATIONS, sceneFromCard } from '../model/scene';
import type { Layout } from './AssayScene';
import { PathFigure } from './PathFigure';
import { Readout, readout } from './Readout';
import css from './scene.module.css';
import { StationLegend } from './StationLegend';
import { useReducedMotion } from './useReducedMotion';
import { useReplay, type ReplayStatus } from './useReplay';
import { hasWebGL } from './webgl';

const AssayScene = lazy(() => import('./AssayScene'));

export function ScenePanel({
  card,
  playKey,
  onStatus,
  compact = false,
}: {
  card: ResultCard | null;
  playKey: number;
  onStatus?: (status: ReplayStatus) => void;
  /** Beside a stage timeline that already carries the six sentences, the legend is kept for screen readers only. */
  compact?: boolean;
}) {
  const reduced = useReducedMotion();
  const { phase, status } = useReplay(card ? playKey : 0, reduced);
  const state = useMemo(() => (card ? sceneFromCard(card) : null), [card]);
  const [webgl] = useState(hasWebGL);
  const renderer = reduced || !webgl ? 'svg' : 'webgl';
  const [layout, setLayout] = useState<Layout | null>(null);
  const onLayout = useCallback((next: Layout) => setLayout(next), []);
  const kind = card?.kind ?? 'ask';
  useEffect(() => onStatus?.(status), [status, onStatus]);

  const latest = (['gate', 'dials', 'comb'] as const).find((id) => readout(id, state, phase) !== null) ?? null;
  const at = phase.station >= 0 && !phase.moving ? STATIONS[phase.station].id : '';
  const path = <PathFigure state={state} phase={phase} kind={kind} />;
  return (
    <figure className={css.figure} data-testid="scene" data-renderer={renderer} data-phase={status} data-at={at}>
      <div className={css.inset} role="img" aria-label={copy.path.label}>
        {renderer === 'svg' ? (
          path
        ) : (
          <>
            <Suspense fallback={path}>
              <div className={css.canvas}>
                <AssayScene state={state} phase={phase} kind={kind} onLayout={onLayout} />
              </div>
            </Suspense>
            {layout && (
              <div className={css.labels} data-mode={layout.mode} aria-hidden="true">
                {STATIONS.map((s, i) => (
                  <div key={s.id}>
                    <span
                      className={css.label}
                      data-testid={s.physical ? 'station-label' : 'marker-label'}
                      data-physical={s.physical}
                      data-current={status === 'playing' && phase.station === i ? 'true' : undefined}
                      style={{ left: `${layout.at[s.id].x * 100}%`, top: `${layout.at[s.id].y * 100}%` }}
                    >
                      {s.title}
                    </span>
                    <div className={css.foot} data-station={s.id} data-latest={latest === s.id} style={{ left: `${layout.at[s.id].footX * 100}%`, top: `${layout.at[s.id].footY * 100}%` }}>
                      <Readout id={s.id} state={state} phase={phase} />
                    </div>
                  </div>
                ))}
              </div>
            )}
            {card && state?.slipLine && (
              <p className={css.slipTag} aria-hidden="true">
                <span className={css.slipLine}>{state.slipLine}</span>
                <code>{card.itemId}</code>
              </p>
            )}
          </>
        )}
      </div>
      <figcaption className={compact ? 'visually-hidden' : undefined}>
        <StationLegend kind={kind} phase={phase} playing={status === 'playing'} />
      </figcaption>
    </figure>
  );
}
