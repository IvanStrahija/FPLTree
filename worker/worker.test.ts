import { describe, expect, it } from "vitest";
import { isManagerRootPath } from "./ingest/sync";
import {
  backoffSeconds,
  bootstrapNeedsRefresh,
  contiguousLatest,
  finalCandidates,
  fixturesAllFinished,
  gwsToArchive,
  parseEventStatus,
  planManager,
  type ManagerState,
} from "./ingest/plan";
import { FETCH_BUDGET } from "./config";
import { looksLikeJson } from "./fpl/get";
import { isAllowedFplPath } from "./fpl/client";
import { isIngestMessage } from "./ingest/messages";
import {
  bootstrapKey,
  elementSummaryKey,
  entryKey,
  entryKindFromKey,
  liveKey,
  numberFromKey,
  picksKey,
} from "./storage/keys";
import { parseManagerId } from "./validate";

describe("keys", () => {
  it("lays out the season-prefixed objects", () => {
    expect(bootstrapKey("2026-27")).toBe("2026-27/bootstrap/latest.json");
    expect(liveKey("2026-27", 3)).toBe("2026-27/live/3.json");
    expect(entryKey("2026-27", 1000001, "history")).toBe("2026-27/entry/1000001/history.json");
    expect(picksKey("2026-27", 1000001, 14)).toBe("2026-27/entry/1000001/picks/14.json");
    expect(elementSummaryKey("2026-27", 9)).toBe("2026-27/element-summary/9.json");
  });
  it("parses keys back", () => {
    expect(numberFromKey("2026-27/entry/1/picks/14.json")).toBe(14);
    expect(numberFromKey("2026-27/entry/1/history.json")).toBeNull();
    expect(entryKindFromKey("2026-27/entry/1/transfers.json")).toBe("transfers");
    expect(entryKindFromKey("2026-27/entry/1/picks/3.json")).toBeNull();
  });
});

describe("parseManagerId", () => {
  it("accepts positive integers", () => {
    expect(parseManagerId("1000001")).toBe(1000001);
    expect(parseManagerId("1")).toBe(1);
  });
  it("rejects junk and out-of-range", () => {
    for (const bad of ["0", "-5", "01", "1.5", "1e3", "abc", "", " 5", "20000001", "100000000", "1234567890"]) {
      expect(parseManagerId(bad)).toBeNull();
    }
    expect(parseManagerId("20000000")).toBe(20_000_000);
    expect(parseManagerId("13000000")).toBe(13_000_000);
  });
});

describe("event-status finalisation", () => {
  // Real shape, verified against the live API 2026-12-10.
  const live = (rows: [number, boolean][], leagues = "Updated") =>
    parseEventStatus({ status: rows.map(([event, bonus_added]) => ({ bonus_added, date: "2026-12-05", event, points: "r" })), leagues });

  it("parses the payload and tolerates junk", () => {
    expect(live([[14, true], [14, true]])).toEqual({
      rows: [{ event: 14, bonus_added: true }, { event: 14, bonus_added: true }],
      leaguesUpdated: true,
    });
    expect(parseEventStatus(null)).toEqual({ rows: [], leaguesUpdated: false });
    expect(parseEventStatus({ status: [null, { event: "x" }, { event: 3 }], leagues: "Updating" })).toEqual({
      rows: [{ event: 3, bonus_added: false }],
      leaguesUpdated: false,
    });
  });
  it("proposes the GW itself when every row has bonus and leagues are Updated", () => {
    expect(finalCandidates(live([[14, true], [14, true]]), 0)).toEqual([14, 13]);
    expect(finalCandidates(live([[14, true], [14, true]]), 13)).toEqual([14]);
  });
  it("is quiet when the GW is already known final", () => {
    expect(finalCandidates(live([[14, true], [14, true]]), 14)).toEqual([]);
  });
  it("falls back to the previous GW while the current one is still awaiting bonus or leagues", () => {
    expect(finalCandidates(live([[15, true], [15, false]]), 13)).toEqual([14]);
    expect(finalCandidates(live([[15, true], [15, true]], "Updating"), 13)).toEqual([14]);
    expect(finalCandidates(live([[15, false]]), 14)).toEqual([]);
  });
  it("uses the newest event in the rows", () => {
    expect(finalCandidates(live([[14, true], [15, false]]), 13)).toEqual([14]);
  });
  it("proposes nothing between GWs or for GW1 in progress", () => {
    expect(finalCandidates(live([]), 5)).toEqual([]);
    expect(finalCandidates(live([[1, false]]), 0)).toEqual([]);
  });
  it("confirms with fixtures: non-empty and all finished", () => {
    expect(fixturesAllFinished([{ finished: true }, { finished: true }])).toBe(true);
    expect(fixturesAllFinished([{ finished: true }, { finished: false, finished_provisional: true }])).toBe(false);
    expect(fixturesAllFinished([])).toBe(false);
    expect(fixturesAllFinished(null)).toBe(false);
  });
});

describe("archive planning", () => {
  it("every GW up to the latest final is final; archive the ones missing, ascending", () => {
    expect(gwsToArchive(4, new Set())).toEqual([1, 2, 3, 4]);
    expect(gwsToArchive(4, new Set([1, 3]))).toEqual([2, 4]);
    expect(gwsToArchive(0, new Set())).toEqual([]);
    expect(gwsToArchive(2, new Set([1, 2, 3]))).toEqual([]);
  });
  it("counts only a gap-free archived prefix as the latest archived GW", () => {
    expect(contiguousLatest([])).toBe(0);
    expect(contiguousLatest([1, 2, 3])).toBe(3);
    expect(contiguousLatest([1, 2, 4, 5])).toBe(2);
    expect(contiguousLatest([2, 3])).toBe(0);
  });
  it("refreshes bootstrap when missing, a day old, or a GW just became final", () => {
    const day = 24 * 60 * 60_000;
    const base = { now: 10 * day, maxAgeMs: day, newlyFinal: false };
    expect(bootstrapNeedsRefresh({ ...base, fetchedAt: null })).toBe(true);
    expect(bootstrapNeedsRefresh({ ...base, fetchedAt: 10 * day - 1000 })).toBe(false);
    expect(bootstrapNeedsRefresh({ ...base, fetchedAt: 9 * day })).toBe(true);
    expect(bootstrapNeedsRefresh({ ...base, fetchedAt: 10 * day - 1000, newlyFinal: true })).toBe(true);
    expect(bootstrapNeedsRefresh({ ...base, fetchedAt: Number.NaN })).toBe(true);
  });
});

describe("Free-plan batching", () => {
  it("keeps FETCH_BUDGET at 8 or fewer (10 ms CPU per invocation)", () => {
    expect(FETCH_BUDGET).toBeLessThanOrEqual(8);
  });
  it("splits a real-sized (53-object) backfill into chunks of at most FETCH_BUDGET and finishes", () => {
    // 3 entry objects, then 14 picks, then 36 element-summaries: 53 fetches.
    const s: ManagerState = {
      latestArchivedGw: 14,
      archivedGws: Array.from({ length: 14 }, (_, i) => i + 1),
      topFetchedAt: {},
      playedGws: null,
      havePicks: new Set(),
      playerIds: null,
      elementFetchedAt: new Map(),
    };
    const players = Array.from({ length: 36 }, (_, i) => 100 + i);
    let invocations = 0;
    let fetched = 0;
    for (; invocations < 20; invocations++) {
      const plan = planManager(s);
      if (plan.tasks.length === 0 && s.playedGws !== null && s.playerIds !== null) break;
      const chunk = plan.tasks.slice(0, FETCH_BUDGET);
      if (chunk.length === 0) {
        // The sync loop supplies history-derived inputs when the plan needs them.
        if (s.playedGws === null) s.playedGws = s.archivedGws;
        else if (s.playerIds === null) s.playerIds = players;
        invocations--;
        continue;
      }
      expect(chunk.length).toBeLessThanOrEqual(FETCH_BUDGET);
      for (const t of chunk) {
        fetched++;
        if (t.kind === "picks") s.havePicks = new Set(s.havePicks).add(t.gw);
        else if (t.kind === "element") s.elementFetchedAt = new Map(s.elementFetchedAt).set(t.id, 14);
        else s.topFetchedAt[t.kind] = 14;
      }
    }
    expect(fetched).toBe(53);
    expect(invocations).toBeLessThanOrEqual(Math.ceil(3 / FETCH_BUDGET) + Math.ceil(14 / FETCH_BUDGET) + Math.ceil(36 / FETCH_BUDGET));
  });
  it("allows only the FPL paths we need, including fixtures?event=N", () => {
    expect(isAllowedFplPath("fixtures/?event=14")).toBe(true);
    expect(isAllowedFplPath("fixtures/")).toBe(false);
    expect(isAllowedFplPath("event-status/")).toBe(true);
    expect(isAllowedFplPath("leagues-classic/1/standings/")).toBe(false);
  });
  it("rejects HTML masquerading as a response, accepts JSON with leading whitespace", () => {
    const buf = (s: string) => new TextEncoder().encode(s).buffer as ArrayBuffer;
    expect(looksLikeJson(buf('{"a":1}'))).toBe(true);
    expect(looksLikeJson(buf("\n [1]"))).toBe(true);
    expect(looksLikeJson(buf("<html>"))).toBe(false);
    expect(looksLikeJson(buf(""))).toBe(false);
  });
});

describe("planManager", () => {
  const base = (): ManagerState => ({
    latestArchivedGw: 3,
    archivedGws: [1, 2, 3],
    topFetchedAt: {},
    playedGws: null,
    havePicks: new Set(),
    playerIds: null,
    elementFetchedAt: new Map(),
  });

  it("starts with the three manager-level objects", () => {
    const p = planManager(base());
    expect(p.tasks).toEqual([{ kind: "entry" }, { kind: "history" }, { kind: "transfers" }]);
  });
  it("then fetches missing picks only for played, archived GWs", () => {
    const s = { ...base(), topFetchedAt: { entry: 3, history: 3, transfers: 3 }, playedGws: [2, 3, 4], havePicks: new Set([2]) };
    expect(planManager(s).tasks).toEqual([{ kind: "picks", gw: 3 }]);
  });
  it("then fetches missing or stale element-summaries", () => {
    const s: ManagerState = {
      ...base(),
      topFetchedAt: { entry: 3, history: 3, transfers: 3 },
      playedGws: [1],
      havePicks: new Set([1]),
      playerIds: [10, 11, 12],
      elementFetchedAt: new Map([
        [10, 3],
        [11, 2],
      ]),
    };
    expect(planManager(s).tasks).toEqual([
      { kind: "element", id: 11 },
      { kind: "element", id: 12 },
    ]);
  });
  it("is complete when nothing is missing, and refreshes after a newer GW", () => {
    const done: ManagerState = {
      ...base(),
      topFetchedAt: { entry: 3, history: 3, transfers: 3 },
      playedGws: [1],
      havePicks: new Set([1]),
      playerIds: [10],
      elementFetchedAt: new Map([[10, 3]]),
    };
    const p = planManager(done);
    expect(p.tasks).toEqual([]);
    expect(p.have).toBe(p.need);
    const next = planManager({ ...done, latestArchivedGw: 4, archivedGws: [1, 2, 3, 4] });
    expect(next.tasks.map((t) => t.kind)).toEqual(["entry", "history", "transfers"]);
  });
});

describe("misc", () => {
  it("backoff doubles and caps", () => {
    expect([1, 2, 3, 4, 10].map(backoffSeconds)).toEqual([30, 60, 120, 240, 600]);
  });
  it("validates queue messages", () => {
    expect(isIngestMessage({ t: "archive" })).toBe(true);
    expect(isIngestMessage({ t: "sync", id: 5 })).toBe(true);
    expect(isIngestMessage({ t: "sync" })).toBe(false);
    expect(isIngestMessage(null)).toBe(false);
  });
  it("treats only manager-level 404s as a bad team id", () => {
    expect(isManagerRootPath("entry/5/")).toBe(true);
    expect(isManagerRootPath("entry/5/history/")).toBe(true);
    expect(isManagerRootPath("entry/5/event/3/picks/")).toBe(false);
  });
});
