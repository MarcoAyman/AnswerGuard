/** The same six stations without WebGL: used under reduced motion, when the browser has no WebGL, and while the
 * 3D chunk loads. A rail of drawn stations on wide screens, a list on narrow ones. */

import type { RunKind } from '../api/types';
import {
  COMB_TEETH,
  STATIONS,
  actionProgress,
  reached,
  type ReplayPhase,
  type SceneState,
  type StationId,
} from '../model/scene';
import { Readout } from './Readout';
import css from './scene.module.css';
import { GATE_RESTS, dialSweep, gateTravel, pinFall } from './timing';

function arc(cx: number, cy: number, r: number, fill: number): string {
  const from = (225 * Math.PI) / 180;
  const to = from - ((270 * Math.PI) / 180) * fill;
  const x0 = cx + r * Math.cos(from);
  const y0 = cy - r * Math.sin(from);
  const x1 = cx + r * Math.cos(to);
  const y1 = cy - r * Math.sin(to);
  return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${r} ${r} 0 ${fill > 2 / 3 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

function Icon({ id, state, p }: { id: StationId; state: SceneState | null; p: number }) {
  const common = { className: css.icon, viewBox: '0 0 64 48', fill: 'none', 'aria-hidden': true } as const;
  if (id === 'retrieve') {
    return (
      <svg {...common}>
        <path d="M18 12h24v20H18zM22 16h24v20H22zM26 20h24v20H26z" className={css.inkFill} />
        <path d="M31 27h14M31 32h10" />
      </svg>
    );
  }
  if (id === 'press') {
    return (
      <svg {...common}>
        <path d="M14 8h36v6H14zM18 14v26M46 14v26M12 40h40M32 2v6M26 2h12" />
        <path d="M21 22h22v5H21zM32 14v8" />
      </svg>
    );
  }
  if (id === 'comb') {
    const hits = state?.pins.length ?? 0;
    const teeth = Math.max(COMB_TEETH, hits);
    return (
      <svg {...common}>
        <path d="M8 10h48v6H8z" />
        {Array.from({ length: teeth }, (_, k) => {
          const fall = k < hits ? pinFall(p, k) : 0;
          const x = 12 + (k * 40) / (teeth - 1);
          return <path key={k} d={`M${x} ${16 + fall * 14}v12`} className={fall >= 1 ? css.blockStroke : undefined} strokeWidth={fall >= 1 ? 2.5 : 1.5} />;
        })}
        <path d="M6 44h52" className={css.brassStroke} />
      </svg>
    );
  }
  if (id === 'dials') {
    return (
      <svg {...common}>
        {[0, 1, 2].map((k) => {
          const d = state?.dials[k];
          const fill = d && d.score !== null ? d.fill * dialSweep(p, k) : 0;
          const cx = 12 + k * 20;
          return (
            <g key={k}>
              <path d={arc(cx, 26, 7.5, 1)} className={css.trackStroke} strokeWidth="3" />
              {fill > 0.01 && <path d={arc(cx, 26, 7.5, fill)} className={d?.passes ? css.passStroke : css.blockStroke} strokeWidth="3" />}
            </g>
          );
        })}
      </svg>
    );
  }
  if (id === 'gate') {
    const travel = state ? gateTravel(p) : 0;
    const y = state?.gate === 'drop' ? 14 + travel * 12 : 14 - travel * 8;
    return (
      <svg {...common}>
        <path d="M16 44V4h32v40M10 44h44" />
        <path d={`M20 ${y}h24v18H20z`} className={p >= GATE_RESTS && state ? (state.gate === 'drop' ? css.blockFill : css.passFill) : css.inkFill} />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <path d="M14 30h36v10H14zM17 20h36v10H17zM14 10h36v10H14z" className={css.inkFill} />
      <path d="M20 15h14M23 25h14M20 35h14" />
    </svg>
  );
}

export function PathFigure({ state, phase, kind }: { state: SceneState | null; phase: ReplayPhase; kind: RunKind }) {
  // A dropped gate bars the way: the slip stays there while the audit is written.
  const last = state?.gate === 'drop' ? STATIONS.findIndex((s) => s.id === 'gate') : STATIONS.length - 1;
  const at = Math.min(last, Math.max(0, phase.station));
  const slip = state?.slipLine ? (
    <span className={css.pathSlip}>
      <span>{state.slipLine}</span>
    </span>
  ) : null;
  return (
    <div className={css.path} data-kind={kind}>
      <div className={css.pathTrack} aria-hidden="true">
        <div className={css.pathSlipCell} style={{ transform: `translateX(${at * 100}%)` }}>
          {slip}
        </div>
      </div>
      <ol className={css.pathStations}>
        {STATIONS.map((s, i) => (
          <li key={s.id} className={css.pathStation} data-physical={s.physical} data-reached={reached(phase, i)} data-current={phase.station === i}>
            <Icon id={s.id} state={state} p={actionProgress(phase, i)} />
            <div className={css.pathText}>
              <span className={css.pathTitle}>{s.title}</span>
              {at === i && <span className={css.pathSlipInline}>{slip}</span>}
              <Readout id={s.id} state={state} phase={phase} />
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
