// Pure simulation engine. No I/O; must not import from worker/ or react.

export type GameweekId = number;

/** Placeholder: sums points. Replaced by the real simulator later. */
export function sumPoints(points: readonly number[]): number {
  return points.reduce((a, b) => a + b, 0);
}
