// Records the raw FPL API responses for one entry into a RawFplBundle.
//   node scripts/record-fixture.ts <team-id>
// Output: test/fixtures/raw/<id>.bundle.json  (gitignored: contains real names, never commit).

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { playersNeeded } from "../src/snapshot/players-needed.ts";

const BASE = "https://fantasy.premierleague.com/api/";
const DELAY_MS = 150;
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function get(path: string, optional = false): Promise<unknown> {
  for (let attempt = 1; attempt <= 4; attempt++) {
    await sleep(DELAY_MS);
    const res = await fetch(BASE + path, { headers: { "User-Agent": UA, Accept: "application/json" } });
    if (res.ok) return res.json();
    if (res.status === 404 && optional) return null;
    if (res.status === 429 || res.status >= 500) {
      await sleep(1000 * attempt);
      continue;
    }
    throw new Error(`GET ${path} -> ${res.status}`);
  }
  throw new Error(`GET ${path} failed after retries`);
}

const id = Number(process.argv[2]);
if (!Number.isInteger(id) || id <= 0) {
  console.error("usage: node scripts/record-fixture.ts <entryId>");
  process.exit(1);
}

const bootstrap = (await get("bootstrap-static/")) as { events: { id: number; finished: boolean }[] };
const finished = bootstrap.events.filter((e) => e.finished).map((e) => e.id);
console.log(`finished GWs: ${finished.length}`);

const entry = await get(`entry/${id}/`);
const history = await get(`entry/${id}/history/`);
const transfers = await get(`entry/${id}/transfers/`);

const picks: Record<number, unknown> = {};
const live: Record<number, unknown> = {};
for (const gw of finished) {
  const p = await get(`entry/${id}/event/${gw}/picks/`, true);
  if (p) picks[gw] = p; // null before the entry started
  live[gw] = await get(`event/${gw}/live/`);
  console.log(`GW${gw} ok`);
}

const partial = { bootstrap, entry, history, transfers, picks, live };
const needed = playersNeeded(partial);
console.log(`players needed: ${needed.length}`);
const elementSummaries: Record<number, unknown> = {};
for (const pid of needed) elementSummaries[pid] = await get(`element-summary/${pid}/`);

const out = resolve(dirname(fileURLToPath(import.meta.url)), `../test/fixtures/raw/${id}.bundle.json`);
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify({ ...partial, elementSummaries }));
console.log(`wrote ${out}`);
