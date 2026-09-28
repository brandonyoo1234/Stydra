"use client";

import { useEffect, useLayoutEffect, useRef } from "react";

import { driftOf, HOLD_ATTR, HOLD_CARD, HOLD_ROW, pickPlace, SETTLE_MS, type Place } from "./hold-place";

/**
 * Scroll by `dy` without the page's smooth scrolling: globals.css sets
 * `scroll-behavior: smooth` on <html>, and a correction that glides is a jump
 * the student watches happen. The stylesheet is switched off around a plain
 * scroll rather than the call naming a behaviour of its own, which is the one
 * thing tests/motion-safe-scroll.test.ts holds every scroll in the app to.
 */
function scrollNow(dy: number): void {
  const html = document.documentElement;
  const was = html.style.scrollBehavior;
  html.style.scrollBehavior = "auto";
  window.scrollTo(0, window.scrollY + dy);
  html.style.scrollBehavior = was;
}

function place(): Place<HTMLElement> | null {
  const cards = [...document.querySelectorAll<HTMLElement>(`[${HOLD_ATTR}="${HOLD_CARD}"]`)];
  const rows = [...document.querySelectorAll<HTMLElement>(`[${HOLD_ATTR}="${HOLD_ROW}"]`)];
  return pickPlace(cards, rows, window);
}

/**
 * Holds the row on screen still while the pack is written above it — see
 * lib/hold-place.ts. `showing` is whether the results are on the page at all;
 * the hold runs while `streaming` and for SETTLE_MS after it ends or after
 * `saved` changes, which is when the ready banner and the notices land.
 */
export function useHoldPlace({ showing, streaming, saved }: { showing: boolean; streaming: boolean; saved: boolean }): void {
  const held = useRef<Place<HTMLElement> | null>(null);
  const was = useRef({ streaming, saved });
  const until = useRef(0);

  // No dependency list: every commit of the page is a chance for something
  // above the row to have changed height, and this runs before it is painted.
  useLayoutEffect(() => {
    if ((was.current.streaming && !streaming) || was.current.saved !== saved) until.current = performance.now() + SETTLE_MS;
    was.current = { streaming, saved };
    const html = document.documentElement;
    if (!showing || (!streaming && performance.now() > until.current)) {
      held.current = null;
      if (html.style.overflowAnchor) html.style.overflowAnchor = "";
      return;
    }
    // A browser with scroll anchoring (Chrome, Firefox) would already have put
    // the row back by the time this runs, by moving the scroll position — which
    // reads here as the row drifting in the document, and would be compensated
    // a second time. While the page holds, it is the only one holding.
    html.style.overflowAnchor = "none";
    const dy = driftOf(held.current, window.scrollY);
    if (dy !== 0) scrollNow(dy);
    held.current = place();
  });

  // The row on screen changes when the student scrolls, and the next commit has
  // to compare against that one — a row they scrolled away from can sit above
  // the growth and read as still. Scroll events arrive once a frame.
  useEffect(() => {
    if (!showing) return;
    const moved = () => {
      if (!streaming && performance.now() > until.current) return;
      held.current = place();
    };
    window.addEventListener("scroll", moved, { passive: true });
    return () => window.removeEventListener("scroll", moved);
  }, [showing, streaming]);

  useEffect(() => () => { document.documentElement.style.overflowAnchor = ""; }, []);
}
