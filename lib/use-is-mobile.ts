"use client";

import { useSyncExternalStore } from "react";

/** Tailwind's `md` breakpoint. `< 768px` is the phone layout everywhere else. */
const QUERY = "(max-width: 767.98px)";

/** The live media query, or null where there's no window (SSR, tests). */
function query(): MediaQueryList | null {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return null;
  return window.matchMedia(QUERY);
}

/** Call `onChange` whenever the viewport crosses the breakpoint. */
export function subscribeToMobile(onChange: () => void): () => void {
  const mq = query();
  if (!mq) return () => {};
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

/** Whether the viewport is phone-width right now. */
export function isMobileNow(): boolean {
  return query()?.matches ?? false;
}

// The server has no viewport, so it renders the desktop layout and the client
// corrects on hydration. useSyncExternalStore handles that swap for us — the
// useState/useEffect version it replaces cost every caller a second render.
const desktopOnServer = () => false;

/**
 * True on phone-width viewports, kept live as the viewport changes.
 *
 * Reading `innerWidth` once in a mount effect — what this replaces — never
 * reacted to rotation, so a phone turned to landscape stayed on the mobile path
 * for the rest of the session.
 */
export function useIsMobile(): boolean {
  return useSyncExternalStore(subscribeToMobile, isMobileNow, desktopOnServer);
}
