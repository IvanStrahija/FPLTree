import { createContext, useCallback, useContext, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { FEEDBACK_URL } from "../lib/siteInfo";
import { HowToUse } from "./HowToUse";
import { Modal } from "./Modal";

export type InfoKind = "how" | "use" | "privacy";
const InfoContext = createContext<(kind: InfoKind) => void>(() => undefined);

/** Open the "How to use", "How the what-ifs work" or "Privacy" modal from anywhere. */
export const useInfo = () => useContext(InfoContext);

export function InfoProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<InfoKind | null>(null);
  const show = useCallback((kind: InfoKind) => setOpen(kind), []);
  const close = useCallback(() => setOpen(null), []);
  const value = useMemo(() => show, [show]);
  return (
    <InfoContext.Provider value={value}>
      {children}
      {open === "use" && <HowToUse onClose={close} onHow={() => setOpen("how")} />}
      {open === "how" && <HowItWorks onClose={close} />}
      {open === "privacy" && <Privacy onClose={close} />}
    </InfoContext.Provider>
  );
}

function HowItWorks({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="How the what-ifs work" titleId="how-title" onClose={onClose}>
      <p>The trunk is what you actually did. Each branch undoes one decision and replays the rest of your season with real FPL points.</p>
      <ul className="modal__list">
        <li>
          <strong>The player you kept takes the new player&apos;s place.</strong> If you&apos;d captained the new player, the armband goes to your
          vice-captain instead, since you wouldn&apos;t have captained someone you almost sold.
        </li>
        <li>
          <strong>Your later transfers still happen where they could.</strong> If one becomes impossible (not enough money, or a 4th player from
          one club), it&apos;s skipped, and the card tells you.
        </li>
        <li>
          <strong>Free transfers and hits are recalculated</strong> for each route. Chips stay in the gameweek you played them.
        </li>
        <li>
          <strong>Undoing a Wildcard</strong> means using your free transfers that week instead, on the Wildcard signings you kept longest (picked without
          hindsight). Any that aren&apos;t legal are skipped. The Analyst view also shows a version with one extra &minus;4 hit.
        </li>
        <li>
          <strong>Branches overlap.</strong> Each is a separate what-if, so don&apos;t add them up.
        </li>
      </ul>
      <p>
        Best Captain and Best 11 don&apos;t change your squad, transfers or hits. They only re-pick the captain or the 11 that score, for your real
        season and every branch alike.
      </p>
      <p>Want to undo more than one decision? Open a branch and fork it again.</p>
    </Modal>
  );
}

function Privacy({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Privacy" titleId="privacy-title" onClose={onClose}>
      <p>
        FPLTree only uses public FPL data. When you enter a team ID, we store that team&apos;s public season data (squads, transfers, points) so
        your tree loads quickly. We don&apos;t store your FPL league memberships or region.
      </p>
      <p>There are no accounts and no cookies. We count visits with Cloudflare Web Analytics, which is cookie-less.</p>
      <p>
        Want your team&apos;s data removed?{" "}
        <a href={FEEDBACK_URL} target="_blank" rel="noopener noreferrer">
          Open an issue on GitHub
        </a>{" "}
        with your team ID.
      </p>
      <p className="muted">FPLTree is an unofficial fan project and isn&apos;t affiliated with the Premier League or Fantasy Premier League.</p>
    </Modal>
  );
}
