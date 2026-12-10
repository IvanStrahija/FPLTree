// GET /api/managers/:id/bundle: ONE response holding every raw object of a Manager, in the
// RawFplBundle shape (src/snapshot/index.ts), assembled by byte concatenation. Nothing is parsed or
// decoded: the R2 bodies are piped straight into the response (Free plan: 10 ms CPU, ADR 0004).
//
//   {"bootstrap":<bytes>,"entry":<bytes>,"history":<bytes>,"transfers":<bytes>,
//    "picks":{"1":<bytes>,...},"live":{"1":<bytes>,...},"elementSummaries":{"412":<bytes>,...}}

import type { Manifest } from "../src/client/types";
import { RAW_PREFIX } from "./manifest";

/** A literal piece of JSON, or an R2 object whose bytes are inserted as they are. */
export type BundleSegment = string | { key: string };

const keyOf = (path: string) => path.slice(RAW_PREFIX.length);

/** The segment list for a manifest. Object order inside each map is the manifest's (ascending ids). */
export function bundleSegments(m: Manifest): BundleSegment[] {
  const o = m.objects;
  const map = (name: string, paths: Record<number, string>): BundleSegment[] => {
    const out: BundleSegment[] = [`,"${name}":{`];
    Object.entries(paths).forEach(([n, path], i) => out.push(`${i === 0 ? "" : ","}"${Number(n)}":`, { key: keyOf(path) }));
    out.push("}");
    return out;
  };
  return [
    '{"bootstrap":',
    { key: keyOf(o.bootstrap) },
    ',"entry":',
    { key: keyOf(o.entry) },
    ',"history":',
    { key: keyOf(o.history) },
    ',"transfers":',
    { key: keyOf(o.transfers) },
    ...map("picks", o.picks),
    ...map("live", o.live),
    ...map("elementSummaries", o.elementSummaries),
    "}",
  ];
}

/** Strong validator: one bundle per (season, Manager, last synced GW). */
export const bundleEtag = (season: string, id: number, lastGw: number) => `"b-${season}-${id}-${lastGw}"`;

/** If-None-Match check with weak comparison (Cloudflare may weaken a strong ETag when it compresses). */
export function etagMatches(header: string | null | undefined, etag: string): boolean {
  if (!header) return false;
  return header.split(",").some((t) => {
    const tag = t.trim().replace(/^W\//, "");
    return tag === "*" || tag === etag;
  });
}

type Open = (key: string) => Promise<ReadableStream<Uint8Array> | null>;

/**
 * Stream the segments as one body. R2 objects are opened a few at a time ahead of the one being piped
 * (more than a handful of unread bodies would hit the 6-connection limit) and piped without being read
 * by JS: with IdentityTransformStream on workerd that is a native pipe. If an object is missing or fails
 * mid-way the stream is aborted, so the client sees a failed download rather than silently wrong JSON.
 *
 * `done` settles when everything was written (or the stream was aborted); it never rejects.
 */
export function streamBundle(segments: readonly BundleSegment[], open: Open, lookahead = 3): { body: ReadableStream<Uint8Array>; done: Promise<void> } {
  const { readable, writable } =
    typeof IdentityTransformStream === "function" ? new IdentityTransformStream() : new TransformStream<Uint8Array, Uint8Array>();
  const enc = new TextEncoder();
  const keys = segments.flatMap((s) => (typeof s === "string" ? [] : [s.key]));

  const run = async () => {
    const opened = new Map<number, Promise<ReadableStream<Uint8Array> | null>>();
    let next = 0;
    const fill = (upTo: number) => {
      for (; next < keys.length && next <= upTo; next++) {
        const p = open(keys[next] as string);
        p.catch(() => {}); // surfaced where it is awaited
        opened.set(next, p);
      }
    };
    fill(lookahead - 1);
    let k = 0;
    try {
      for (const seg of segments) {
        if (typeof seg === "string") {
          const w = writable.getWriter();
          await w.write(enc.encode(seg));
          w.releaseLock();
          continue;
        }
        const body = await opened.get(k);
        opened.delete(k);
        if (!body) throw new Error(`Bundle object missing in R2: ${seg.key}`);
        k++;
        fill(k + lookahead - 1);
        await body.pipeTo(writable, { preventClose: true });
      }
      await writable.close();
    } catch (err) {
      console.error("bundle stream failed", String(err));
      for (const p of opened.values()) void p.then((b) => b?.cancel(), () => {});
      await writable.abort(err).catch(() => {});
    }
  };
  return { body: readable, done: run() };
}
