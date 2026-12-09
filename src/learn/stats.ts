// Small statistics helpers for the learning module. No model, no randomness.

const Z_95 = 1.959964;

/**
 * Wilson score interval for a proportion at 95% confidence. Unlike the normal approximation it stays
 * inside [0, 1] and behaves for the tiny samples a personal job search produces.
 */
export function wilson(successes: number, n: number): [number, number] {
  if (n <= 0) return [0, 0];
  const p = successes / n;
  const z2 = Z_95 * Z_95;
  const denom = 1 + z2 / n;
  const centre = (p + z2 / (2 * n)) / denom;
  const half = (Z_95 * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denom;
  return [Math.max(0, centre - half), Math.min(1, centre + half)];
}

export function intervalsOverlap(a: [number, number], b: [number, number]): boolean {
  return a[0] <= b[1] && b[0] <= a[1];
}
