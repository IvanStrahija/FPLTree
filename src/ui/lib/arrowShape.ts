// The phone side arrows: a branch that grows out of the trunk. Drawn as a filled shape (not a stroke) so it can start
// as thick as the trunk and taper gently toward the arrowhead. Pure geometry, in px, for the LEFT side
// (trunk edge at x = w, tip at x = 0); the right side is the same shape mirrored.

export const TRUNK_W = 12;
/** Width at the tip, as a share of the trunk's. */
export const TIP_SHARE = 0.6;

type P = { x: number; y: number };

/** Two cubic segments in a 100 x 100 box: leave the trunk going down, then sweep out in a gentle S. */
const SWEEPS: [P, P, P, P, P, P][][] = [
  [
    [p(100, 0), p(100, 36), p(86, 42), p(64, 47), p(42, 52), p(28, 88)],
  ],
  [
    [p(100, 0), p(100, 46), p(90, 50), p(68, 55), p(46, 60), p(34, 84)],
  ],
];
function p(x: number, y: number): P {
  return { x, y };
}

const cubic = (a: P, b: P, c: P, d: P, t: number): P => {
  const u = 1 - t;
  return {
    x: u * u * u * a.x + 3 * u * u * t * b.x + 3 * u * t * t * c.x + t * t * t * d.x,
    y: u * u * u * a.y + 3 * u * u * t * b.y + 3 * u * t * t * c.y + t * t * t * d.y,
  };
};

/** Centre line of the branch, `n` points from the trunk (t = 0) to the tip (t = 1), in px. */
export function centreLine(w: number, h: number, variant: number, n = 32): P[] {
  const [a, c1, c2, mid, c3, c4] = SWEEPS[variant % 2][0];
  const end = p(0, 100);
  const pts: P[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    // first half: a -> mid; second half: mid -> end (the second control mirrors the first, so the join is smooth)
    const q =
      t <= 0.5
        ? cubic(a, c1, c2, mid, t * 2)
        : cubic(mid, { x: 2 * mid.x - c2.x, y: 2 * mid.y - c2.y }, c4, end, (t - 0.5) * 2);
    pts.push({ x: (q.x / 100) * w, y: (q.y / 100) * h });
  }
  void c3;
  return pts;
}

/** Closed outline of the tapered branch: `trunk` px wide at the root, `TIP_SHARE` of that at the tip. Starts at x = w (the trunk centre). */
export function branchOutline(w: number, h: number, variant: number, trunk = TRUNK_W): string {
  const pts = centreLine(w, h, variant);
  const n = pts.length - 1;
  const left: P[] = [];
  const right: P[] = [];
  pts.forEach((q, i) => {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(n, i + 1)];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const half = (trunk * (1 - (1 - TIP_SHARE) * (i / n))) / 2;
    left.push({ x: q.x + nx * half, y: q.y + ny * half });
    right.push({ x: q.x - nx * half, y: q.y - ny * half });
  });
  const f = (q: P) => `${q.x.toFixed(1)} ${q.y.toFixed(1)}`;
  return `M${f(left[0])} L${left.slice(1).map(f).join(" L")} L${right.reverse().map(f).join(" L")} Z`;
}
