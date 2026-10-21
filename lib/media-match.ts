"use client";
/**
 * Whether a media query matches, read through `useSyncExternalStore`: the
 * first render already has the answer, it follows the window being resized,
 * and on the server it is `false`.
 *
 * The typed tutor (app/ai-tutor-chrome.tsx) has two lists of the same
 * conversation, the desktop rail and the phone sheet, and CSS hides one of
 * them. A board in both was laid out, drawn and driven twice for one reply,
 * once out of sight; with this each board is mounted in the one list that shows.
 */
import { useSyncExternalStore } from "react";

type MediaWindow = { matchMedia?: (q: string) => MediaQueryList };

export type MediaStore = {
  subscribe: (onChange: () => void) => () => void;
  getSnapshot: () => boolean;
  getServerSnapshot: () => boolean;
};

/** The store for `query` in `win`; a window with no matchMedia never matches. */
export function mediaStore(query: string, given?: MediaWindow): MediaStore {
  const list = () => {
    const win = given ?? (typeof window === "undefined" ? undefined : window);
    return win && typeof win.matchMedia === "function" ? win.matchMedia(query) : null;
  };
  return {
    subscribe(onChange) {
      const l = list();
      if (!l) return () => {};
      l.addEventListener("change", onChange);
      return () => l.removeEventListener("change", onChange);
    },
    getSnapshot: () => list()?.matches ?? false,
    getServerSnapshot: () => false,
  };
}

const stores = new Map<string, MediaStore>();

export function useMediaMatch(query: string): boolean {
  let s = stores.get(query);
  if (!s) {
    s = mediaStore(query);
    stores.set(query, s);
  }
  return useSyncExternalStore(s.subscribe, s.getSnapshot, s.getServerSnapshot);
}
