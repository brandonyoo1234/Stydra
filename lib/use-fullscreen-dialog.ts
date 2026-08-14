"use client";

import { useEffect, useRef } from "react";

/**
 * What counts as somewhere focus can land. `:not([tabindex="-1"])` keeps the
 * dialog container itself — which is only focusable so we can move focus into
 * it — out of the tab cycle.
 */
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), ' +
  'select:not([disabled]), [tabindex]:not([tabindex="-1"])';

export type EscapeAction = "ignore" | "blur" | "dismiss";

/**
 * What Escape means, given where it came from.
 *
 * Pure so the rules can be read and tested on their own — they are the part of
 * a dialog that is easy to get subtly wrong, and each one is here because the
 * obvious version breaks something real:
 *
 *   `composing` — mid-IME, Escape cancels the character being composed and
 *   belongs to the input. Ending a study session instead would make the app
 *   unusable in Japanese, Chinese and Hindi, which is three of nine locales.
 *
 *   `defaultPrevented` — something nearer the target already handled it.
 *
 *   `inside` / `fromBody` — the AI tutor is mounted over this dialog on every
 *   route but is not inside it. Escape typed there is the tutor's, not ours.
 *   Nothing focused at all (`fromBody`) is the ordinary case and dismisses.
 *
 *   text entry — a student mid-answer in recall mode should not lose what they
 *   typed to one stray keystroke. The first Escape steps out of the box; a
 *   second one, now from the container, exits.
 */
export function escapeAction(e: {
  composing: boolean;
  defaultPrevented: boolean;
  inside: boolean;
  fromBody: boolean;
  tagName: string | null;
}): EscapeAction {
  if (e.composing || e.defaultPrevented) return "ignore";
  if (!e.inside && !e.fromBody) return "ignore";
  if (e.inside && (e.tagName === "TEXTAREA" || e.tagName === "INPUT")) return "blur";
  return "dismiss";
}

/**
 * Which focusable element Tab should move to, or null to let the browser do
 * what it would have done.
 *
 * `index` is where focus is in the dialog's own list of stops, or -1 for
 * anywhere else — behind the overlay, or on the container. Both mean the same
 * thing here: bring focus back to the near end of the dialog rather than let it
 * carry on into a page the student cannot see.
 */
export function wrapTabStop(count: number, index: number, shiftKey: boolean): number | null {
  if (count === 0) return null;
  if (index < 0) return shiftKey ? count - 1 : 0;
  if (!shiftKey && index === count - 1) return 0;
  if (shiftKey && index === 0) return count - 1;
  return null;
}

/** Visible in the layout. The study screen's buttons are `hidden sm:block`. */
function isVisible(el: HTMLElement): boolean {
  return el.offsetParent !== null || el === document.activeElement;
}

/**
 * Where Tab can land inside `root`, in the order the browser would visit them.
 *
 * Exported because the hook below is not the only dialog in the app. The tutor's
 * mobile sheet stays mounted and slides out of view rather than unmounting, so
 * it cannot use the hook — the hook reads its opener as it first renders and
 * hands focus back as it unmounts, and a component that mounts once at boot and
 * never leaves does neither. What it can share is this: what counts as a tab
 * stop. A second copy of the selector is a second answer to that question, and
 * the one that is wrong traps focus on a list that is missing the control the
 * student was reaching for.
 *
 * The visibility filter matters more here than in a `fixed inset-0` overlay: the
 * sheet is `md:hidden`, so above that breakpoint it has no layout box and this
 * returns nothing — which is the right answer, because at that width the desktop
 * sidebar is the tutor and there is no dialog to trap anything in.
 */
export function tabStops(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(isVisible);
}

/**
 * Makes a `fixed inset-0` overlay behave like the dialog it looks like.
 *
 * The study and recall sessions cover the whole viewport with an opaque panel,
 * but they are rendered as ordinary siblings of the page they cover, so the
 * page underneath stayed reachable in every way that isn't visual: Tab walked
 * into controls nobody could see, focus began the session wherever the mouse
 * had left it, and Escape — which closes every other dismissable surface in
 * this app — did nothing at all. The only way out was to find Exit with a
 * pointer.
 *
 * Three things, all of them the standard dialog contract. Escape dismisses, on
 * the rules in `escapeAction`. Focus moves in when the dialog opens and returns
 * to whatever opened it on close, so a keyboard user who pressed "Start
 * studying" lands back on that button. And Tab cycles within the dialog:
 * `aria-modal` already tells a screen reader to ignore the rest of the page,
 * but it does nothing about the tab order, and sighted keyboard users are the
 * ones who suffer from that — focus vanishes behind an opaque panel with no way
 * to tell where it went.
 *
 * Attach the returned ref to the overlay's root, and give that element
 * `tabIndex={-1}`, `role="dialog"`, `aria-modal="true"` and a label.
 */
export function useFullscreenDialog<T extends HTMLElement>(onDismiss: () => void) {
  const ref = useRef<T>(null);

  // Read during render, deliberately. By the time an effect runs the dialog may
  // already hold focus — a dialog with an `autoFocus` control gets it during
  // the commit, before any effect — so an effect would record the dialog as its
  // own opener and focus would have nowhere to go back to. Render happens
  // before that commit, so this is still the control the student pressed.
  // Lazily initialised, so a re-render never overwrites it.
  const opener = useRef<HTMLElement | null | undefined>(undefined);
  if (opener.current === undefined) {
    opener.current = typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null);
  }

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;

    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const inside = target instanceof Node && dialog!.contains(target);

      if (e.key === "Escape") {
        const action = escapeAction({
          composing: e.isComposing,
          defaultPrevented: e.defaultPrevented,
          inside,
          fromBody: target === document.body || target === null,
          tagName: target?.tagName ?? null,
        });
        if (action === "ignore") return;
        if (action === "blur") {
          target?.blur();
          return;
        }
        e.preventDefault();
        onDismiss();
        return;
      }

      if (e.key !== "Tab" || e.defaultPrevented) return;
      const stops = tabStops(dialog!);
      const at = inside && target ? stops.indexOf(target) : -1;
      const to = wrapTabStop(stops.length, at, e.shiftKey);
      if (to === null) return;
      e.preventDefault();
      stops[to].focus();
    }

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onDismiss]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;

    // Not if the dialog already put focus somewhere itself. The recall session's
    // answer box is `autoFocus`, and React applies that during the commit — one
    // phase before this effect — so pulling focus onto the container here would
    // take the cursor straight back out of the box the student was about to type
    // in. Checked rather than declared by the caller: any dialog that focuses its
    // own field gets this for free, and there is no option to forget.
    if (!dialog.contains(document.activeElement)) dialog.focus();

    const back = opener.current;
    return () => {
      // Only when the dialog is really going away. React remounts every
      // component in development — effect, cleanup, effect — and a cleanup that
      // restores focus unconditionally therefore runs while the dialog is
      // opening, throwing the cursor out of the answer box and onto the button
      // now hidden behind the overlay. That is not a development-only symptom of
      // nothing: it is this cleanup firing when the dialog has not closed, and
      // the DOM node still being in the document is what says so.
      if (dialog.isConnected) return;
      // The opener can be gone by now — the page behind may have rerendered —
      // and focusing a detached node silently does nothing useful.
      if (back?.isConnected) back.focus();
    };
  }, []);

  return ref;
}
