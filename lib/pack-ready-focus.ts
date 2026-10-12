"use client";

import { useEffect, useRef } from "react";
import { focusIsFree } from "@/lib/focus-on-arrival";

/**
 * Where the focus goes when /upload's pack is ready.
 *
 * Pressing Generate unmounts the form the button was in, so from the press to
 * the end `document.activeElement` was `<body>`: a screen reader said nothing
 * when "Your study pack is ready" arrived, and a keyboard user's first Tab
 * landed in the card editor, a screen below the banner with the next step.
 * The banner's heading is the arrival, as on /solve and /deepdive
 * (lib/focus-on-arrival.ts), and focusing it is also the announcement.
 *
 * That hook's `focus()` scrolls, and here that is right for one student and
 * wrong for another. The first card of a run brings the cards on screen
 * (lib/reveal-cards.ts), so by the end everybody is a screen below the banner.
 * Somebody on the keyboard is taken back up to it: it holds Start studying,
 * and their next Tab is that button. Somebody with a mouse or a finger is
 * reading the cards, and the page holds still under them when a pack finishes;
 * they get the focus without the scroll, which they cannot see (a focus that
 * follows a pointer paints no ring) and a screen reader still reads.
 */
export type LastInput = "keys" | "pointer" | null;

export type ReadyFocus = "none" | "scroll" | "quiet";

export function readyFocus({ lastInput, focusFree }: {
  /** What the student last pressed on this screen, if anything. */
  lastInput: LastInput;
  /** Nobody holds the focus: it is on `<body>` or on a control that is gone. */
  focusFree: boolean;
}): ReadyFocus {
  // Typing in the title, or tabbed on to a card: theirs, and it stays theirs.
  if (!focusFree) return "none";
  // Nothing pressed since this screen opened, so nothing here asked for a
  // pack: it was put back after a reload, and a screen that moves the focus
  // as it opens skips its own skip link.
  if (lastInput === null) return "none";
  return lastInput === "keys" ? "scroll" : "quiet";
}

/** Says a pointer; `keydown` says the keyboard. */
const POINTER_INPUTS = ["pointerdown", "wheel", "touchstart"] as const;

/**
 * The ref for the ready heading, which needs `tabIndex={-1}`. `ready` is a
 * condition, and only its change is an arrival: true at mount is not one.
 */
export function usePackReadyFocus<T extends HTMLElement>(ready: boolean) {
  const ref = useRef<T>(null);
  const was = useRef(ready);
  const lastInput = useRef<LastInput>(null);

  useEffect(() => {
    const keys = () => { lastInput.current = "keys"; };
    const pointer = () => { lastInput.current = "pointer"; };
    const quiet = { capture: true, passive: true };
    document.addEventListener("keydown", keys, quiet);
    for (const kind of POINTER_INPUTS) document.addEventListener(kind, pointer, quiet);
    return () => {
      document.removeEventListener("keydown", keys, quiet);
      for (const kind of POINTER_INPUTS) document.removeEventListener(kind, pointer, quiet);
    };
  }, []);

  useEffect(() => {
    const justArrived = ready && !was.current;
    was.current = ready;
    if (!justArrived) return;
    const how = readyFocus({ lastInput: lastInput.current, focusFree: focusIsFree() });
    if (how === "none") return;
    ref.current?.focus({ preventScroll: how === "quiet" });
  }, [ready]);

  return ref;
}
