/**
 * When a page-level keyboard shortcut should keep its hands off a keystroke.
 *
 * The study screens listen on `window`, so they see every key pressed anywhere
 * in the document — including the ones typed into the AI tutor, which is
 * mounted on top of them on every route. Nothing about a window listener knows
 * that the student is mid-sentence in a text box.
 */

import type { Ease } from "@/lib/spaced-repetition";

/** Elements where a keystroke is text the student is entering, not a command. */
const TEXT_ENTRY = new Set(["INPUT", "TEXTAREA", "SELECT"]);

/** Elements the browser itself activates with Space or Enter. */
const KEY_ACTIVATED = new Set(["BUTTON", "SUMMARY"]);

export function isShortcutBlocked(e: KeyboardEvent): boolean {
  // A modifier means the student is talking to the browser or the OS. Cmd+Left
  // is "back", not "previous card".
  if (e.metaKey || e.ctrlKey || e.altKey) return true;

  // Mid-composition in an IME every keystroke is part of a character being
  // built, not a key in its own right. Matters for the Japanese, Chinese and
  // Hindi locales, where composing is the normal way to type.
  if (e.isComposing) return true;

  const el = e.target as HTMLElement | null;
  if (!el || typeof el.tagName !== "string") return false;

  if (el.isContentEditable) return true;
  if (TEXT_ENTRY.has(el.tagName)) return true;

  // A keyboard user who has tabbed to "Easy" and pressed Space means Easy. Let
  // the focused control have the key rather than firing a shortcut over it.
  if ((e.key === " " || e.key === "Enter") && KEY_ACTIVATED.has(el.tagName)) return true;
  if ((e.key === " " || e.key === "Enter") && el.getAttribute("role") === "button") return true;

  return false;
}

/**
 * Which rating the 1/2/3 shortcut asks for, or null for any other key.
 *
 * Read off `e.code` — the physical key — and not `e.key`, which is the
 * character the layout produces. On the AZERTY keyboard most of France types
 * on, the top row unshifted gives "&", "é", '"'; on a Russian or Greek layout
 * it gives letters. The app ships in nine languages, so `e.key === "1"` meant
 * the documented shortcut simply did nothing for a large share of the people
 * reading the "1" printed on the Hard button. `e.code` is "Digit1" on all of
 * them. The keypad is here because it is the same digit under the same finger.
 */
export function ratingKey(e: KeyboardEvent): Ease | null {
  if (e.code === "Digit1" || e.code === "Numpad1") return "hard";
  if (e.code === "Digit2" || e.code === "Numpad2") return "medium";
  if (e.code === "Digit3" || e.code === "Numpad3") return "easy";
  return null;
}
