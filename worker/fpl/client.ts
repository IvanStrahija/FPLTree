const BASE = "https://fantasy.premierleague.com/api/";

const ALLOWED: RegExp[] = [
  /^bootstrap-static\/$/,
  /^fixtures\/$/,
  /^event\/\d+\/live\/$/,
  /^event-status\/$/,
  /^element-summary\/\d+\/$/,
  /^entry\/\d+\/$/,
  /^entry\/\d+\/history\/$/,
  /^entry\/\d+\/transfers\/$/,
  /^entry\/\d+\/event\/\d+\/picks\/$/,
];

const HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept: "application/json",
};

export class DisallowedFplPathError extends Error {
  constructor(path: string) {
    super(`FPL path not allowed: ${path}`);
  }
}

export function isAllowedFplPath(path: string): boolean {
  return ALLOWED.some((re) => re.test(path));
}

/** Fetch an allowlisted FPL API path (relative to the API base, e.g. "bootstrap-static/"). */
export function fplFetch(path: string): Promise<Response> {
  if (!isAllowedFplPath(path)) throw new DisallowedFplPathError(path);
  return fetch(BASE + path, { headers: HEADERS });
}
