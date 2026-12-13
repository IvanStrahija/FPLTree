import { useState } from "react";
import type { ReactNode } from "react";
import { usePhone } from "../hooks/useMediaQuery";
import { GuideArt } from "./GuideArt";
import type { ArtKind } from "./GuideArt";
import { Modal } from "./Modal";

type Mode = "mobile" | "desktop";

interface Step {
  art: ArtKind;
  title: string;
  body: ReactNode;
}

const ID_STEP: Step = {
  art: "id",
  title: "Get your tree.",
  body: (
    <>
      Enter your FPL team ID, the number in your Points page link (&hellip;/entry/<strong>1234567</strong>/&hellip;). The first load takes 1&ndash;3
      minutes; after that it&rsquo;s instant.
    </>
  ),
};

export const GUIDE: Record<Mode, Step[]> = {
  mobile: [
    ID_STEP,
    {
      art: "trunk-m",
      title: "Scroll your season.",
      body: "Your real season runs down the middle, with one card per gameweek showing points, running total, captain (C) and vice (V). Bubbles between cards show your transfers and chips.",
    },
    {
      art: "arrows",
      title: "Read the arrows.",
      body: (
        <>
          At each decision, arrows branch off. <strong>&larr; Orange</strong>: that what-if would have scored fewer points, so your call paid off.{" "}
          <strong>&rarr; Blue</strong>: it would have scored more.
        </>
      ),
    },
    {
      art: "span",
      title: "Season or GW.",
      body: (
        <>
          <strong>Season</strong> counts each what-if from the change to the latest gameweek. <strong>GW</strong> counts only the gameweek you made it, so you
          see whether the move paid off that week.
        </>
      ),
    },
    {
      art: "lens",
      title: "Best Captain and Best 11.",
      body: (
        <>
          Turn these on to re-score your season with hindsight: the armband on your top scorer, or your best 11 in a legal formation. Every branch is
          re-scored the same way, and you&rsquo;ll see how many more points you&rsquo;d have scored. Both also sit at the top of <strong>Branches</strong>.
        </>
      ),
    },
    {
      art: "open",
      title: "Open a branch.",
      body: (
        <>
          Tap an arrow to slide into that alternative season. You can branch again from inside it. <strong>&larr; Back to your season</strong> takes you
          home.
        </>
      ),
    },
    {
      art: "wildcard",
      title: "Wildcards.",
      body: (
        <>
          Undo a Wildcard and the branch uses your free transfers that week instead, on the signings you kept longest. Tap <strong>Choose your transfers</strong> to
          pick your own; each one beyond your free transfers costs &minus;4.
        </>
      ),
    },
    {
      art: "pills",
      title: "Jump around.",
      body: (
        <>
          Use the GW bar at the top to jump to a gameweek, <strong>&lsaquo; &rsaquo;</strong> to step, and <strong>Branches</strong> to see every what-if
          ranked.
        </>
      ),
    },
    {
      art: "card",
      title: "Details and sharing.",
      body: (
        <>
          Tap any card for lineups, auto-subs and captaincy. <strong>Share</strong> makes an image of your season.
        </>
      ),
    },
  ],
  desktop: [
    ID_STEP,
    {
      art: "trunk-d",
      title: "Your season.",
      body: (
        <>
          The bright line from left to right is what you actually did, with one card per gameweek. Drag to move, scroll to zoom, and press <strong>Fit</strong>{" "}
          to see it all.
        </>
      ),
    },
    {
      art: "branches-d",
      title: "Branches.",
      body: "Blue branches above the line would have scored more; orange ones below would have scored less. Click a dashed card to open that route, and fork again from inside it.",
    },
    {
      art: "span",
      title: "Season or GW.",
      body: (
        <>
          <strong>Season</strong> counts each what-if from the change to the latest gameweek. <strong>GW</strong> counts only the gameweek you made it, so you
          see whether the move paid off that week.
        </>
      ),
    },
    {
      art: "lens",
      title: "Best Captain and Best 11.",
      body: (
        <>
          Turn these on to re-score your season with hindsight: the armband on your top scorer, or your best 11 in a legal formation. Every branch is
          re-scored the same way, and you&rsquo;ll see how many more points you&rsquo;d have scored. Both also sit at the top of <strong>Branches</strong>.
        </>
      ),
    },
    {
      art: "wildcard",
      title: "Wildcards.",
      body: (
        <>
          Undo a Wildcard and the branch uses your free transfers that week instead, on the signings you kept longest. Click <strong>Choose your transfers</strong> to
          pick your own; each one beyond your free transfers costs &minus;4.
        </>
      ),
    },
    {
      art: "nav-d",
      title: "Navigate.",
      body: (
        <>
          Use the GW strip at the top (<strong>&lsaquo; &rsaquo;</strong> or the arrow keys step), the minimap in the bottom-left, and the{" "}
          <strong>Branches</strong> panel to jump to any what-if.
        </>
      ),
    },
    {
      art: "analyst",
      title: "Analyst view.",
      body: "Switch to it at the top for filters, a gameweek range, a points chart and a ranked list of every decision.",
    },
    {
      art: "card",
      title: "Details and sharing.",
      body: (
        <>
          Click a card for the gameweek detail. <strong>Share</strong> gives you an image card and a link.
        </>
      ),
    },
  ],
};

/** A short, illustrated guide to using FPLTree, for phones and for desktop. Opens on the device you're on. */
export function HowToUse({ onClose, onHow }: { onClose: () => void; onHow: () => void }) {
  const phone = usePhone();
  const [mode, setMode] = useState<Mode>(phone ? "mobile" : "desktop");
  return (
    <Modal title="How to use FPLTree" titleId="use-title" onClose={onClose}>
      <div className="seg guide__mode" role="group" aria-label="Guide for">
        {(["mobile", "desktop"] as Mode[]).map((m) => (
          <button key={m} type="button" className={`seg__btn${mode === m ? " is-on" : ""}`} aria-pressed={mode === m} onClick={() => setMode(m)}>
            {m === "mobile" ? "Mobile" : "Desktop"}
          </button>
        ))}
      </div>
      <ol className="guide" aria-label={mode === "mobile" ? "Using FPLTree on a phone" : "Using FPLTree on desktop"}>
        {GUIDE[mode].map((s, i) => (
          <li key={s.title} className="guide__step">
            <GuideArt kind={s.art} />
            <div className="guide__text">
              <h3>
                <span className="guide__n">{i + 1}</span> {s.title}
              </h3>
              <p>{s.body}</p>
            </div>
          </li>
        ))}
      </ol>
      <p className="guide__foot">
        Branches are separate what-ifs, so don&rsquo;t add them up. The rules are explained in{" "}
        <button type="button" className="linklike" onClick={onHow}>
          How it works
        </button>
        .
      </p>
    </Modal>
  );
}
