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

export function readyFocus({ putBack, lastInput, focusFree }: {
  /** The pack was not made here just now: it was kept, and put back on this screen. */
  putBack: boolean;
  /** What the student last pressed on this screen, if anything. */
  lastInput: LastInput;
  /** Nobody holds the focus: it is on `<body>` or on a control that is gone. */
  focusFree: boolean;
}): ReadyFocus {
  // Typing in the title, or tabbed on to a card: theirs, and it stays theirs.
  if (!focusFree) return "none";
  // Nothing here asked for this pack: it was put back after a reload, and a
  // screen that moves the focus as it opens skips its own skip link.
  if (putBack) return "none";
  // Nothing pressed on this screen is not nothing asked for. A subject carried
  // from /onboarding starts its run as the screen opens, and that pack is every
  // new account's first: it is said like any other. Which hands made it was
  // decided a screen ago, so the page holds still, and the next Tab is Start
  // studying either way, which brings the banner with it.
  return lastInput === "keys" ? "scroll" : "quiet";
}

/** What says which hands the student is using: `keydown` the keyboard, the rest a pointer. */
const INPUT_EVENTS = ["keydown", "pointerdown", "wheel", "touchstart"] as const;

/** What an event of this type says about the student's hands; null says nothing. */
export function inputOf(type: string): LastInput {
  if (type === "keydown") return "keys";
  return (INPUT_EVENTS as readonly string[]).includes(type) ? "pointer" : null;
}

/**
 * Tells `heard` each time the student uses the keyboard or a pointer on
 * `target`, until the returned function is called. Capturing, so a control
 * that stops its own event is still heard; passive, so no scroll waits on it.
 */
export function listenForInput(
  target: Pick<EventTarget, "addEventListener" | "removeEventListener">,
  heard: (input: "keys" | "pointer") => void,
): () => void {
  const on = (event: Event) => {
    const input = inputOf(event.type);
    if (input !== null) heard(input);
  };
  const quiet = { capture: true, passive: true };
  for (const kind of INPUT_EVENTS) target.addEventListener(kind, on, quiet);
  return () => {
    for (const kind of INPUT_EVENTS) target.removeEventListener(kind, on, quiet);
  };
}

/**
 * The ref for the ready heading, which needs `tabIndex={-1}`. `ready` is a
 * condition, and only its change is an arrival: true at mount is not one.
 * `putBack` is the page's, true while the pack on screen is one it put back
 * rather than made; a pack is put back a moment after mount, so `ready` alone
 * cannot tell that from a run.
 */
export function usePackReadyFocus<T extends HTMLElement>(ready: boolean, putBack: { readonly current: boolean }) {
  const ref = useRef<T>(null);
  const was = useRef(ready);
  const lastInput = useRef<LastInput>(null);

  useEffect(() => listenForInput(document, (input) => { lastInput.current = input; }), []);

  useEffect(() => {
    const justArrived = ready && !was.current;
    was.current = ready;
    if (!justArrived) return;
    const how = readyFocus({ putBack: putBack.current, lastInput: lastInput.current, focusFree: focusIsFree() });
    if (how === "none") return;
    ref.current?.focus({ preventScroll: how === "quiet" });
  }, [ready, putBack]);

  return ref;
}
