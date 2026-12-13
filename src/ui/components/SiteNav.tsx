import { useEffect, useRef, useState } from "react";
import { FEEDBACK_URL } from "../lib/siteInfo";
import { useInfo } from "./InfoModals";

/**
 * Header links. Wide screens: "How to use", "How it works" and "Feedback" inline, plus a small menu holding "Privacy".
 * Phones: one compact menu with all three (and "Change team" when the screen has one).
 */
export function SiteNav({ onChangeTeam, demoLink = false }: { onChangeTeam?: () => void; demoLink?: boolean }) {
  const info = useInfo();
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        button.current?.focus();
      }
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", key);
    };
  }, [open]);

  const choose = (kind: "how" | "use" | "privacy") => {
    setOpen(false);
    button.current?.focus(); // so focus comes back to the "···" button when the modal closes
    info(kind);
  };

  return (
    <nav className="sitenav" aria-label="About FPLTree">
      <button type="button" className="sitenav__link sitenav__wide" onClick={() => info("use")}>
        How to use
      </button>
      {/* phones: "How to use" is the one link kept in the header; the rest live in the menu */}
      <button type="button" className="sitenav__link sitenav__phonehow" onClick={() => info("use")}>
        How to use
      </button>
      <button type="button" className="sitenav__link sitenav__wide" onClick={() => info("how")}>
        How it works
      </button>
      <a className="sitenav__link sitenav__wide" href={FEEDBACK_URL} target="_blank" rel="noopener noreferrer">
        Feedback
      </a>
      <div className="sitenav__menu" ref={wrap}>
        <button
          ref={button}
          type="button"
          className="sitenav__more"
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label="More: how to use, how it works, feedback, privacy"
          onClick={() => setOpen((o) => !o)}
        >
          <span aria-hidden>&middot;&middot;&middot;</span>
        </button>
        {open && (
          <ul className="sitenav__pop" role="menu">
            {onChangeTeam && (
              <li role="none" className="sitenav__phone">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false);
                    onChangeTeam();
                  }}
                >
                  Change team
                </button>
              </li>
            )}
            {demoLink && (
              <li role="none" className="sitenav__phone">
                <a role="menuitem" href="?demo=1" onClick={() => setOpen(false)}>
                  See a demo season
                </a>
              </li>
            )}
            <li role="none" className="sitenav__narrow sitenav__nophone">
              <button type="button" role="menuitem" onClick={() => choose("use")}>
                How to use
              </button>
            </li>
            <li role="none" className="sitenav__narrow">
              <button type="button" role="menuitem" onClick={() => choose("how")}>
                How it works
              </button>
            </li>
            <li role="none" className="sitenav__narrow">
              <a role="menuitem" href={FEEDBACK_URL} target="_blank" rel="noopener noreferrer" onClick={() => setOpen(false)}>
                Feedback
              </a>
            </li>
            <li role="none">
              <button type="button" role="menuitem" onClick={() => choose("privacy")}>
                Privacy
              </button>
            </li>
          </ul>
        )}
      </div>
    </nav>
  );
}
