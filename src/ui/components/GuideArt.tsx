// Small inline illustrations for the "How to use" guide. Plain SVG in the app's palette: no images, nothing external.

export type ArtKind = "id" | "trunk-m" | "arrows" | "open" | "pills" | "card" | "trunk-d" | "branches-d" | "nav-d" | "analyst" | "span" | "lens" | "wildcard";

const line = "var(--line-2)";
const up = "var(--up)";
const down = "var(--down)";
const chalk = "var(--chalk)";
const muted = "var(--muted)";
const accent = "var(--accent)";

/** A card on the trunk: a rounded panel with a few "player" dots. */
function MiniCard({ x, y, w, h, stroke = line, dash }: { x: number; y: number; w: number; h: number; stroke?: string; dash?: string }) {
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx="4" fill="#17291f" stroke={stroke} strokeWidth="1.4" strokeDasharray={dash} />
      {[0.3, 0.5, 0.7].map((f) => (
        <circle key={f} cx={x + w * f} cy={y + h * 0.55} r={Math.max(1.4, w * 0.045)} fill={dash ? muted : "#e8efe6"} opacity={dash ? 0.5 : 0.85} />
      ))}
    </g>
  );
}

/** An arrow head at (x, y) pointing along (dx, dy). */
function Head({ x, y, dx, dy, color }: { x: number; y: number; dx: number; dy: number; color: string }) {
  const len = Math.hypot(dx, dy);
  const ux = dx / len;
  const uy = dy / len;
  const a = (s: number) => `${x - ux * 6 + -uy * s * 4},${y - uy * 6 + ux * s * 4}`;
  return <polyline points={`${a(1)} ${x},${y} ${a(-1)}`} fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />;
}

export function GuideArt({ kind }: { kind: ArtKind }) {
  return (
    <svg className="guide__art" viewBox="0 0 112 72" role="presentation" aria-hidden focusable="false">
      <rect className="guide__artbg" x="0.7" y="0.7" width="110.6" height="70.6" rx="9" />
      {kind === "id" && (
        <>
          <rect x="9" y="18" width="62" height="20" rx="10" fill="#0d1913" stroke={line} />
          <text x="18" y="32" fontSize="9" fill={chalk} fontFamily="var(--mono)">
            1234567
          </text>
          <rect x="75" y="18" width="29" height="20" rx="10" fill={accent} />
          <path d="M84 28 H96 M92 24 L96 28 L92 32" stroke="#14201a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <text x="9" y="56" fontSize="7.5" fill={muted} fontFamily="var(--mono)">
            …/entry/1234567/…
          </text>
        </>
      )}
      {kind === "trunk-m" && (
        <>
          <rect x="53" y="4" width="6" height="64" rx="3" fill={chalk} />
          <MiniCard x={28} y={6} w={56} h={18} />
          <rect x="38" y="29" width="36" height="9" rx="4.5" fill="#101e17" stroke={muted} strokeWidth="1" />
          <text x="56" y="36" textAnchor="middle" fontSize="6" fill={muted}>
            transfer
          </text>
          <MiniCard x={28} y={44} w={56} h={18} />
        </>
      )}
      {kind === "arrows" && (
        <>
          <rect x="53" y="4" width="6" height="64" rx="3" fill={chalk} />
          <path d="M54 14 L14 36" stroke={down} strokeWidth="3" strokeLinecap="round" />
          <Head x={12} y={37} dx={-42} dy={22} color={down} />
          <text x="8" y="26" fontSize="10" fontWeight="800" fill={down} fontFamily="var(--mono)">
            −21
          </text>
          <path d="M58 38 L98 60" stroke={up} strokeWidth="3" strokeLinecap="round" />
          <Head x={100} y={61} dx={42} dy={22} color={up} />
          <text x="78" y="50" fontSize="10" fontWeight="800" fill={up} fontFamily="var(--mono)">
            +3
          </text>
        </>
      )}
      {kind === "open" && (
        <>
          <rect x="8" y="8" width="42" height="56" rx="6" fill="#0d1913" stroke={line} />
          <rect x="27" y="12" width="4" height="48" rx="2" fill={chalk} opacity="0.7" />
          <path d="M52 34 H66" stroke={up} strokeWidth="2.6" strokeLinecap="round" />
          <Head x={68} y={34} dx={1} dy={0} color={up} />
          <rect x="68" y="8" width="38" height="56" rx="6" fill="#0d1913" stroke={up} strokeWidth="1.6" />
          <rect x="85" y="26" width="4" height="34" rx="2" fill={chalk} opacity="0.7" />
          <rect x="72" y="12" width="30" height="10" rx="5" fill="#1b2f24" />
          <text x="87" y="19.5" textAnchor="middle" fontSize="6" fill={chalk}>
            ← Back
          </text>
        </>
      )}
      {kind === "pills" && (
        <>
          <rect x="5" y="9" width="102" height="20" rx="10" fill="#0d1913" stroke={line} />
          <text x="14" y="23" fontSize="10" fill={muted}>
            ‹
          </text>
          {[3, 4, 5].map((n, i) => (
            <g key={n}>
              <circle cx={34 + i * 18} cy="19" r="7" fill={n === 4 ? chalk : "none"} />
              <text x={34 + i * 18} y="22.5" textAnchor="middle" fontSize="8.5" fontFamily="var(--mono)" fill={n === 4 ? "#14201a" : muted}>
                {n}
              </text>
            </g>
          ))}
          <text x="92" y="23" fontSize="10" fill={muted}>
            ›
          </text>
          <rect x="30" y="40" width="52" height="20" rx="10" fill="none" stroke={accent} />
          <text x="56" y="53.5" textAnchor="middle" fontSize="8.5" fontWeight="700" fill={accent}>
            Branches
          </text>
        </>
      )}
      {kind === "card" && (
        <>
          <rect x="24" y="5" width="64" height="62" rx="7" fill="#17291f" stroke={line} />
          <text x="31" y="17" fontSize="8" fontWeight="700" fill={chalk}>
            GW6
          </text>
          <text x="82" y="17" textAnchor="end" fontSize="8" fontWeight="700" fill={chalk} fontFamily="var(--mono)">
            84
          </text>
          <rect x="30" y="22" width="52" height="30" rx="4" fill="#1f4a30" />
          {[[44, 28], [56, 28], [68, 28], [38, 40], [50, 40], [62, 40], [74, 40]].map(([cx, cy]) => (
            <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="3.6" fill="#e8efe6" opacity="0.85" />
          ))}
          <circle cx="53" cy="26" r="3.4" fill={accent} />
          <text x="53" y="28.2" textAnchor="middle" fontSize="4.6" fontWeight="800" fill="#14201a">
            C
          </text>
          <circle cx="77" cy="37.5" r="3.4" fill={chalk} />
          <text x="77" y="39.7" textAnchor="middle" fontSize="4.6" fontWeight="800" fill="#14201a">
            V
          </text>
          <text x="56" y="62" textAnchor="middle" fontSize="7.5" fill={muted}>
            Total <tspan fill={chalk} fontWeight="700" fontFamily="var(--mono)">454</tspan>
          </text>
        </>
      )}
      {kind === "trunk-d" && (
        <>
          <rect x="4" y="33" width="104" height="6" rx="3" fill={chalk} />
          <MiniCard x={8} y={20} w={26} h={32} />
          <MiniCard x={43} y={20} w={26} h={32} />
          <MiniCard x={78} y={20} w={26} h={32} />
          <text x="56" y="12" textAnchor="middle" fontSize="7" fill={muted}>
            drag · scroll to zoom
          </text>
          <rect x="39" y="58" width="34" height="10" rx="5" fill="none" stroke={accent} />
          <text x="56" y="65.5" textAnchor="middle" fontSize="6.5" fontWeight="700" fill={accent}>
            Fit
          </text>
        </>
      )}
      {kind === "branches-d" && (
        <>
          <rect x="4" y="33" width="104" height="6" rx="3" fill={chalk} />
          <path d="M30 34 C 30 20, 34 14, 42 14" stroke={up} strokeWidth="2.2" fill="none" strokeLinecap="round" />
          <MiniCard x={42} y={5} w={34} h={18} stroke={up} />
          <path d="M30 38 C 30 52, 34 58, 42 58" stroke={down} strokeWidth="2.2" fill="none" strokeLinecap="round" />
          <MiniCard x={42} y={49} w={34} h={18} stroke={down} dash="3 2.5" />
          <text x="82" y="17" fontSize="9" fontWeight="800" fill={up} fontFamily="var(--mono)">
            +3
          </text>
          <text x="82" y="61" fontSize="9" fontWeight="800" fill={down} fontFamily="var(--mono)">
            −8
          </text>
        </>
      )}
      {kind === "nav-d" && (
        <>
          <rect x="14" y="5" width="84" height="13" rx="6.5" fill="#0d1913" stroke={line} />
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <circle key={i} cx={26 + i * 12} cy="11.5" r={i === 2 ? 4 : 2} fill={i === 2 ? chalk : muted} />
          ))}
          <rect x="5" y="44" width="38" height="23" rx="4" fill="#0d1913" stroke={line} />
          <path d="M9 56 H39" stroke={chalk} strokeWidth="2" />
          <rect x="17" y="50" width="12" height="11" rx="2" fill="none" stroke={accent} strokeWidth="1.4" />
          <rect x="76" y="24" width="30" height="43" rx="4" fill="#0d1913" stroke={line} />
          {[31, 40, 49, 58].map((y) => (
            <rect key={y} x="80" y={y} width="22" height="5" rx="2.5" fill={y % 2 ? up : down} opacity="0.7" />
          ))}
          <text x="52" y="38" textAnchor="middle" fontSize="6.5" fill={muted}>
            ‹ › keys
          </text>
        </>
      )}
      {kind === "analyst" && (
        <>
          <rect x="8" y="8" width="96" height="9" rx="4.5" fill="none" stroke={line} />
          <rect x="40" y="8" width="42" height="9" rx="4.5" fill="var(--accent)" opacity="0.35" />
          <polyline points="10,44 28,38 46,40 64,28 84,24 102,16" fill="none" stroke={chalk} strokeWidth="2" strokeLinejoin="round" />
          <polyline points="10,44 28,42 46,46 64,40 84,44 102,48" fill="none" stroke={down} strokeWidth="1.6" strokeDasharray="3 2.5" />
          {[56, 62, 68].map((y, i) => (
            <rect key={y} x="10" y={y - 3} width={[70, 50, 32][i]} height="3.6" rx="1.8" fill={i === 0 ? down : up} opacity="0.65" />
          ))}
        </>
      )}
      {kind === "span" && (
        <>
          <rect x="14" y="8" width="84" height="20" rx="10" fill="#0d1913" stroke={line} />
          <rect x="18" y="11" width="38" height="14" rx="7" fill="none" />
          <text x="37" y="21.5" textAnchor="middle" fontSize="8" fontWeight="700" fill={muted}>
            Season
          </text>
          <rect x="58" y="11" width="36" height="14" rx="7" fill={chalk} />
          <text x="76" y="21.5" textAnchor="middle" fontSize="8" fontWeight="700" fill="#14201a">
            GW
          </text>
          <rect x="10" y="40" width="92" height="22" rx="6" fill="#17291f" stroke={down} strokeDasharray="3 2.5" />
          <text x="18" y="54.5" fontSize="10" fontWeight="800" fill={down} fontFamily="var(--mono)">
            −5
          </text>
          <text x="40" y="54" fontSize="7.5" fill={chalk}>
            in GW4 only
          </text>
        </>
      )}
      {kind === "lens" && (
        <>
          <rect x="6" y="6" width="48" height="16" rx="8" fill={accent} />
          <text x="30" y="16.8" textAnchor="middle" fontSize="7" fontWeight="700" fill="#14201a">
            Best Captain
          </text>
          <rect x="58" y="6" width="48" height="16" rx="8" fill={accent} />
          <text x="82" y="16.8" textAnchor="middle" fontSize="7" fontWeight="700" fill="#14201a">
            Best 11
          </text>
          {[22, 44, 66, 88].map((cx, i) => (
            <circle key={cx} cx={cx} cy="46" r="7" fill={i === 1 ? "#e8efe6" : "#4a6a58"} opacity={i === 1 ? 1 : 0.8} />
          ))}
          <circle cx="40" cy="38" r="3.6" fill="none" stroke={muted} strokeDasharray="1.5 1.5" />
          <path d="M42 36 C 54 28, 70 28, 82 36" stroke={accent} strokeWidth="1.6" fill="none" strokeLinecap="round" strokeDasharray="2.5 2.5" />
          <circle cx="88" cy="38" r="3.8" fill={accent} />
          <text x="88" y="40.2" textAnchor="middle" fontSize="5" fontWeight="800" fill="#14201a">
            C
          </text>
          <text x="56" y="66" textAnchor="middle" fontSize="7.5" fill={accent} fontFamily="var(--mono)">
            +163 points scored
          </text>
        </>
      )}
      {kind === "wildcard" && (
        <>
          {[0, 1, 2].map((i) => {
            const y = 8 + i * 20, on = i < 2;
            return (
              <g key={i}>
                <rect x="8" y={y} width="96" height="16" rx="6" fill="#17291f" stroke={on ? accent : line} strokeWidth="1.2" />
                <rect x="13" y={y + 4} width="8" height="8" rx="2" fill={on ? accent : "none"} stroke={on ? accent : muted} strokeWidth="1.2" />
                {on && <path d={`M14.6 ${y + 8} l1.8 1.8 l3.2 -3.6`} stroke="#14201a" strokeWidth="1.4" fill="none" strokeLinecap="round" strokeLinejoin="round" />}
                <rect x="26" y={y + 6} width={[34, 26, 30][i]} height="4" rx="2" fill={chalk} opacity={on ? 0.85 : 0.4} />
                <path d={`M${[64, 56, 60][i]} ${y + 8} h6`} stroke={muted} strokeWidth="1.2" strokeLinecap="round" />
                <rect x={[74, 66, 70][i]} y={y + 6} width="14" height="4" rx="2" fill={on ? accent : muted} opacity={on ? 0.9 : 0.5} />
              </g>
            );
          })}
          <rect x="84" y="50" width="22" height="12" rx="6" fill={down} />
          <text x="95" y="58.8" textAnchor="middle" fontSize="7.5" fontWeight="800" fill="#14201a" fontFamily="var(--mono)">
            −4
          </text>
        </>
      )}
    </svg>
  );
}
