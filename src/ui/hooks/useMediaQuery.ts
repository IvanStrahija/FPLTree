import { useEffect, useState } from "react";

export function useMediaQuery(query: string): boolean {
  const [match, setMatch] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setMatch(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [query]);
  return match;
}

/** Phone widths get the vertical Story (normal page scrolling); everything wider gets the pan/zoom canvas. */
export const PHONE_QUERY = "(max-width: 720px)";
export const usePhone = (): boolean => useMediaQuery(PHONE_QUERY);
