import { useEffect, useRef, useState } from "react";
import { spanCaption } from "../lib/spanText";
import type { Span } from "../lib/window";
import { SpanToggle } from "./SpanToggle";

/**
 * Phones: the Season | GW switch floats at the bottom so it is always in reach while you read a comparison.
 * For a moment after you switch, a short line says what the number now means.
 */
export function SpanFloat({ span, latestGw, onChange }: { span: Span; latestGw: number; onChange: (s: Span) => void }) {
  const [toast, setToast] = useState(false);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setToast(true);
    const t = window.setTimeout(() => setToast(false), 2800);
    return () => window.clearTimeout(t);
  }, [span]);
  return (
    <div className="spanfloat">
      {toast && (
        <p className="spanfloat__toast" role="status">
          {spanCaption(span, latestGw)}
        </p>
      )}
      <SpanToggle span={span} onChange={onChange} />
    </div>
  );
}
