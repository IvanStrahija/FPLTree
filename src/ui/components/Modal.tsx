import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";

const FOCUSABLE = 'a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])';

interface Props {
  title: string;
  titleId: string;
  onClose: () => void;
  children: ReactNode;
  /** A wider box (the share card preview). */
  wide?: boolean;
  /** A drawer from the right on desktop, a bottom sheet on phones (the branches list). */
  side?: boolean;
}

/**
 * An accessible modal: Esc and a click on the backdrop close it, Tab stays inside it, and focus goes back
 * to whatever opened it. Rendered in a portal so a transformed ancestor (the canvas) can't clip it.
 */
export function Modal({ title, titleId, onClose, children, wide, side }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    document.documentElement.classList.add("has-modal");
    box.current?.querySelector<HTMLElement>(".modal__close")?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        closeRef.current();
        return;
      }
      if (e.key !== "Tab" || !box.current) return;
      const items = [...box.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null);
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && (document.activeElement === first || !box.current.contains(document.activeElement))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !box.current.contains(document.activeElement))) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.documentElement.classList.remove("has-modal");
      if (opener && document.contains(opener)) opener.focus();
    };
  }, []);

  return createPortal(
    <div className={`modal${side ? " modal--side" : ""}`} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} className={`modal__box${wide ? " modal__box--wide" : ""}${side ? " modal__box--side" : ""}`} role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <header className="modal__head">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="modal__close iconbtn" onClick={onClose} aria-label={`Close ${title}`}>
            &times;
          </button>
        </header>
        <div className="modal__body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
