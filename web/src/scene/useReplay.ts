import { useEffect, useRef, useState } from 'react';
import { REPLAY_MS, replayPhase, type ReplayPhase } from '../model/scene';

export type ReplayStatus = 'idle' | 'playing' | 'done';

/** Before any replay: the slip waits before the first station and no station shows a result. */
export const IDLE_PHASE: ReplayPhase = { station: -1, moving: false, t: 0, dwell: 0, done: false };

/** One replay per playKey change (0 = never played). requestAnimationFrame runs only while a replay plays and
 * stops at the last station: nothing loops while idle. Reduced motion jumps straight to the end state. */
export function useReplay(playKey: number, reduced: boolean): { phase: ReplayPhase; status: ReplayStatus } {
  const [phase, setPhase] = useState<ReplayPhase>(IDLE_PHASE);
  const frame = useRef(0);
  useEffect(() => {
    if (playKey === 0) {
      setPhase(IDLE_PHASE);
      return;
    }
    if (reduced) {
      setPhase(replayPhase(REPLAY_MS));
      return;
    }
    const start = performance.now();
    setPhase(replayPhase(0));
    const tick = (now: number) => {
      const next = replayPhase(now - start);
      setPhase(next);
      if (!next.done) frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame.current);
  }, [playKey, reduced]);
  return { phase, status: playKey === 0 ? 'idle' : phase.done ? 'done' : 'playing' };
}
