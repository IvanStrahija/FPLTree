/// <reference types="node" />
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildSnapshot, type RawFplBundle } from "../src/snapshot";
import { MAX_FPL_BODY_BYTES } from "./config";
import { fplFetch } from "./fpl/client";
import { FplTransientError, fplBytes } from "./fpl/get";
import { entryBytes, pickEntry } from "./ingest/entry";

afterEach(() => vi.unstubAllGlobals());

describe("L3: FPL fetches", () => {
  const stubFetch = (res: () => Response) => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => res());
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  };

  it("never follows redirects", async () => {
    const f = stubFetch(() => new Response("{}"));
    await fplFetch("event-status/");
    expect(f.mock.calls[0]?.[0]).toBe("https://fantasy.premierleague.com/api/event-status/");
    // "manual", not "error": workerd needs the fetch_redirect_error compat flag for "error"
    expect(f.mock.calls[0]?.[1]).toMatchObject({ redirect: "manual" });
  });

  it("treats a 3xx answer as a transient failure and does not read its body", async () => {
    const cancel = vi.fn();
    stubFetch(() => new Response(new ReadableStream({ cancel }), { status: 302, headers: { location: "https://evil.example/x.json" } }));
    await expect(fplBytes("event-status/")).rejects.toThrow(FplTransientError);
    await expect(fplBytes("event-status/")).rejects.toThrow(/302/);
    expect(cancel).toHaveBeenCalled();
  });

  it("treats a network failure as a transient failure", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("network");
    });
    await expect(fplBytes("event-status/")).rejects.toBeInstanceOf(FplTransientError);
  });

  it("rejects an oversize body by Content-Length without reading it", async () => {
    const cancel = vi.fn();
    stubFetch(() => {
      const body = new ReadableStream({ cancel });
      return new Response(body, { headers: { "content-length": String(MAX_FPL_BODY_BYTES + 1) } });
    });
    await expect(fplBytes("bootstrap-static/")).rejects.toThrow(/too large/);
    await Promise.resolve();
    expect(cancel).toHaveBeenCalled();
  });

  it("rejects an oversize body that had no Content-Length, after the read", async () => {
    stubFetch(() => new Response("[" + "1,".repeat(40) + "1]"));
    await expect(fplBytes("event-status/", 50)).rejects.toBeInstanceOf(FplTransientError);
    await expect(fplBytes("event-status/", 50)).rejects.toThrow(/too large/);
  });

  it("returns normal bodies, including bootstrap-sized ones", async () => {
    stubFetch(() => new Response('{"ok":true}'));
    expect(new TextDecoder().decode(await fplBytes("event-status/"))).toBe('{"ok":true}');
    stubFetch(() => new Response("[" + "0,".repeat(1_000_000) + "0]")); // ~2 MB
    expect((await fplBytes("bootstrap-static/")).byteLength).toBeGreaterThan(1_900_000);
  });
});

describe("L1: entry.json is stored whitelisted", () => {
  // Shape of FPL's entry/{id}/ (field names from the public API; values are made up).
  const raw = {
    id: 1000001,
    joined_time: "2026-07-01T10:00:00Z",
    started_event: 1,
    favourite_team: 5,
    player_first_name: "Manager",
    player_last_name: "A",
    player_region_id: 99,
    player_region_name: "Somewhere",
    player_region_iso_code_short: "XX",
    player_region_iso_code_long: "XXX",
    summary_overall_points: 800,
    summary_overall_rank: 12345,
    current_event: 14,
    leagues: { classic: [{ id: 1, name: "Our private office league", short_name: "pr" }], h2h: [], cup: {} },
    name: "Team A",
    kit: null,
  };

  it("keeps only the team name, id and start GW (no real manager name)", () => {
    expect(pickEntry(raw)).toEqual({
      id: 1000001,
      name: "Team A",
      started_event: 1,
    });
  });

  it("serialises to bytes with no trace of leagues, region or join time", () => {
    const text = new TextDecoder().decode(entryBytes(raw));
    expect(JSON.parse(text)).toEqual(pickEntry(raw));
    for (const leak of ["leagues", "private office", "region", "joined_time", "Somewhere", "favourite_team", "kit", "player_first_name", "player_last_name", "Manager"]) {
      expect(text).not.toContain(leak);
    }
  });

  it("loses nothing buildSnapshot needs except the (never displayed) real name", () => {
    const path = fileURLToPath(new URL("../test/fixtures/anon/manager-a.bundle.json", import.meta.url).href);
    const bundle = JSON.parse(readFileSync(path, "utf8")) as RawFplBundle;
    const full = { ...bundle, entry: { ...(bundle.entry as object), ...raw, id: (bundle.entry as { id: number }).id, name: "Team A" } };
    const whitelisted = { ...bundle, entry: JSON.parse(new TextDecoder().decode(entryBytes(full.entry))) as unknown };
    const a = buildSnapshot(whitelisted);
    const b = buildSnapshot(full);
    expect({ ...a, manager: { ...a.manager, playerName: "" } }).toEqual({ ...b, manager: { ...b.manager, playerName: "" } });
    expect(a.manager).toMatchObject({ teamName: "Team A", playerName: "", startedEvent: 1 });
  });

  it("leaves out missing or wrongly typed fields instead of inventing values", () => {
    expect(pickEntry({ id: 5, name: 7, started_event: "1" })).toEqual({ id: 5 });
  });

  it("refuses anything that is not an entry object (a transient error: retried later)", () => {
    for (const bad of [null, [], "x", 3, { name: "no id" }, { id: "5" }]) {
      expect(() => pickEntry(bad), JSON.stringify(bad)).toThrow(FplTransientError);
    }
  });
});
