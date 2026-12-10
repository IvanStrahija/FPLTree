// Raw recording -> committable anonymised fixture.
//   node scripts/anonymize-fixture.ts [rawPath] [outPath]
// Usage: node scripts/anonymize-fixture.ts test/fixtures/raw/<team-id>.bundle.json  (output default: test/fixtures/anon/manager-a.bundle.json)
// Keeps public footballer/club data; drops everything personal (names, leagues, region, joined time...).

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { playersNeeded } from "../src/snapshot/players-needed.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const rawPath = resolve(root, process.argv[2] ?? "test/fixtures/raw/manager.bundle.json");
const outPath = resolve(root, process.argv[3] ?? "test/fixtures/anon/manager-a.bundle.json");
const ANON_ID = 1000001;

type Json = Record<string, any>;
const raw = JSON.parse(readFileSync(rawPath, "utf8")) as Json;
const realId: number = raw.entry.id;

const needed = playersNeeded(raw as any);
const neededSet = new Set(needed);

const bootstrap = {
  teams: raw.bootstrap.teams,
  events: raw.bootstrap.events,
  element_types: raw.bootstrap.element_types,
  game_settings: raw.bootstrap.game_settings,
  game_config: { scoring: raw.bootstrap.game_config.scoring },
  chips: raw.bootstrap.chips,
  elements: (raw.bootstrap.elements as Json[]).filter((e) => neededSet.has(e.id)),
};

const entry = {
  id: ANON_ID,
  started_event: raw.entry.started_event,
  current_event: raw.entry.current_event,
  name: "Team A",
  player_first_name: "Manager",
  player_last_name: "A",
};

const history = {
  current: raw.history.current,
  chips: raw.history.chips,
  past: [],
};

const transfers = (raw.transfers as Json[]).map((t) => ({ ...t, entry: ANON_ID }));

const picks: Record<number, unknown> = {};
for (const [gw, p] of Object.entries(raw.picks as Record<string, Json>)) {
  picks[Number(gw)] = {
    ...p,
    automatic_subs: (p.automatic_subs as Json[]).map((s) => ({ ...s, entry: ANON_ID })),
  };
}

const live: Record<number, unknown> = {};
for (const [gw, l] of Object.entries(raw.live as Record<string, Json>)) {
  live[Number(gw)] = { elements: (l.elements as Json[]).filter((e) => neededSet.has(e.id)) };
}

const elementSummaries: Record<number, unknown> = {};
for (const [pid, s] of Object.entries(raw.elementSummaries as Record<string, Json>)) {
  // Ownership/transfer-popularity counters are not needed (and may contain the id digits by chance).
  const history = (s.history as Json[]).map(
    ({ selected: _s, transfers_in: _i, transfers_out: _o, transfers_balance: _b, ...rest }) => rest,
  );
  elementSummaries[Number(pid)] = { history, fixtures: [], history_past: [] };
}

const out = { bootstrap, entry, history, transfers, picks, live, elementSummaries };
const text = JSON.stringify(out);

// Safety net: refuse to write if anything personal survived.
const forbidden = [String(realId), raw.entry.player_first_name, raw.entry.player_last_name, raw.entry.name];
for (const f of forbidden) {
  if (f && text.includes(String(f))) throw new Error(`anonymisation failed: output still contains "${f}"`);
}

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, text);
console.log(`wrote ${outPath} (${(text.length / 1024).toFixed(0)} KiB), ${needed.length} players`);
