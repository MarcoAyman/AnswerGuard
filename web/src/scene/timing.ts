/** When, inside a station's own action (0..1), each part moves. The 3D scene, the SVG path and the label layer
 * share these, so a readout appears exactly when its pin lands or its dial settles. */

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
export const span = (p: number, a: number, b: number): number => clamp01((p - a) / (b - a));

/** 0..1 fall of the k-th hit pin: the pins drop one after another. */
export const pinFall = (p: number, k: number): number => span(p, k * 0.17, k * 0.17 + 0.46);
/** 0..1 sweep of the k-th dial: the dials fill one after another. */
export const dialSweep = (p: number, k: number): number => span(p, k * 0.16, k * 0.16 + 0.56);
/** 0..1 travel of the gate shutter; it rests from GATE_RESTS on. */
export const GATE_RESTS = 0.7;
export const gateTravel = (p: number): number => span(p, 0.08, GATE_RESTS);
