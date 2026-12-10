import { useCallback, useEffect, useState } from "react";

/** The team ID lives in the URL (?team=123) so a tree can be shared and the back button works. */
/** Team id used in the URL for the demo (the anonymised fixture id). Only `?demo=1` selects the demo. */
export const DEMO_TEAM_ID = "1000001";
export type AppViewParam = "story" | "analyst";

function read(): { team: string; view: AppViewParam } {
  const q = new URLSearchParams(window.location.search);
  return {
    // ?demo=1 is a shortcut for the demo team.
    team: q.get("team") ?? (q.get("demo") ? DEMO_TEAM_ID : ""),
    view: q.get("view") === "analyst" ? "analyst" : "story",
  };
}

export function useTeamParam() {
  const [state, setState] = useState(read);
  useEffect(() => {
    const onPop = () => setState(read());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const push = useCallback((edit: (q: URLSearchParams) => void) => {
    const url = new URL(window.location.href);
    edit(url.searchParams);
    window.history.pushState(null, "", url);
    setState(read());
  }, []);
  const go = useCallback(
    (next: string | null) =>
      push((q) => {
        q.delete("demo");
        if (next) q.set("team", next);
        else q.delete("team");
      }),
    [push],
  );
  const setView = useCallback(
    (v: AppViewParam) =>
      push((q) => {
        if (v === "analyst") q.set("view", "analyst");
        else q.delete("view");
      }),
    [push],
  );
  return { team: state.team, view: state.view, go, setView };
}

/** A valid FPL team ID is a positive integer (digits only, no leading zero). */
export function parseTeamId(input: string): number | null {
  const s = input.trim();
  if (!/^[1-9]\d{0,9}$/.test(s)) return null;
  const n = Number(s);
  return Number.isSafeInteger(n) ? n : null;
}
