// Request guards for the public API: rate-limit keys, same-origin check, Retry-After.

/** Expand an IPv6 text address into 8 lowercase hextets, or null if it is not valid IPv6. */
function ipv6Groups(ip: string): string[] | null {
  let s = ip.trim().toLowerCase();
  const zone = s.indexOf("%");
  if (zone >= 0) s = s.slice(0, zone);
  if (!s.includes(":")) return null;

  // Dotted IPv4 tail (::ffff:1.2.3.4) -> two hextets.
  const lastColon = s.lastIndexOf(":");
  const tail = s.slice(lastColon + 1);
  if (tail.includes(".")) {
    const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(tail);
    if (!m) return null;
    const [a, b, c, d] = m.slice(1).map(Number) as [number, number, number, number];
    if (a > 255 || b > 255 || c > 255 || d > 255) return null;
    s = `${s.slice(0, lastColon + 1)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }

  const halves = s.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const rest = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  let groups = head;
  if (halves.length === 2) {
    const fill = 8 - head.length - rest.length;
    if (fill < 1) return null;
    groups = [...head, ...Array<string>(fill).fill("0"), ...rest];
  }
  if (groups.length !== 8 || !groups.every((g) => /^[0-9a-f]{1,4}$/.test(g))) return null;
  return groups.map((g) => g.replace(/^0+(?=.)/, ""));
}

/**
 * Rate-limit key for a client IP: IPv4 as it is, IPv6 by its /64 (a single customer controls 2^64
 * addresses, so per-address keys would never limit anything). IPv4-mapped IPv6 counts as IPv4.
 */
export function rateLimitKey(ip: string | null | undefined): string {
  if (!ip) return "local";
  const g = ipv6Groups(ip);
  if (!g) return ip.trim();
  if (g.slice(0, 5).every((x) => x === "0") && g[5] === "ffff") {
    const hi = parseInt(g[6] as string, 16);
    const lo = parseInt(g[7] as string, 16);
    return `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
  }
  return `${g.slice(0, 4).join(":")}::/64`;
}

/**
 * Browser-only writes (security review M2). A cross-site page can fire a "simple" no-cors POST at
 * us; browsers label it `Sec-Fetch-Site: cross-site` and add a foreign `Origin`. We accept
 * `same-origin` (our SPA) and `none` (typed or bookmarked), or, without Fetch Metadata, an Origin
 * equal to our own. Scripts can fake headers; this only stops other websites using visitors as a botnet.
 */
export function isBrowserSameOrigin(req: Request): boolean {
  const site = req.headers.get("sec-fetch-site");
  if (site !== null) return site === "same-origin" || site === "none";
  const origin = req.headers.get("origin");
  return origin !== null && origin === new URL(req.url).origin;
}

/** Seconds until 00:00 UTC (when the daily budget resets), at least 1. */
export function secondsUntilNextUtcDay(now: number): number {
  const d = new Date(now);
  const next = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
  return Math.max(1, Math.ceil((next - now) / 1000));
}
