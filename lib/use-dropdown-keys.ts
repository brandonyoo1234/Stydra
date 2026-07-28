"use client";

import { useCallback, useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent } from "react";

/**
 * The keyboard half of a listbox-in-a-popup.
 *
 * Both nav dropdowns — the language selector and the theme picker — announce
 * themselves with `aria-haspopup="listbox"` and mark their choices
 * `role="option"`. That tells a screen-reader user, in as many words, that
 * arrow keys move through the choices. Neither of them listened for an arrow
 * key. The only way through was Tab, one option at a time, and on the
 * language selector Escape dropped focus on the body — so leaving the menu
 * meant tabbing from the top of the document again.
 *
 * That matters most on the language selector, which is the first control a
 * visitor who doesn't read English needs and the one they can least afford to
 * be locked out of.
 *
 * Focus moves between the option elements themselves rather than through
 * `aria-activedescendant`, because both menus already render their options as
 * real buttons: they are focusable, Enter and Space already choose them, and
 * the browser scrolls them into view for free. The options are found in the
 * DOM by role, so a menu can add, remove or reorder them without telling this
 * hook anything.
 *
 * Shared rather than copied, because the two were already out of step — the
 * theme picker restored focus on Escape and its comment said the language
 * selector did the same, which it did not.
 */

/** What a key press should do to an open menu. `null` means "not ours". */
export type DropdownKeyAction =
  | { type: "close"; restoreFocus: boolean }
  | { type: "focus"; index: number }
  | null;

/**
 * The whole key contract as a pure function, so it can be checked without a
 * DOM: given the key, where focus is now (`-1` when it is not on an option)
 * and how many options there are, say what should happen.
 */
export function dropdownKeyAction(key: string, here: number, count: number): DropdownKeyAction {
  // Tab is deliberately not trapped, and not restored either. A menu that
  // holds onto focus is worse than one that doesn't move it: closing on the
  // way out leaves the page exactly where a keyboard user expects to land.
  if (key === "Tab") return { type: "close", restoreFocus: false };
  // Escape is the opposite — it means "I didn't want this", so focus goes back
  // to the button that opened the menu rather than onto the body.
  if (key === "Escape") return { type: "close", restoreFocus: true };

  if (count <= 0) return null;

  switch (key) {
    // Wrapping, which is what a listbox does — the alternative is an arrow key
    // that silently does nothing at the ends. From nowhere in particular,
    // Down starts at the top and Up starts at the bottom.
    case "ArrowDown": return { type: "focus", index: here < 0 ? 0 : (here + 1) % count };
    case "ArrowUp": return { type: "focus", index: here < 0 ? count - 1 : (here - 1 + count) % count };
    case "Home": return { type: "focus", index: 0 };
    case "End": return { type: "focus", index: count - 1 };
    default: return null;
  }
}

/**
 * An arrow key on a collapsed listbox trigger opens it. Enter and Space
 * already work, because the trigger is a real button.
 */
export function triggerKeyOpens(key: string, open: boolean): boolean {
  return !open && (key === "ArrowDown" || key === "ArrowUp");
}

export function useDropdownKeys<L extends HTMLElement>(
  open: boolean,
  setOpen: (open: boolean) => void,
) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<L>(null);

  const options = () =>
    Array.from(listRef.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? []);

  /** Close, and put focus back where it came from. */
  const close = useCallback(() => {
    setOpen(false);
    triggerRef.current?.focus();
  }, [setOpen]);

  // Opening moves focus onto the current choice, so the first arrow key steps
  // off it rather than starting from wherever the menu happens to begin.
  useEffect(() => {
    if (!open) return;
    const all = options();
    (all.find((o) => o.getAttribute("aria-selected") === "true") ?? all[0])?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;

    function onKey(e: KeyboardEvent) {
      const all = options();
      const action = dropdownKeyAction(e.key, all.indexOf(document.activeElement as HTMLElement), all.length);
      if (!action) return;

      if (action.type === "close") {
        if (action.restoreFocus) {
          e.preventDefault();
          close();
        } else {
          setOpen(false);
        }
        return;
      }

      e.preventDefault(); // otherwise the page scrolls under the open menu
      all[action.index]?.focus();
    }

    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, setOpen, close]);

  const onTriggerKeyDown = useCallback(
    (e: ReactKeyboardEvent<HTMLButtonElement>) => {
      if (!triggerKeyOpens(e.key, open)) return;
      e.preventDefault();
      setOpen(true);
    },
    [open, setOpen],
  );

  return { triggerRef, listRef, close, onTriggerKeyDown };
}
