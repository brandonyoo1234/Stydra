"use client";

import { useLayoutEffect, useState, type RefObject } from "react";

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
 *
 * And only for a line that arrives on a screen somebody has seen. A reload in
 * the middle of an outage knows the answer before its first frame (the tab's
 * last one, lib/use-ai-health.ts), so the line is there from the start and has
 * pushed nothing anyone was looking at. Scrolling by its height then opened
 * /upgrade with its heading off the top of the screen, on every load for as
 * long as the outage lasted. Before the first frame nothing is corrected.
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
 * The two readings around one change, and whether there is a screen to hold
 * yet. Kept apart from the hook so that the order of things can be run without
 * a browser.
 *
 * `before` is called with the held box just ahead of the change and `after`
 * just behind it. Until `frame` has been called, which the hook does on the
 * screen's first animation frame, `before` records nothing and so `after`
 * scrolls nothing: whatever changes in that time changes in a page nobody has
 * been shown.
 */
export function holdSteps(scroller?: Scroller) {
  let drawn = false;
  let was: number | null = null;
  return {
    frame() {
      drawn = true;
    },
    before(el: Box | null | undefined) {
      was = drawn ? topOf(el) : null;
    },
    after(el: Box | null | undefined): number {
      const from = was;
      was = null;
      return holdStill(el, from, scroller);
    },
  };
}

/**
 * `want`, one layout pass late, with `held` kept where it was on the screen
 * across the change. Draw the late line on the value this returns.
 *
 * Two passes, both before the browser paints. The first reads where `held` is
 * and only then lets the line in or out; the second reads it again and scrolls
 * by the difference. Nothing is painted in between.
 *
 * The animation frame is what tells a line that was wanted from the start from
 * one that arrived late. Not "the first pass": the answer a reload starts from
 * is set in a layout effect of its own, so it reaches this hook on its second
 * pass, still inside the mount and still ahead of the first frame. Not a
 * passive effect either, which React runs early whenever a layout effect sets
 * state, as this one does.
 */
export function useHeldStill(want: boolean, held: RefObject<Box | null>): boolean {
  const [on, setOn] = useState(false);
  const [steps] = useState(() => holdSteps());
  useLayoutEffect(() => {
    const id = requestAnimationFrame(steps.frame);
    return () => cancelAnimationFrame(id);
  }, [steps]);
  useLayoutEffect(() => {
    if (on === want) return;
    steps.before(held.current);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the position has to be read before the line is drawn, and both happen before paint
    setOn(want);
  }, [want, on, held, steps]);
  useLayoutEffect(() => {
    steps.after(held.current);
  }, [on, held, steps]);
  return on;
}
