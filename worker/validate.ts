import { MAX_MANAGER_ID } from "./config";

/** Parse a `:id` path segment: a positive integer without sign, padding or exponent, up to MAX_MANAGER_ID. */
export function parseManagerId(raw: string): number | null {
  if (!/^[1-9]\d{0,8}$/.test(raw)) return null;
  const n = Number(raw);
  return n <= MAX_MANAGER_ID ? n : null;
}
