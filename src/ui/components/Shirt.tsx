import type { Position } from "../../engine/types";
import { GOALKEEPER_KIT, inkOn, kitFor } from "../lib/clubColors";

const BODY = "M16 3 L6 8 L1 18 L9 22 L12 19 L12 41 L36 41 L36 19 L39 22 L47 18 L42 8 L32 3 Q24 10 16 3 Z";

/** Shared gradient and clip used by every <Shirt>. Render once per page, inside any <svg>. */
export function ShirtDefs() {
  return (
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden focusable="false">
      <defs>
        <linearGradient id="shirt-shade" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.22" />
          <stop offset="0.55" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity="0.28" />
        </linearGradient>
        <clipPath id="shirt-body">
          <path d={BODY} />
        </clipPath>
      </defs>
    </svg>
  );
}

/** A simple drawn shirt in the club's colours with the club's short name. No crests or official kits. */
export function Shirt({ club, position, size = 42 }: { club: string | undefined; position: Position; size?: number }) {
  const kit = position === "GKP" ? GOALKEEPER_KIT : kitFor(club);
  const label = position === "GKP" ? "GK" : (club ?? "");
  const ink = inkOn(kit.a);
  return (
    <svg className="shirt" width={size} height={(size * 44) / 48} viewBox="0 0 48 44" aria-hidden focusable="false">
      <path d={BODY} fill={kit.a} />
      {kit.style === "sleeves" && (
        <g fill={kit.b}>
          <path d="M6 8 L1 18 L9 22 L12 19 L13 7 Z" />
          <path d="M42 8 L47 18 L39 22 L36 19 L35 7 Z" />
        </g>
      )}
      {kit.style === "stripes" && (
        <g clipPath="url(#shirt-body)" fill={kit.b}>
          {[2, 11, 20, 29, 38].map((x) => (
            <rect key={x} x={x + 3} y="0" width="4.5" height="44" />
          ))}
        </g>
      )}
      <path d={BODY} fill="url(#shirt-shade)" stroke="rgba(0,0,0,0.45)" strokeWidth="1" strokeLinejoin="round" />
      <path d="M18.5 3.4 Q24 11.5 29.5 3.4" fill="none" stroke={kit.style === "plain" ? kit.b : "rgba(0,0,0,0.35)"} strokeWidth="2" strokeLinecap="round" />
      {kit.style !== "stripes" && (
        <text x="24" y="30" textAnchor="middle" fontSize="8.5" fontWeight="700" fontFamily="var(--mono)" fill={ink} opacity="0.92">
          {label}
        </text>
      )}
    </svg>
  );
}
