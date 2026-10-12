"use client";

import { useLayoutEffect, useRef, useState, type RefObject } from "react";

/**
 * A line that arrives late, above something a thumb may be on its way to,
 * without that thing moving on the screen.
 *
 * /upgrade's outage line is the case (lib/use-ai-health.ts). The answer comes
 * after the first paint, up to twenty seconds after, and the line belongs
 * above the plan cards, where it is read before the price. Written there it
 * pushed Get Pro down by its own height. Pinned to an edge of the screen
 * instead it moved nothing and lay over whatever was at that edge: the top
 * bar's Sign in and Dashboard at the top, the tab bar and the consent strip at
 * the bottom, for as long as the outage lasted.
 *
 * So the line stays in the flow, covers nothing, scrolls away with the page,
 * and the page is scrolled by exactly as far as the line pushed. The cards
 * stand where they stood; what gives way is what is above the line, which
 * moves up and is one scroll back.
 *
 * Measured and not assumed. A browser with scroll anchoring has already made
 * the correction itself when the line landed above the screen, and adding the
 * line's height again would move the page the other way; so the distance is
 * read off the thing being held, before and after, and a distance of nothing
 * scrolls nothing.
 */

type Box = { getBoundingClientRect(): { top: number } };
type Scroller = { scrollBy(how: { top: number; behavior: "instant" }): void };

/** Where `el` is on the screen, or null when there is nothing to hold. */
export function topOf(el: Box | null | undefined): number | null {
  return el ? el.getBoundingClientRect().top : null;
}

/**
 * Scroll by however far `el` has moved since it was at `was`. Returns the
 * distance, which is 0 when nothing was scrolled.
 *
 * `instant`, because the document scrolls smoothly by default
 * (app/globals.css) and a correction that glides is the movement it is there
 * to prevent. Where the page has no further to scroll, the browser clamps and
 * the remainder is a movement after all: the bottom of a short page, or the
 * line being taken back while the page is at its very top.
 */
export function holdStill(el: Box | null | undefined, was: number | null, scroller?: Scroller): number {
  const now = topOf(el);
  if (now === null || was === null) return 0;
  const moved = now - was;
  if (moved === 0) return 0;
  (scroller ?? window).scrollBy({ top: moved, behavior: "instant" });
  return moved;
}

/**
 * `want`, one layout pass late, with `held` kept where it was on the screen
 * across the change. Draw the late line on the value this returns.
 *
 * Two passes, both before the browser paints. The first reads where `held` is
 * and only then lets the line in or out; the second reads it again and scrolls
 * by the difference. Nothing is painted in between.
 */
export function useHeldStill(want: boolean, held: RefObject<Box | null>): boolean {
  const [on, setOn] = useState(false);
  const was = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (on === want) return;
    was.current = topOf(held.current);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the position has to be read before the line is drawn, and both happen before paint
    setOn(want);
  }, [want, on, held]);
  useLayoutEffect(() => {
    const before = was.current;
    was.current = null;
    holdStill(held.current, before);
  }, [on, held]);
  return on;
}
