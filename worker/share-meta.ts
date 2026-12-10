// Link previews for shared team links. GET /?team=<id>[&gw=N] returns the SPA shell with its
// OpenGraph/Twitter tags rewritten for that team (X, Reddit, Discord and WhatsApp crawlers don't run JS).
// Everything else on "/" is the untouched asset response.
//
// CPU: one D1 read, two small R2 reads (entry.json ~1 KB, history.json ~10-20 KB, parsed) and a
// streaming HTMLRewriter over a ~2 KB document. Expected well under 1-2 ms CPU on top of the usual
// request overhead (Free plan limit is 10 ms). Nothing is cached: the tags follow the latest sync.

import { SEASON } from "./config";
import { getManager } from "./db";
import { entryKey } from "./storage/keys";
import { parseManagerId } from "./validate";

export const SITE_ORIGIN = "https://fpltree.fplhindsight.workers.dev";
export const SHARE_DESCRIPTION =
  'Every transfer and chip branches into "what if I hadn\'t?". See where each route would have ended. Free, no login.';
export const MAX_NAME_CHARS = 40;
const MAX_GW = 38;

export interface ShareMeta {
  title: string;
  description: string;
  url: string;
}

/** A `gw` query value: a whole number 1..38, no sign, padding or exponent. Anything else is ignored. */
export function parseGw(raw: string | null): number | null {
  if (raw === null || !/^[1-9]\d?$/.test(raw)) return null;
  const n = Number(raw);
  return n <= MAX_GW ? n : null;
}

/** Collapse whitespace/control characters and cut to MAX_NAME_CHARS code points (adds "…" when cut). */
export function cleanTeamName(raw: string): string {
  // eslint-disable-next-line no-control-regex
  const s = raw.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u200b-\u200f\u202a-\u202e\u2066-\u2069]+/g, " ").replace(/\s+/g, " ").trim();
  const chars = Array.from(s);
  return chars.length > MAX_NAME_CHARS ? chars.slice(0, MAX_NAME_CHARS - 1).join("").trimEnd() + "…" : s;
}

export function buildShareMeta(p: { id: number; name: string; total: number; event: number; gw: number | null }): ShareMeta {
  return {
    title: `${cleanTeamName(p.name)}'s FPL season as a tree · ${p.total} pts after GW${p.event}`,
    description: SHARE_DESCRIPTION,
    url: `${SITE_ORIGIN}/?team=${p.id}${p.gw === null ? "" : `&gw=${p.gw}`}`,
  };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

/** Team name, latest net total and GW from the whitelisted entry.json / history.json. Null if anything is off. */
export async function readTeamSummary(env: Env, id: number): Promise<{ name: string; total: number; event: number } | null> {
  const [entryObj, historyObj] = await Promise.all([
    env.RAW.get(entryKey(SEASON, id, "entry")),
    env.RAW.get(entryKey(SEASON, id, "history")),
  ]);
  if (!entryObj || !historyObj) return null;
  const [entry, history] = (await Promise.all([entryObj.json(), historyObj.json()])) as [unknown, unknown];
  if (!isObj(entry) || !isObj(history)) return null;
  const name = entry["name"]; // the FPL team name; never player_first_name / player_last_name
  const current = history["current"];
  if (typeof name !== "string" || cleanTeamName(name) === "" || !Array.isArray(current) || current.length === 0) return null;
  const last: unknown = current[current.length - 1];
  if (!isObj(last)) return null;
  const total = last["total_points"];
  const event = last["event"];
  if (!Number.isInteger(total) || !Number.isInteger(event) || (event as number) < 1) return null;
  return { name, total: total as number, event: event as number };
}

/** Rewrite the tags of the SPA shell. setAttribute / setInnerContent escape the values. */
export function rewriteShell(res: Response, meta: ShareMeta): Response {
  const setContent = (value: string) => ({
    element(el: Element) {
      el.setAttribute("content", value);
    },
  });
  const out = new HTMLRewriter()
    .on("title", {
      element(el) {
        el.setInnerContent(meta.title);
      },
    })
    .on("#meta-og-title", setContent(meta.title))
    .on("#meta-tw-title", setContent(meta.title))
    .on("#meta-og-description", setContent(meta.description))
    .on("#meta-tw-description", setContent(meta.description))
    .on("#meta-og-url", setContent(meta.url))
    .transform(res);
  const headers = new Headers(out.headers);
  headers.delete("etag"); // the body no longer matches the asset's hash
  headers.delete("content-length");
  // Security headers (CSP etc.) are already on the asset response: env.ASSETS.fetch applies public/_headers,
  // and the rewriter keeps them. Verified with wrangler dev; share-meta.test.ts does not cover it.
  headers.set("cache-control", "public, max-age=0, must-revalidate");
  return new Response(out.body, { status: out.status, headers });
}

/** GET /: the SPA shell, with team-specific preview tags when `?team=` is a READY Manager. */
export async function serveIndex(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const id = parseManagerId(url.searchParams.get("team") ?? "");
  if (id === null) return env.ASSETS.fetch(request);
  try {
    const m = await getManager(env.DB, SEASON, id);
    if (!m || m.status !== "ready") return env.ASSETS.fetch(request);
    const summary = await readTeamSummary(env, id);
    if (!summary) return env.ASSETS.fetch(request);
    const meta = buildShareMeta({ id, ...summary, gw: parseGw(url.searchParams.get("gw")) });
    const shell = await env.ASSETS.fetch(request);
    if (!shell.ok || !(shell.headers.get("content-type") ?? "").includes("text/html")) return shell;
    return rewriteShell(shell, meta);
  } catch (err) {
    console.error("share meta failed", id, String(err));
    return env.ASSETS.fetch(request);
  }
}
