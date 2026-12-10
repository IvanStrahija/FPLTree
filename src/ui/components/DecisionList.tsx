import { useMemo, useState } from "react";
import type { Decision, ReplayPolicy } from "../../engine/types";
import type { BranchRow, TreeView } from "../hooks/useTreeView";
import { POLICY_LABEL, fmtDelta, toneGlyph, toneOf } from "../lib/format";
import { describeDecision } from "../lib/routes";

type SortKey = "gw" | "name" | "follow-slot" | "freeze";
interface Row {
  decision: Decision;
  name: string;
  byPolicy: Partial<Record<ReplayPolicy, BranchRow>>;
}

const KIND: Record<Decision["kind"], string> = { transfer: "Transfer", "transfer-set": "All transfers", chip: "Chip" };

export function DecisionList({ view }: { view: TreeView }) {
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "follow-slot", dir: -1 });
  const { data, window: w } = view;

  const all = useMemo<Row[]>(
    () =>
      data.decisions.map((decision) => {
        const byPolicy: Row["byPolicy"] = {};
        for (const r of view.rows) {
          const key = r.branch.route.key;
          if (key.freezeFrom === undefined && key.reverted.length === 1 && key.reverted[0] === decision.id) byPolicy[r.branch.policy] = r;
        }
        // Freeze routes are cut at a GW: they answer "what if I'd stopped transferring here" for a GW's whole
        // transfer set, so show them on the set (or on the only transfer of that GW).
        const sameGw = data.decisions.filter((d) => d.gameweek === decision.gameweek && d.kind !== "chip");
        const wholeGw = decision.kind === "transfer-set" || (decision.kind === "transfer" && sameGw.length === 1);
        if (wholeGw) {
          const firstTransferGw = Math.min(...data.decisions.filter((d) => d.kind !== "chip").map((d) => d.gameweek));
          const cut = view.rows.find((r) => r.branch.route.key.freezeFrom === decision.gameweek)
            ?? (decision.gameweek === firstTransferGw ? view.rows.find((r) => r.branch.route.key.freezeFrom === 1) : undefined);
          if (cut) byPolicy.freeze = cut;
        }
        return { decision, name: describeDecision(decision, data), byPolicy };
      }),
    [data, view.rows],
  );

  const rows = useMemo(() => {
    const inWindow = all.filter((r) => r.decision.gameweek >= w.from && r.decision.gameweek <= w.to);
    const val = (r: Row, key: SortKey): number | string | null => {
      if (key === "gw") return r.decision.gameweek;
      if (key === "name") return r.name.toLowerCase();
      return r.byPolicy[key]?.delta ?? null;
    };
    return [...inWindow].sort((a, b) => {
      const x = val(a, sort.key);
      const y = val(b, sort.key);
      if (x === null && y === null) return a.decision.gameweek - b.decision.gameweek;
      if (x === null) return 1; // routes that don't exist always sink
      if (y === null) return -1;
      const c = typeof x === "string" ? x.localeCompare(String(y)) : x - (y as number);
      return c * sort.dir || a.decision.gameweek - b.decision.gameweek;
    });
  }, [all, w, sort]);

  const maxAbs = Math.max(1, ...rows.flatMap((r) => Object.values(r.byPolicy).map((b) => Math.abs(b.delta))));
  const hidden = all.length - rows.length;

  const th = (key: SortKey, label: string, className = "") => {
    const active = sort.key === key;
    return (
      <th className={className} aria-sort={active ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
        <button
          type="button"
          className={`sortbtn${active ? " is-active" : ""}`}
          onClick={() => setSort({ key, dir: active ? (sort.dir === 1 ? -1 : 1) : key === "name" || key === "gw" ? 1 : -1 })}
        >
          {label}
          <span aria-hidden>{active ? (sort.dir === 1 ? " \u2191" : " \u2193") : " \u2195"}</span>
        </button>
      </th>
    );
  };

  const cell = (r: Row, policy: ReplayPolicy) => {
    const row = r.byPolicy[policy];
    if (!row) {
      return (
        <td className="dl__cell dl__cell--none" title="There is no separate route for this decision under this policy">
          &mdash;
        </td>
      );
    }
    const tone = toneOf(row.delta);
    const selected = view.selected.includes(row.branch.id);
    return (
      <td className="dl__cell">
        <button
          type="button"
          className={`dl__btn${selected ? " is-selected" : ""}`}
          onClick={(e) => view.select(row.branch.id, e.shiftKey || e.metaKey || e.ctrlKey)}
          onPointerEnter={() => view.setHover(row.branch.id)}
          onPointerLeave={() => view.setHover(null)}
          aria-pressed={selected}
          aria-label={`${r.name}, ${POLICY_LABEL[policy]}: ${fmtDelta(row.delta)} points`}
        >
          <span className={`delta delta--${tone}`}>
            {toneGlyph(tone)} {fmtDelta(row.delta)}
          </span>
          <span className="dl__bar" aria-hidden>
            <i className={`dl__fill dl__fill--${tone}`} style={{ width: `${(Math.abs(row.delta) / maxAbs) * 100}%` }} />
          </span>
        </button>
      </td>
    );
  };

  const verdict = (r: Row) => {
    const d = (r.byPolicy["follow-slot"] ?? r.byPolicy.freeze)?.delta;
    if (d === undefined) return "";
    if (d > 0) return `Cost you ${d}`;
    if (d < 0) return `Earned you ${Math.abs(d)}`;
    return "No difference";
  };

  return (
    <section className="panel" aria-labelledby="dl-h">
      <header className="panel__head">
        <div>
          <h2 id="dl-h" className="panel__title">
            Decisions, ranked
          </h2>
          <p className="panel__sub">
            Route Delta if you hadn&rsquo;t made each decision (GW{w.from}&ndash;{w.to}).{" "}
            <b className="delta delta--up">&#9650; positive</b> = skipping it would have scored more, so it cost you.
            {hidden > 0 && ` ${hidden} decision${hidden > 1 ? "s" : ""} outside the window not shown.`}
          </p>
        </div>
      </header>
      <div className="dl__scroll">
        <table className="dl">
          <thead>
            <tr>
              {th("gw", "GW", "dl__gw")}
              {th("name", "Decision")}
              {th("follow-slot", "Follow-the-slot")}
              {th("freeze", "Freeze")}
              <th className="dl__verdict">Verdict</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.decision.id} className={r.byPolicy["follow-slot"] && view.hover === r.byPolicy["follow-slot"].branch.id ? "is-hover" : ""}>
                <td className="dl__gw">{r.decision.gameweek}</td>
                <td className="dl__name">
                  <span className={`kind kind--${r.decision.kind}`}>{r.decision.kind === "chip" ? "CHIP" : r.decision.kind === "transfer" ? "TRF" : "SET"}</span>
                  {r.name}
                  <small>{KIND[r.decision.kind]}</small>
                </td>
                {cell(r, "follow-slot")}
                {cell(r, "freeze")}
                <td className="dl__verdict">{verdict(r)}</td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={5} className="dl__empty">
                  No decisions in this window.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
