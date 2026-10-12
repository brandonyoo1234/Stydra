"use client";

import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import Link from "next/link";
import { S } from "@/lib/theme-tokens";
import { bottomReserved } from "@/lib/bottom-reserve";
import { barLook } from "@/lib/study-bar";

/**
 * "Start studying", on the screen wherever the student has scrolled once the
 * pack is saved — see lib/study-bar.ts for when it rides the bottom of the
 * screen and when it steps aside.
 *
 * Sticky rather than fixed, and placed after the last card: at the foot of the
 * page it is in the flow under the last card, so it can never sit over it for
 * good, and above that it rides the bottom edge. `twin` is the ready banner's
 * own Start studying link.
 */
export function StartStudyingBar({ href, label, twin }: { href: string; label: string; twin: RefObject<HTMLElement | null> }) {
  const bar = useRef<HTMLDivElement>(null);
  const foot = useRef<HTMLDivElement>(null);
  const [look, setLook] = useState({ stuck: false, hidden: false, below: 0 });

  // Before paint, so the bar never flashes in over the banner's own button on
  // the frame it mounts; then again whenever the screen, the keyboard or the
  // focus changes what it would cover.
  useLayoutEffect(() => {
    const update = () => {
      const el = bar.current;
      const end = foot.current;
      if (!el || !end) return;
      const nav = document.querySelector<HTMLElement>("nav.bottom-nav");
      const { stuck, hidden, below } = barLook({
        bar: el.getBoundingClientRect(),
        foot: end.getBoundingClientRect(),
        twin: twin.current?.getBoundingClientRect() ?? null,
        nav: nav && getComputedStyle(nav).display !== "none" ? nav.getBoundingClientRect() : null,
        viewport: window.innerHeight,
        reserve: bottomReserved(),
        focused: document.activeElement as HTMLElement | null,
      });
      setLook((was) => (was.stuck === stuck && was.hidden === hidden && was.below === below ? was : { stuck, hidden, below }));
    };
    // Focus leaving a field lands on <body> only after the event.
    const later = () => setTimeout(update, 0);
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    window.visualViewport?.addEventListener("resize", update);
    document.addEventListener("focusin", update);
    document.addEventListener("focusout", later);
    const reserve = new MutationObserver(update);
    reserve.observe(document.body, { attributes: true, attributeFilter: ["style"] });
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      window.visualViewport?.removeEventListener("resize", update);
      document.removeEventListener("focusin", update);
      document.removeEventListener("focusout", later);
      reserve.disconnect();
    };
  }, [twin]);

  return (
    <>
      {/* The button on the right from `md`, like the pack editor's bar
          (components/PackEditBar.tsx): from that width the Themes pill is
          fixed in the bottom left corner, on the row this bar rides, and it
          covered the first 8px of the button in a 1280px window and the whole
          of it at 768. */}
      <div ref={bar} data-stuck={look.stuck ? "" : undefined}
        className="sticky z-20 -mx-4 sm:-mx-6 mt-12 px-4 sm:px-6 pt-3 md:text-right"
        style={{
          bottom: `${look.below}px`,
          // The tab bar pads itself for the home indicator; with nothing under
          // the bar, the bar does.
          paddingBottom: look.below ? "0.75rem" : "calc(0.75rem + var(--safe-bottom))",
          background: S.bg,
          borderTop: `1px solid ${look.stuck ? S.border : "transparent"}`,
          visibility: look.hidden ? "hidden" : undefined,
        }}>
        <Link href={href} className="btn-glow block w-full px-5 py-3 text-center text-sm sm:inline-block sm:w-auto sm:py-2.5">
          {label}
        </Link>
      </div>
      <div ref={foot} aria-hidden="true" />
    </>
  );
}
