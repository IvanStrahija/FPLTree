/// <reference types="node" />
// Test helper: loads the committed, anonymised Manager A recording and maps it.
import { readFileSync } from "node:fs";
import type { Snapshot } from "../engine/types";
import { buildSnapshot } from "./build";
import type { RawFplBundle } from "./index";

export function loadManagerABundle(): RawFplBundle {
  const url = new URL("../../test/fixtures/anon/manager-a.bundle.json", import.meta.url);
  return JSON.parse(readFileSync(url, "utf8")) as RawFplBundle;
}

export function loadManagerASnapshot(): Snapshot {
  return buildSnapshot(loadManagerABundle());
}
