/**
 * Decorative miniature route tree for the landing page. Draws itself in on load (CSS, see landing.css).
 * Labels sit where no other branch passes: at the line end for branches that run to the edge, and above
 * the plateau for the one that rejoins the trunk.
 */
const BRANCHES: { d: string; tone: "up" | "down"; delay: number; label: string; x: number; y: number }[] = [
  { d: "M96 200 C 120 200, 120 142, 152 142 H 360 C 380 142, 380 200, 400 200", tone: "up", delay: 0.9, label: "+14", x: 186, y: 128 },
  { d: "M168 200 C 192 200, 192 262, 224 262 H 460", tone: "down", delay: 1.15, label: "\u22128", x: 468, y: 267 },
  { d: "M240 200 C 264 200, 264 96, 296 96 H 460", tone: "up", delay: 1.4, label: "+22", x: 468, y: 101 },
  { d: "M312 200 C 336 200, 336 312, 368 312 H 460", tone: "down", delay: 1.65, label: "\u221211", x: 468, y: 317 },
];

export function HeroTree() {
  return (
    <svg className="hero" viewBox="0 0 520 400" role="presentation">
      <g className="hero__grid">
        {Array.from({ length: 9 }, (_, i) => (
          <line key={i} x1={48 + i * 54} x2={48 + i * 54} y1="40" y2="372" />
        ))}
      </g>
      {BRANCHES.map((b) => (
        <g key={b.d} className={`hero__branch hero__branch--${b.tone}`} style={{ animationDelay: `${b.delay}s` }}>
          <path d={b.d} pathLength={1} />
          <text x={b.x} y={b.y}>{b.label}</text>
        </g>
      ))}
      <path className="hero__trunk" d="M40 200 H 500" pathLength={1} />
      {[96, 168, 240, 312, 400, 472].map((x, i) => (
        <circle key={x} className="hero__node" cx={x} cy="200" r="7" style={{ animationDelay: `${0.25 + i * 0.12}s` }} />
      ))}
      <text className="hero__tag" x="40" y="184">GW1</text>
      <text className="hero__tag" x="448" y="184">GW14</text>
    </svg>
  );
}
