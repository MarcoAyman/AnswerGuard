/** The Assay scene in 3D (spec section 4): a paper slip rides a brass rail past the advisor press, the hard-fail
 * comb, the judge's three dials and the gate shutter, between a retrieve marker and the audit ledger. Everything
 * it shows comes from SceneState and ReplayPhase. It draws on demand only: one frame per phase change, none
 * while idle. Matte materials, one key light, a fixed camera, palette colours only. Its own lazy chunk. */

import { Canvas, useThree } from '@react-three/fiber';
import { useCallback, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from 'react';
import { Color, PerspectiveCamera, Vector3, type CanvasTexture } from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { RunKind } from '../api/types';
import {
  COMB_TEETH,
  STATIONS,
  actionProgress,
  handoffEase,
  type ReplayPhase,
  type SceneState,
  type StationId,
} from '../model/scene';
import { PALETTE } from '../styles/tokens';
import { slipTexture } from './slipTexture';
import { GATE_RESTS, dialSweep, gateTravel, pinFall, span } from './timing';

/** Per station, as fractions of the inset: where its label goes and where its readout goes. */
export interface Layout {
  /** 'above': labels over the machines, readouts on the floor in front. 'beside': labels left, readouts right. */
  mode: 'above' | 'beside';
  at: Record<StationId, { x: number; y: number; footX: number; footY: number }>;
}

const mix = (a: string, b: string, t: number): string => `#${new Color(a).lerp(new Color(b), t).getHexString()}`;

/** Every colour in the scene: palette values and mixes of two of them. */
const C = {
  floor: mix(PALETTE.inset, PALETTE.muted, 0.17),
  bed: mix(PALETTE.text, PALETTE.muted, 0.3),
  iron: mix(PALETTE.text, PALETTE.muted, 0.62),
  body: PALETTE.muted,
  plate: mix(PALETTE.muted, PALETTE.bg, 0.42),
  face: PALETTE.bg,
  paper: PALETTE.surface,
  brass: PALETTE.accent,
  pass: PALETTE.pass,
  block: PALETTE.block,
} as const;

/** Station centres on the rail, evenly spaced in path order. */
const X: Record<StationId, number> = { retrieve: -5, press: -3, comb: -1, dials: 1, gate: 3, audit: 5 };
const IDLE_X = -6.15;
/** The slip stops short of the shutter: a dropped gate bars its way. */
const GATE_STOP = X.gate - 0.95;
const RAIL = { from: -7, to: 6.1, y: 0.185, z: 0.3 };
const SLIP = { w: 1.4, d: 0.66, y: 0.222 };
/** Where each station's label sits: just above its highest part. */
const LABEL_Y: Record<StationId, number> = { retrieve: 1.05, press: 2.2, comb: 1.5, dials: 1.42, gate: 2.42, audit: 0.95 };
const BACK_Z = -0.86;
const FOOT_Z = 0.62;

const easeIn = (t: number): number => t * t;
const easeOut = (t: number): number => 1 - (1 - t) ** 3;
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

type Vec3 = [number, number, number];

function Matte({ color, roughness = 0.86, metalness = 0.05 }: { color: string; roughness?: number; metalness?: number }) {
  return <meshStandardMaterial color={color} roughness={roughness} metalness={metalness} />;
}

/** A box with bevel-sized rounded edges, so machines catch the key light on their corners. */
function Block({
  size,
  position,
  rotation,
  color,
  radius = 0.025,
  children,
}: {
  size: Vec3;
  position?: Vec3;
  rotation?: Vec3;
  color: string;
  radius?: number;
  children?: ReactNode;
}) {
  const [w, h, d] = size;
  const geometry = useMemo(() => new RoundedBoxGeometry(w, h, d, 3, Math.min(radius, w / 2, h / 2, d / 2)), [w, h, d, radius]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh geometry={geometry} position={position} rotation={rotation} castShadow receiveShadow>
      {children ?? <Matte color={color} />}
    </mesh>
  );
}

function Rod({ radius, height, position, color, rotation }: { radius: number; height: number; position: Vec3; color: string; rotation?: Vec3 }) {
  return (
    <mesh position={position} rotation={rotation} castShadow receiveShadow>
      <cylinderGeometry args={[radius, radius, height, 20]} />
      <Matte color={color} />
    </mesh>
  );
}

/** The brass rail on its bed: the one metal in the scene. */
function Rail() {
  const length = RAIL.to - RAIL.from;
  const mid = (RAIL.to + RAIL.from) / 2;
  return (
    <group>
      <Block size={[length + 0.3, 0.16, 0.96]} position={[mid, 0.08, 0]} color={C.bed} />
      {[-RAIL.z, RAIL.z].map((z) => (
        <mesh key={z} position={[mid, RAIL.y, z]} castShadow receiveShadow>
          <boxGeometry args={[length, 0.05, 0.06]} />
          <meshStandardMaterial color={C.brass} roughness={0.55} metalness={0.35} />
        </mesh>
      ))}
      {[RAIL.from - 0.04, RAIL.to + 0.04].map((x) => (
        <Block key={x} size={[0.14, 0.2, 0.8]} position={[x, 0.26, 0]} color={C.iron} />
      ))}
    </group>
  );
}

/** Retrieve: a brass post beside the excerpts found for the question; they fan out as they are found. */
function Retrieve({ p }: { p: number }) {
  const fan = easeOut(p);
  return (
    <group position={[X.retrieve, 0, BACK_Z]}>
      <Block size={[0.78, 0.3, 0.56]} position={[0.05, 0.15, 0]} color={C.iron} />
      {[0, 1, 2, 3, 4].map((k) => (
        <mesh key={k} position={[0.05, 0.315 + k * 0.024, 0]} rotation={[0, (k - 2) * 0.13 * fan, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.56, 0.018, 0.38]} />
          <Matte color={k === 4 ? C.paper : C.face} roughness={0.92} metalness={0} />
        </mesh>
      ))}
      <Rod radius={0.05} height={0.86} position={[-0.52, 0.43, 0]} color={C.brass} />
      <mesh position={[-0.52, 0.9, 0]} castShadow>
        <sphereGeometry args={[0.075, 20, 14]} />
        <Matte color={C.brass} />
      </mesh>
    </group>
  );
}

/** The advisor press: a heavy platen on four posts under a screw and handwheel. It closes once when the advisor
 * writes the answer; in an eval run the advisor is not called, so it stays open. */
function Press({ p, called }: { p: number; called: boolean }) {
  const squeeze = !called ? 0 : p < 0.42 ? easeIn(p / 0.42) : p < 0.6 ? 1 : 1 - easeOut((p - 0.6) / 0.4);
  const platenY = lerp(1.08, 0.33, squeeze);
  return (
    <group position={[X.press, 0, 0]}>
      <Block size={[1.5, 0.17, 1.56]} position={[0, 0.085, 0]} color={C.iron} radius={0.03} />
      {[-0.56, 0.56].flatMap((x) => [-0.64, 0.64].map((z) => <Rod key={`${x},${z}`} radius={0.06} height={1.56} position={[x, 0.95, z]} color={C.body} />))}
      <Block size={[1.4, 0.2, 1.52]} position={[0, 1.72, 0]} color={C.body} radius={0.04} />
      <Block size={[1.02, 0.2, 1.02]} position={[0, platenY, 0]} color={C.plate} radius={0.035} />
      <Rod radius={0.05} height={2.02 - platenY} position={[0, (2.02 + platenY) / 2, 0]} color={C.iron} />
      <group position={[0, 2.02, 0]} rotation={[0, squeeze * Math.PI * 1.5, 0]}>
        <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
          <torusGeometry args={[0.27, 0.03, 10, 40]} />
          <Matte color={C.brass} />
        </mesh>
        <mesh castShadow>
          <boxGeometry args={[0.54, 0.035, 0.045]} />
          <Matte color={C.brass} />
        </mesh>
        <mesh castShadow>
          <boxGeometry args={[0.045, 0.035, 0.54]} />
          <Matte color={C.brass} />
        </mesh>
      </group>
    </group>
  );
}

/** The hard-fail comb: a bar of teeth reading along the slip. One tooth per hit falls and turns red as it lands. */
function Comb({ p, hits }: { p: number; hits: number }) {
  const teeth = Math.max(COMB_TEETH, hits);
  const pitch = 1.24 / (teeth - 1);
  return (
    <group position={[X.comb, 0, 0]}>
      <Block size={[1.74, 0.14, 0.34]} position={[0, 0.07, -0.72]} color={C.iron} />
      {[-0.76, 0.76].map((x) => (
        <group key={x}>
          <Block size={[0.13, 1.3, 0.13]} position={[x, 0.65, -0.72]} color={C.body} />
          <Block size={[0.11, 0.11, 0.86]} position={[x, 1.27, -0.34]} color={C.body} />
        </group>
      ))}
      <Block size={[1.68, 0.17, 0.17]} position={[0, 1.27, 0]} color={C.plate} radius={0.03} />
      {Array.from({ length: teeth }, (_, k) => {
        const hit = k < hits;
        const fall = hit ? pinFall(p, k) : 0;
        const landed = fall >= 1;
        const colour = !hit ? C.face : landed ? C.block : mix(C.face, C.block, span(fall, 0.55, 1));
        return (
          <group key={k} position={[-0.62 + k * pitch, 0.7 - 0.455 * easeIn(fall), 0]}>
            <mesh position={[0, 0.34, 0]} castShadow>
              <cylinderGeometry args={[0.032, 0.032, 0.48, 14]} />
              <Matte color={colour} />
            </mesh>
            <mesh position={[0, 0.05, 0]} rotation={[Math.PI, 0, 0]} castShadow>
              <coneGeometry args={[0.032, 0.1, 14]} />
              <Matte color={colour} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

const GAUGE_FROM = (225 * Math.PI) / 180;
const GAUGE_SWEEP = (270 * Math.PI) / 180;

/** The judge's three dials on a sloped panel: each arc sweeps to its real score, green or red against the gate. */
function Dials({ p, dials, yaw }: { p: number; dials: SceneState['dials'] | null; yaw: number }) {
  return (
    <group position={[X.dials, 0, BACK_Z]} rotation={[0, yaw, 0]}>
      <Block size={[2.0, 0.14, 0.5]} position={[0, 0.07, -0.1]} color={C.iron} />
      <Block size={[0.14, 0.8, 0.14]} position={[-0.7, 0.42, -0.24]} color={C.body} />
      <Block size={[0.14, 0.8, 0.14]} position={[0.7, 0.42, -0.24]} color={C.body} />
      <group position={[0, 0.72, 0]} rotation={[-0.62, 0, 0]}>
        <Block size={[1.96, 0.84, 0.1]} color={C.body} radius={0.04} />
        {[0, 1, 2].map((k) => {
          const dial = dials?.[k];
          const sweep = dial && dial.score !== null ? handoffEase(dialSweep(p, k)) : 0;
          const fill = (dial?.fill ?? 0) * sweep;
          const angle = GAUGE_FROM - GAUGE_SWEEP * fill;
          const colour = dial?.passes ? C.pass : C.block;
          return (
            <group key={k} position={[(k - 1) * 0.62, 0, 0.052]}>
              <mesh rotation={[Math.PI / 2, 0, 0]} receiveShadow>
                <cylinderGeometry args={[0.26, 0.26, 0.02, 48]} />
                <Matte color={C.face} roughness={0.95} metalness={0} />
              </mesh>
              <mesh castShadow>
                <torusGeometry args={[0.262, 0.024, 10, 48]} />
                <Matte color={C.iron} />
              </mesh>
              <mesh position={[0, 0, 0.012]}>
                <ringGeometry args={[0.135, 0.205, 48, 1, GAUGE_FROM - GAUGE_SWEEP, GAUGE_SWEEP]} />
                <Matte color={mix(C.face, C.body, 0.3)} roughness={0.95} />
              </mesh>
              {fill > 0.004 && (
                <mesh position={[0, 0, 0.014]}>
                  <ringGeometry args={[0.135, 0.205, 48, 1, angle, GAUGE_SWEEP * fill]} />
                  <Matte color={colour} roughness={0.9} />
                </mesh>
              )}
              <group rotation={[0, 0, angle]} position={[0, 0, 0.022]}>
                <mesh position={[0.1, 0, 0]}>
                  <boxGeometry args={[0.23, 0.022, 0.012]} />
                  <Matte color={PALETTE.text} />
                </mesh>
              </group>
              <mesh position={[0, 0, 0.026]} rotation={[Math.PI / 2, 0, 0]}>
                <cylinderGeometry args={[0.036, 0.036, 0.02, 20]} />
                <Matte color={PALETTE.text} />
              </mesh>
            </group>
          );
        })}
      </group>
    </group>
  );
}

/** The gate: a shutter in a tall frame across the rail. It lifts to deliver or drops shut to block, with weight
 * and one small settle. The lamp on the lintel takes the verdict's colour once the shutter rests. */
function Gate({ p, gate }: { p: number; gate: SceneState['gate'] | null }) {
  const move = gate === null ? 0 : handoffEase(gateTravel(p));
  const target = gate === 'drop' ? 0.66 : 1.66;
  const y = lerp(1.22, target, move);
  const settled = gate !== null && p >= GATE_RESTS;
  return (
    <group position={[X.gate, 0, 0]}>
      <Block size={[0.5, 0.17, 1.74]} position={[0, 0.085, 0]} color={C.iron} radius={0.03} />
      {[-0.7, 0.7].map((z) => (
        <Block key={z} size={[0.17, 2.2, 0.17]} position={[0, 1.1, z]} color={C.body} radius={0.03} />
      ))}
      <Block size={[0.26, 0.2, 1.74]} position={[0, 2.24, 0]} color={C.body} radius={0.04} />
      <group position={[0, y, 0]}>
        <Block size={[0.07, 0.94, 1.2]} color={C.plate} radius={0.02} />
        {[-0.3, 0, 0.3].map((dy) => (
          <Block key={dy} size={[0.085, 0.03, 1.2]} position={[0, dy, 0]} color={C.body} radius={0.01} />
        ))}
        <Block size={[0.1, 0.07, 1.2]} position={[0, -0.47, 0]} color={settled ? (gate === 'drop' ? C.block : C.pass) : C.iron} radius={0.015} />
      </group>
      <mesh position={[0, 2.4, 0]} castShadow>
        <sphereGeometry args={[0.085, 24, 16]} />
        <Matte color={settled ? (gate === 'drop' ? C.block : C.pass) : C.iron} roughness={0.7} />
      </mesh>
    </group>
  );
}

/** Audit: the ledger. One more page lands on it for every decision, delivered or blocked. */
function Audit({ p, gate }: { p: number; gate: SceneState['gate'] | null }) {
  const land = easeIn(span(p, 0, 0.55));
  return (
    <group position={[X.audit, 0, BACK_Z]}>
      {[
        { y: 0.09, yaw: 0.05, colour: C.iron },
        { y: 0.27, yaw: -0.07, colour: C.body },
        { y: 0.45, yaw: 0.03, colour: C.iron },
      ].map((b) => (
        <group key={b.y} position={[0, b.y, 0]} rotation={[0, b.yaw, 0]}>
          <Block size={[0.98, 0.17, 0.72]} color={b.colour} radius={0.03} />
          <mesh position={[0.02, 0, 0.012]}>
            <boxGeometry args={[0.97, 0.11, 0.71]} />
            <Matte color={C.face} roughness={0.95} />
          </mesh>
        </group>
      ))}
      {p > 0 && (
        <group position={[0, lerp(1.1, 0.548, land), 0]} rotation={[0, 0.03, 0]}>
          <mesh castShadow receiveShadow>
            <boxGeometry args={[0.8, 0.02, 0.56]} />
            <Matte color={C.paper} roughness={0.92} metalness={0} />
          </mesh>
          <mesh position={[0.28, 0.012, 0]}>
            <boxGeometry args={[0.14, 0.012, 0.4]} />
            <Matte color={gate === 'open' ? C.pass : C.block} />
          </mesh>
        </group>
      )}
    </group>
  );
}

/** The slip: paper with the answer's real first line on its face, riding the rail from station to station. */
function Slip({ line, x }: { line: string | null; x: number }) {
  const [texture, setTexture] = useState<CanvasTexture | null>(null);
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    let live = true;
    let made: CanvasTexture | null = null;
    void slipTexture(line).then((t) => {
      made = t;
      if (!live) return t.dispose();
      setTexture(t);
      invalidate();
    });
    return () => {
      live = false;
      made?.dispose();
    };
  }, [line, invalidate]);
  return (
    <group position={[x, SLIP.y, 0]}>
      <Block size={[SLIP.w + 0.1, 0.03, SLIP.d + 0.1]} position={[0, -0.006, 0]} color={C.iron} radius={0.012} />
      <mesh position={[0, 0.018, 0]} castShadow receiveShadow>
        <boxGeometry args={[SLIP.w, 0.016, SLIP.d]} />
        <meshStandardMaterial attach="material-0" color={C.paper} roughness={0.92} />
        <meshStandardMaterial attach="material-1" color={C.paper} roughness={0.92} />
        <meshStandardMaterial attach="material-2" color={texture ? 'white' : C.paper} map={texture} roughness={0.92} key={texture?.uuid ?? 'blank'} />
        <meshStandardMaterial attach="material-3" color={C.paper} roughness={0.92} />
        <meshStandardMaterial attach="material-4" color={C.paper} roughness={0.92} />
        <meshStandardMaterial attach="material-5" color={C.paper} roughness={0.92} />
      </mesh>
    </group>
  );
}

function slipX(phase: ReplayPhase, gate: SceneState['gate'] | null): number {
  const stops = [X.retrieve, X.press, X.comb, X.dials, GATE_STOP, gate === 'open' ? X.audit : GATE_STOP];
  if (phase.station < 0) return IDLE_X;
  const from = phase.station === 0 ? IDLE_X : stops[phase.station - 1];
  return lerp(from, stops[phase.station], handoffEase(phase.t));
}

/** The view: a fixed three-quarter camera with a long lens, so the line reads like a drawing and nothing bends at
 * the edges. Wide insets look across the rail; tall ones (phones) look down it from the gate end and from higher
 * up, so every machine stays large and clear of the next. */
function viewFor(aspect: number): { wide: boolean; dir: Vector3; target: Vector3; fov: number; fit: { x: number; top: number; bottom: number } } {
  const wide = aspect >= 1.2;
  const azimuth = ((wide ? 33 : 72) * Math.PI) / 180;
  const elevation = ((wide ? 27 : 50) * Math.PI) / 180;
  return {
    wide,
    dir: new Vector3(Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), Math.cos(azimuth) * Math.cos(elevation)),
    target: new Vector3((RAIL.from + RAIL.to) / 2, 0.6, 0),
    fov: wide ? 18 : 24,
    fit: wide ? { x: 0.93, top: 0.84, bottom: 0.78 } : { x: 0.9, top: 0.92, bottom: 0.66 },
  };
}

const BOUNDS: Vector3[] = [RAIL.from - 0.25, RAIL.to + 0.25].flatMap((x) =>
  [-1.3, 0.75].flatMap((z) => [0, 0.5].map((y) => new Vector3(x, y, z))),
);
const TOPS: Vector3[] = STATIONS.map((s) => new Vector3(X[s.id], LABEL_Y[s.id], s.physical && s.id !== 'dials' ? 0 : BACK_Z));

/** Sets the fixed camera from the canvas size (on mount and on resize only, never during a replay) and reports
 * where each station's label goes. */
function Rig({ onLayout }: { onLayout: (layout: Layout) => void }) {
  const camera = useThree((s) => s.camera) as PerspectiveCamera;
  const width = useThree((s) => s.size.width);
  const height = useThree((s) => s.size.height);
  const invalidate = useThree((s) => s.invalidate);
  useLayoutEffect(() => {
    if (width === 0 || height === 0) return;
    const aspect = width / height;
    const { wide, dir, target, fov, fit } = viewFor(aspect);
    camera.clearViewOffset();
    camera.fov = fov;
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    const place = (distance: number): void => {
      camera.position.copy(target).addScaledVector(dir, distance);
      camera.lookAt(target);
      camera.updateMatrixWorld();
    };
    // The line fits when its projected width and height fit the room given; it is then centred in that room.
    const extent = (): { minX: number; maxX: number; minY: number; maxY: number } => {
      const points = [...BOUNDS, ...TOPS].map((point) => point.clone().project(camera));
      const xs = points.map((v) => v.x);
      const ys = points.map((v) => v.y);
      return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
    };
    const fits = (): boolean => {
      const e = extent();
      return e.maxX - e.minX <= 2 * fit.x && e.maxY - e.minY <= fit.top + fit.bottom;
    };
    let distance = 140;
    place(distance);
    while (distance > 8) {
      place(distance * 0.985);
      if (!fits()) break;
      distance *= 0.985;
    }
    place(distance);
    const e = extent();
    const shiftX = -(e.minX + e.maxX) / 2;
    const shiftY = (fit.top - fit.bottom) / 2 - (e.minY + e.maxY) / 2;
    camera.setViewOffset(width, height, (-shiftX * width) / 2, (shiftY * height) / 2, width, height);
    const layout: Layout = { mode: wide ? 'above' : 'beside', at: {} as Layout['at'] };
    STATIONS.forEach((s, i) => {
      const label = (wide ? TOPS[i].clone() : new Vector3(X[s.id], 0.5, 1.25)).project(camera);
      const foot = (wide ? new Vector3(X[s.id], 0, FOOT_Z) : new Vector3(X[s.id], 0.5, -1.75)).project(camera);
      layout.at[s.id] = { x: (label.x + 1) / 2, y: (1 - label.y) / 2, footX: (foot.x + 1) / 2, footY: (1 - foot.y) / 2 };
    });
    onLayout(layout);
    invalidate();
  }, [camera, width, height, invalidate, onLayout]);
  return null;
}

function Redraw({ phase, state }: { phase: ReplayPhase; state: SceneState | null }) {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => invalidate(), [phase, state, invalidate]);
  return null;
}

export default function AssayScene({
  state,
  phase,
  kind,
  onLayout,
}: {
  state: SceneState | null;
  phase: ReplayPhase;
  kind: RunKind;
  onLayout: (layout: Layout) => void;
}) {
  const p = (i: number): number => actionProgress(phase, i);
  // On a tall inset the camera looks down the rail, so the dial panel turns to face it.
  const [tall, setTall] = useState(false);
  const report = useCallback(
    (layout: Layout) => {
      setTall(layout.mode === 'beside');
      onLayout(layout);
    },
    [onLayout],
  );
  return (
    <Canvas
      shadows
      flat
      frameloop="demand"
      dpr={[1, 2]}
      gl={{ antialias: true, powerPreference: 'low-power' }}
      camera={{ fov: 18, near: 1, far: 300, position: [5.5, 4, 7.5] }}
    >
      <color attach="background" args={[PALETTE.inset]} />
      <ambientLight intensity={0.75} color={PALETTE.bg} />
      <directionalLight
        position={[-7, 11, 6]}
        intensity={1.9}
        color={PALETTE.surface}
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.03}
        shadow-radius={5}
      >
        <orthographicCamera attach="shadow-camera" args={[-9.5, 9.5, 5, -5, 1, 40]} />
      </directionalLight>
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[160, 160]} />
        <meshStandardMaterial color={C.floor} roughness={0.96} metalness={0} />
      </mesh>
      <Rail />
      <Retrieve p={p(0)} />
      <Press p={p(1)} called={kind === 'ask'} />
      <Comb p={p(2)} hits={state?.pins.length ?? 0} />
      <Dials p={p(3)} dials={state?.dials ?? null} yaw={tall ? 0.7 : 0} />
      <Gate p={p(4)} gate={state?.gate ?? null} />
      <Audit p={p(5)} gate={state?.gate ?? null} />
      <Slip line={state?.slipLine ?? null} x={slipX(phase, state?.gate ?? null)} />
      <Rig onLayout={report} />
      <Redraw phase={phase} state={state} />
    </Canvas>
  );
}
