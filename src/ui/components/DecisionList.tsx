import { useMemo, useState } from "react";
import { usePhone } from "../hooks/useMediaQuery";
import type { Decision, ReplayPolicy } from "../../engine/types";
import type { BranchRow, TreeView } from "../hooks/useTreeView";
import { POLICY_LABEL, fmtDelta, toneGlyph, toneOf } from "../lib/format";
import { describeDecision } from "../lib/routes";

type SortKey = "gw" | "name" | "follow-slot" | "freeze";
interface Row {
  decision: Decision;
  name: string;
  byPolicy: Partial<Record<ReplayPolicy, BranchRow>>;
  /** A reverted Wildcard only: the "No Wildcard, plus one −4 hit" variant. */
  hit?: BranchRow;
}

const KIND: Record<Decision["kind"], string> = { transfer: "Transfer", "transfer-set": "All transfers", chip: "Chip" };

export function DecisionList({ view }: { view: TreeView }) {
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "follow-slot", dir: -1 });
  const { data, window: w } = view;
  const gwOnly = view.span === "gw";
  const phone = usePhone();

  const all = useMemo<Row[]>(
    () =>
      data.decisions.map((decision) => {
        const byPolicy: Row["byPolicy"] = {};
        let hit: BranchRow | undefined;
        for (const r of view.rows) {
          const key = r.branch.route.key;
          // exact match: the Wildcard "plus one −4 hit" variant shares the reverted Decision with the default route
          if (key.freezeFrom === undefined && key.reverted.length === 1 && key.reverted[0] === decision.id) {
            if (key.wildcardExtra) hit = r;
            else byPolicy[r.branch.policy] = r;
          }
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
        return { decision, name: describeDecision(decision, data), byPolicy, hit };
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

  const maxAbs = Math.max(1, ...rows.flatMap((r) => [...Object.values(r.byPolicy), ...(r.hit ? [r.hit] : [])].map((b) => Math.abs(b.delta))));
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

  /** The delta button of one route (null when it doesn't exist). */
  const deltaButton = (row: BranchRow, aria: string) => {
    const tone = toneOf(row.delta);
    const selected = view.selected.includes(row.branch.id);
    return (
      <button
        type="button"
        className={`dl__btn${selected ? " is-selected" : ""}`}
        onClick={(e) => view.select(row.branch.id, e.shiftKey || e.metaKey || e.ctrlKey)}
        onPointerEnter={() => view.setHover(row.branch.id)}
        onPointerLeave={() => view.setHover(null)}
        aria-pressed={selected}
        aria-label={`${aria}: ${fmtDelta(row.delta)} points`}
      >
        <span className={`delta delta--${tone}`}>
          {toneGlyph(tone)} {fmtDelta(row.delta)}
        </span>
        <span className="dl__bar" aria-hidden>
          <i className={`dl__fill dl__fill--${tone}`} style={{ width: `${(Math.abs(row.delta) / maxAbs) * 100}%` }} />
        </span>
      </button>
    );
  };

  /** The delta button of one decision under one policy (null when that route doesn't exist). Under Follow-the-slot a Wildcard also shows its "plus one −4 hit" variant. */
  const policyButton = (r: Row, policy: ReplayPolicy) => {
    const row = r.byPolicy[policy];
    if (!row) return null;
    const hit = policy === "follow-slot" ? r.hit : undefined;
    return (
      <>
        {deltaButton(row, `${r.name}, ${POLICY_LABEL[policy]}`)}
        {hit && (
          <div className="dl__hit">
            <span className="dl__hitlabel">and one &minus;4 hit</span>
            {deltaButton(hit, `${r.name}, no Wildcard plus one \u22124 hit`)}
          </div>
        )}
      </>
    );
  };

  const cell = (r: Row, policy: ReplayPolicy) => {
    const btn = policyButton(r, policy);
    if (!btn) {
      return (
        <td className="dl__cell dl__cell--none" title="There is no separate route for this decision under this policy">
          &mdash;
        </td>
      );
    }
    return <td className="dl__cell">{btn}</td>;
  };

  const verdict = (r: Row) => {
    const d = (r.byPolicy["follow-slot"] ?? r.byPolicy.freeze)?.delta;
    if (d === undefined) return "";
    const when = gwOnly ? ` in GW${r.decision.gameweek}` : "";
    if (d > 0) return `Cost you ${d}${when}`;
    if (d < 0) return `Earned you ${Math.abs(d)}${when}`;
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
            {gwOnly ? (
              <>Points difference in the gameweek of each decision, if you hadn&rsquo;t made it (decisions from GW{w.from}&ndash;{w.to}).</>
            ) : (
              <>Route Delta if you hadn&rsquo;t made each decision (GW{w.from}&ndash;{w.to}).</>
            )}{" "}
            <b className="delta delta--up">&#9650; positive</b> = skipping it would have scored more, so it cost you.
            {hidden > 0 && ` ${hidden} decision${hidden > 1 ? "s" : ""} outside the window not shown.`}
          </p>
        </div>
      </header>
      {phone ? (
        <>
          <div className="dlc__sort" role="group" aria-label="Sort decisions by">
            {(["follow-slot", "freeze", "gw", "name"] as SortKey[]).map((k) => {
              const active = sort.key === k;
              const label = k === "gw" ? "GW" : k === "name" ? "Name" : POLICY_LABEL[k];
              return (
                <button
                  key={k}
                  type="button"
                  className={`chip${active ? " is-on" : ""}`}
                  aria-pressed={active}
                  onClick={() => setSort({ key: k, dir: active ? (sort.dir === 1 ? -1 : 1) : k === "name" || k === "gw" ? 1 : -1 })}
                >
                  {label}
                  {active ? (sort.dir === 1 ? " \u2191" : " \u2193") : ""}
                </button>
              );
            })}
          </div>
          <ol className="dlc">
            {rows.map((r) => (
              <li key={r.decision.id} className="dlc__item">
                <div className="dlc__top">
                  <span className="dlc__gw">GW{r.decision.gameweek}</span>
                  <span className={`kind kind--${r.decision.kind}`}>{r.decision.kind === "chip" ? "CHIP" : r.decision.kind === "transfer" ? "TRF" : "SET"}</span>
                  <b className="dlc__name">{r.name}</b>
                </div>
                <div className="dlc__pols">
                  {(["follow-slot", "freeze"] as ReplayPolicy[]).map((p) => (
                    <div key={p} className="dlc__pol">
                      <span className="dlc__pollabel">{POLICY_LABEL[p]}</span>
                      {policyButton(r, p) ?? <span className="dlc__none">&mdash;</span>}
                    </div>
                  ))}
                </div>
                {verdict(r) && <p className="dlc__verdict">{verdict(r)}</p>}
              </li>
            ))}
            {rows.length === 0 && <li className="dl__empty">No decisions in this window.</li>}
          </ol>
        </>
      ) : (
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
      )}
    </section>
  );
}
