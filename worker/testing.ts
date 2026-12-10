/// <reference types="node" />
// Test helpers: a real SQLite behind the D1 API (node:sqlite, with the migrations applied) and fake
// R2 / Queue / rate-limit bindings. Test-only; never imported by the Worker.

import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";

const MIGRATIONS = fileURLToPath(new URL("../migrations/", import.meta.url).href);

export interface TestDb {
  d1: D1Database;
  sql: DatabaseSync;
}

/**
 * In-memory SQLite with every file in migrations/ applied, exposed through the parts of D1 we use.
 * `seedAfterFirst` runs after 0001 and before the later migrations (data that existed before them).
 */
export function createTestDb(seedAfterFirst?: (sql: DatabaseSync) => void): TestDb {
  const sql = new DatabaseSync(":memory:");
  const files = readdirSync(MIGRATIONS).filter((n) => n.endsWith(".sql")).sort();
  files.forEach((f, i) => {
    sql.exec(readFileSync(MIGRATIONS + f, "utf8"));
    if (i === 0) seedAfterFirst?.(sql);
  });
  const prepare = (query: string) => {
    let args: SQLInputValue[] = [];
    const stmt = {
      bind(...a: SQLInputValue[]) {
        args = a;
        return stmt;
      },
      async first() {
        return sql.prepare(query).get(...args) ?? null;
      },
      async all() {
        return { results: sql.prepare(query).all(...args) };
      },
      async run() {
        const r = sql.prepare(query).run(...args);
        return { meta: { changes: Number(r.changes) } };
      },
    };
    return stmt;
  };
  const d1 = {
    prepare,
    async batch(stmts: { run(): Promise<unknown> }[]) {
      return Promise.all(stmts.map((s) => s.run()));
    },
  } as unknown as D1Database;
  return { d1, sql };
}

export interface FakeObject {
  body: string;
  etag?: string;
}

export interface TestEnvOptions {
  objects?: Record<string, FakeObject>;
  /** false = the rate limiter says no */
  postAllowed?: boolean;
  getAllowed?: boolean;
  /** Override vars, e.g. { DAILY_NEW_MANAGERS: "2" } */
  vars?: Record<string, string>;
  sendFails?: boolean;
}

/** Everything the API touches, with spies on the queue and the limiters. */
export function createTestEnv(opts: TestEnvOptions = {}) {
  const { d1, sql } = createTestDb();
  const objects = opts.objects ?? {};
  const gets: string[] = [];
  const sent: unknown[] = [];
  const postKeys: string[] = [];
  const getKeys: string[] = [];
  const RAW = {
    async get(key: string, o?: { onlyIf?: Headers }) {
      gets.push(key);
      const obj = objects[key];
      if (!obj) return null;
      const meta = { httpEtag: `"${obj.etag ?? "e"}"` };
      if (o?.onlyIf?.get("if-none-match") === meta.httpEtag) return meta;
      return { ...meta, body: new Response(obj.body).body, json: async () => JSON.parse(obj.body) as unknown };
    },
    async head(key: string) {
      return objects[key] ? { key } : null;
    },
    async list({ prefix }: { prefix: string }) {
      return { objects: Object.keys(objects).filter((k) => k.startsWith(prefix)).map((key) => ({ key })), truncated: false };
    },
  };
  const INGEST = {
    async send(msg: unknown) {
      if (opts.sendFails) throw new Error("queue unavailable");
      sent.push(msg);
    },
    async sendBatch(msgs: { body: unknown }[]) {
      if (opts.sendFails) throw new Error("queue unavailable");
      for (const m of msgs) sent.push(m.body);
    },
  };
  const env = {
    DB: d1,
    RAW,
    INGEST,
    POST_LIMITER: { async limit({ key }: { key: string }) { postKeys.push(key); return { success: opts.postAllowed !== false }; } },
    GET_LIMITER: { async limit({ key }: { key: string }) { getKeys.push(key); return { success: opts.getAllowed !== false }; } },
    ...opts.vars,
  } as unknown as Env;
  return { env, sql, objects, gets, sent, postKeys, getKeys, RAW, INGEST };
}

/** Headers of a request a browser on the same origin would make. */
export const SAME_ORIGIN = { "sec-fetch-site": "same-origin" };

export function insertManager(
  sql: DatabaseSync,
  m: { id: number; status?: string; updatedAt?: number; lastSeenAt?: number; lastGw?: number; playerIds?: string; error?: string | null },
) {
  const now = Date.now();
  sql
    .prepare(
      "INSERT INTO managers (id, season, status, error, first_seen_at, updated_at, last_seen_at, last_gw_synced, player_ids) VALUES (?, '2026-27', ?, ?, ?, ?, ?, ?, ?)",
    )
    .run(m.id, m.status ?? "pending", m.error ?? null, now, m.updatedAt ?? now, m.lastSeenAt ?? now, m.lastGw ?? 0, m.playerIds ?? "[]");
}
