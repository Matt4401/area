import type { Spring } from './config.ts';

export interface Easing {
  /** CSS `linear()` easing that follows the spring from 0 to 1. */
  easing: string;
  /** Time until the spring settles, in ms. */
  durationMs: number;
}

const STEP_S = 1 / 1000;
/** Settled when within 0.1 % of the target and nearly still. */
const POSITION_THRESHOLD = 0.001;
const VELOCITY_THRESHOLD = 0.01;
const SAMPLES = 40;

/**
 * Simulates a unit-mass spring released at 0 towards 1, then samples it into
 * a CSS `linear()` easing. Duration is the settle time, rounded to 10 ms.
 */
export function springToEasing({ dampingRatio, stiffness }: Spring): Easing {
  const damping = 2 * dampingRatio * Math.sqrt(stiffness);
  const trace: number[] = [];
  let x = 0;
  let v = 0;
  for (let t = 0; t < 5; t += STEP_S) {
    trace.push(x);
    // Semi-implicit Euler: stable for these stiffness values at 1 ms steps.
    v += (-stiffness * (x - 1) - damping * v) * STEP_S;
    x += v * STEP_S;
    if (Math.abs(x - 1) < POSITION_THRESHOLD && Math.abs(v) < VELOCITY_THRESHOLD) break;
  }
  trace.push(1);

  const last = trace.length - 1;
  const points = Array.from({ length: SAMPLES + 1 }, (_, i) => {
    const value = trace[Math.round((i / SAMPLES) * last)] ?? 1;
    return round(i === SAMPLES ? 1 : value, 3);
  });
  return {
    easing: `linear(${points.join(', ')})`,
    durationMs: Math.max(10, Math.round((last * STEP_S * 1000) / 10) * 10),
  };
}

const round = (n: number, digits: number): number => {
  const r = Number(n.toFixed(digits));
  return Object.is(r, -0) ? 0 : r;
};
