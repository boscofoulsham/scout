// Timing assertions that hold on a slow or busy machine (coverage, CI) and still catch quadratic code.
//
// A fixed wall-clock bound ("1 MB in under 2 s") fails when the whole run is slowed down, for
// example by coverage instrumentation. Instead, each check times the same work on a small input and
// on a large one and compares the two: linear code grows with the size ratio, quadratic code with
// its square. With a 64x size ratio and a 10x allowance the bound sits at 640x the small time, while
// quadratic growth is 4096x, so a regression still fails by a wide margin.
import { expect } from "vitest";

export const LARGE_CHARS = 1_024_000;
/** The small input is this many times smaller than the large one. */
const SIZE_RATIO = 64;
/** Slack over perfectly linear growth: covers caches, garbage collection and timer noise. */
const ALLOWANCE = 10;
/** Below this a time is noise, so the bound never drops under it. Quadratic 1 MB runs take tens of seconds. */
const FLOOR_MS = 1500;

function elapsedMs(run: () => unknown): number {
  const t = performance.now();
  run();
  return performance.now() - t;
}

/** Best of n runs: the least disturbed measurement. */
function bestOf(n: number, run: () => unknown): number {
  let best = Infinity;
  for (let i = 0; i < n; i++) best = Math.min(best, elapsedMs(run));
  return best;
}

/** `unit` repeated until it is at least `chars` long. */
export function repeatTo(unit: string, chars: number): string {
  return unit.repeat(Math.ceil(chars / unit.length));
}

/**
 * Asserts that `run` takes roughly linear time: its time on `make(largeChars)` is at most ALLOWANCE
 * times its time on an input SIZE_RATIO times smaller, scaled by the actual size ratio (never under
 * FLOOR_MS). Returns the large-input time in milliseconds.
 */
export function expectLinearTime(make: (chars: number) => string, run: (input: string) => unknown, largeChars = LARGE_CHARS): number {
  const small = make(Math.ceil(largeChars / SIZE_RATIO));
  const large = make(largeChars);
  const smallMs = bestOf(5, () => run(small));
  const bound = Math.max(FLOOR_MS, smallMs * (large.length / small.length) * ALLOWANCE);
  let largeMs = elapsedMs(() => run(large));
  // One retry, so a single pause (garbage collection, a busy neighbour) is not reported as a regression.
  if (largeMs >= bound) largeMs = Math.min(largeMs, elapsedMs(() => run(large)));
  expect(largeMs, `${large.length} chars took ${largeMs.toFixed(0)} ms; ${small.length} chars took ${smallMs.toFixed(1)} ms`).toBeLessThan(bound);
  return largeMs;
}
