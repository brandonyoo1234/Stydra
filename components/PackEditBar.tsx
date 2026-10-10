"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { S } from "@/lib/theme-tokens";
import { bottomReserved } from "@/lib/bottom-reserve";
import { isTyping } from "@/lib/study-bar";
import { coveredBy, editBarBelow } from "@/lib/edit-bar";

/**
 * Cancel and Save for the pack editor, on the screen from any card.
 *
 * Sticky rather than fixed, and placed after the last card, for the reason
 * components/StartStudyingBar.tsx gives: at the foot of the page it is in the
 * flow under the last card, so it can never sit over it for good, and above
 * that it rides the bottom edge, over the phone tab bar. lib/edit-bar.ts has
 * the numbers this replaced.
 *
 * The two buttons are the page's, passed as children, so the presses and the
 * labels stay beside `cancelEdits` and `saveEdits` where the tests that hold
 * them read. The row wraps: Cancel's label becomes a question once it has been
 * pressed over a change, and that question is a sentence, so on a phone the
 * page gives it a row of its own instead of squeezing Save.
 *
 * `error` is the failed save, said here because here is where Save was pressed.
 */
export function PackEditBar({ error, children }: { error: string | null; children: ReactNode }) {
  const bar = useRef<HTMLDivElement>(null);
  const [below, setBelow] = useState(0);

  useLayoutEffect(() => {
    const place = () => {
      const nav = document.querySelector<HTMLElement>("nav.bottom-nav");
      const shown = nav && getComputedStyle(nav).display !== "none" ? nav.getBoundingClientRect() : null;
      const px = editBarBelow(shown ? shown.top : null, window.innerHeight, bottomReserved());
      setBelow((was) => (was === px ? was : px));
    };
    // The field a student just put the cursor in, moved out from under the
    // bar. A tap scrolls nothing by itself when any of the field is showing.
    const uncover = () => {
      const el = bar.current;
      const field = document.activeElement as HTMLElement | null;
      if (!el || !field || el.contains(field) || !isTyping(field)) return;
      const by = coveredBy(field.getBoundingClientRect(), el.getBoundingClientRect());
      if (by <= 0) return;
      // No `behavior` in the call: tests/motion-safe-scroll.test.ts keeps every
      // scroll's manner in one place. The page scrolls smoothly by its
      // stylesheet, and a field sliding out while the keyboard opens is a
      // moving target, so the root is held at "auto" for this one jump.
      const root = document.documentElement;
      const was = root.style.scrollBehavior;
      root.style.scrollBehavior = "auto";
      window.scrollBy(0, by);
      root.style.scrollBehavior = was;
    };
    place();
    window.addEventListener("resize", place);
    window.visualViewport?.addEventListener("resize", place);
    document.addEventListener("focusin", uncover);
    const reserve = new MutationObserver(place);
    reserve.observe(document.body, { attributes: true, attributeFilter: ["style"] });
    return () => {
      window.removeEventListener("resize", place);
      window.visualViewport?.removeEventListener("resize", place);
      document.removeEventListener("focusin", uncover);
      reserve.disconnect();
    };
  }, []);

  return (
    <div ref={bar} data-edit-bar=""
      className="sticky z-20 -mx-4 sm:-mx-6 mt-8 px-4 sm:px-6 pt-3"
      style={{
        bottom: `${below}px`,
        // The tab bar pads itself for the home indicator; with nothing under
        // the bar, the bar does.
        paddingBottom: below ? "0.75rem" : "calc(0.75rem + var(--safe-bottom))",
        background: S.bg,
        borderTop: `1px solid ${S.border}`,
      }}>
      {error && (
        <p role="alert" className="mb-2 text-sm" style={{ color: "#F87171" }}>{error}</p>
      )}
      <div className="flex flex-wrap gap-2 sm:justify-end">{children}</div>
    </div>
  );
}
