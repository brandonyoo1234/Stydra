"use client";

import { useSyncExternalStore } from "react";

/** Tailwind's `md` breakpoint. `< 768px` is the phone layout everywhere else. */
const QUERY = "(max-width: 767.98px)";

let mq: MediaQueryList | null = null;

function query(): MediaQueryList | null {
  if (typeof window === "undefined" || !window.matchMedia) return null;
  mq ??= window.matchMedia(QUERY);
  return mq;
}

function subscribe(onChange: () => void): () => void {
  const m = query();
  if (!m) return () => {};
  m.addEventListener("change", onChange);
  return () => m.removeEventListener("change", onChange);
}

const getSnapshot = () => query()?.matches ?? false;

// The server has no viewport, so it renders the desktop layout and the client
// corrects on hydration. useSyncExternalStore handles that swap for us — the
// useState/useEffect version it replaces cost every caller a second render.
const getServerSnapshot = () => false;

/**
 * True on phone-width viewports, kept live as the viewport changes.
 *
 * Reading `innerWidth` once in a mount effect — what this replaces — never
 * reacted to rotation, so a phone turned to landscape stayed on the mobile path
 * for the rest of the session.
 */
export function useIsMobile(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
