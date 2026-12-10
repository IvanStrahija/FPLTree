import { useEffect, useState } from "react";
import type { TreeData } from "../model";
import { TreeSourceError } from "../source/TreeSource";
import type { LoadPhase, TreeErrorCode, TreeSource } from "../source/TreeSource";

export type LoadState =
  | { status: "loading"; phase: LoadPhase }
  | { status: "ready"; data: TreeData }
  | { status: "error"; code: TreeErrorCode; message: string };

/** Loads one Manager's tree from a TreeSource; cancels on id change/unmount; `retry` reloads. */
export function useTreeLoad(source: TreeSource, managerId: number): { state: LoadState; retry: () => void } {
  const [state, setState] = useState<LoadState>({ status: "loading", phase: { phase: "checking" } });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const ctrl = new AbortController();
    setState({ status: "loading", phase: { phase: "checking" } });
    source
      .load(managerId, {
        signal: ctrl.signal,
        onPhase: (phase) => {
          if (!ctrl.signal.aborted) setState({ status: "loading", phase });
        },
      })
      .then((data) => {
        if (!ctrl.signal.aborted) setState({ status: "ready", data });
      })
      .catch((e: unknown) => {
        if (ctrl.signal.aborted) return;
        if (e instanceof TreeSourceError) setState({ status: "error", code: e.code, message: e.message });
        else setState({ status: "error", code: "server", message: "Something went wrong." });
      });
    return () => ctrl.abort();
  }, [source, managerId, attempt]);

  return { state, retry: () => setAttempt((n) => n + 1) };
}
