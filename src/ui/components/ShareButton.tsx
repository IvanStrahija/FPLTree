import { useState } from "react";
import type { TreeData } from "../model";
import { ShareModal } from "./ShareModal";

/** "Share" in the app header: opens the share-card modal. */
export function ShareButton({ data }: { data: TreeData }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn btn--share" onClick={() => setOpen(true)} aria-haspopup="dialog">
        <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden>
          <path d="M10 13V3M6 6.5 10 2.5l4 4M4 11v5a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span>Share</span>
      </button>
      {open && <ShareModal data={data} onClose={() => setOpen(false)} />}
    </>
  );
}
