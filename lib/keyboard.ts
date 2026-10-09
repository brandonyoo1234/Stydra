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

/**
 * The keys a browser turns into a click on a focused button ("Spacebar" is the
 * old name some webviews still send). Asked of a key held down on a button,
 * where no input method is composing; a text field's Enter is isSubmitEnter's.
 */
const PRESS_KEYS: ReadonlySet<string> = new Set(["Enter", " ", "Spacebar"]);

export function pressesAButton(key: string): boolean {
  return PRESS_KEYS.has(key);
}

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
 * Whether this Enter is the student's Enter, or the input method's.
 *
 * Eight fields in this app submit on Enter — the tutor box on every route,
 * both username fields, the email field, friend search, the YouTube URL — and
 * every one of them asked `e.key === "Enter"` and acted. On a Latin keyboard
 * that is the same question. On an input method it is not.
 *
 * Typing Japanese, Chinese or Korean — three of the ten locales this app ships
 * in, and the only way to type those languages — means typing a reading,
 * seeing a list of candidate characters, and pressing Enter to choose one.
 * That Enter belongs to the candidate list. It still arrives as a keydown with
 * `key === "Enter"`, so the tutor sent a half-composed question, /onboarding
 * saved a username that was still a romanisation, and /settings tried to
 * change an email address to whatever was on screen mid-word. The student did
 * not press a key meaning "send". They pressed a key meaning "yes, that
 * character", and there was no way to type a sentence in their own language
 * without submitting it a syllable at a time.
 *
 * `isShortcutBlocked` above has known this since it was written — it refuses
 * every keystroke while `isComposing` is true, and app/loading-wrapper.tsx
 * makes the same argument for Escape in its own words. The question had two
 * spellings and the third, the one every text field needed, was missing.
 *
 * Two signals, because one is not enough:
 *
 * `isComposing` is the real answer, and it is not on React's synthetic
 * keyboard event — `@types/react` does not declare it — which is a large part
 * of why none of the eight call sites had it. `e.isComposing` simply does not
 * compile there; the native event React wraps is where it lives. This takes
 * both shapes so a caller never has to know which one it is holding.
 *
 * `keyCode` 229 is the legacy "the IME is handling this key" code, deprecated
 * everywhere and still the only thing that catches Safari: it fires
 * `compositionend` *before* the keydown that caused it, so `isComposing` is
 * already false on the very Enter that closed the candidate list. That keydown
 * still reports 229. A key a student actually pressed never does.
 */
export function isSubmitEnter(e: {
  key: string;
  keyCode?: number;
  isComposing?: boolean;
  nativeEvent?: { isComposing?: boolean };
}): boolean {
  if (e.key !== "Enter") return false;
  if (e.isComposing ?? e.nativeEvent?.isComposing ?? false) return false;
  return e.keyCode !== 229;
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

/** How many answers a key can reach: A to D, 1 to 4. */
export const QUIZ_KEY_OPTIONS = 4;

/**
 * Which option of a quiz question a key picks: 1 to 4 and A to D, the letters
 * drawn on the options themselves. `null` for any other key, for an option the
 * question does not have, and whenever Cmd, Ctrl or Alt is down, since Cmd+1
 * is a browser tab and Ctrl+C a copy, and neither is an answer.
 *
 * Digits by `e.code` first, for the reason `ratingKey` gives: the top row of
 * an AZERTY keyboard types "&" where the 1 is printed. Letters by `e.key`
 * first, the other way round, because the letter printed on the key is what
 * the student reads off the option: on AZERTY the key that types "a" sits
 * where `e.code` says KeyQ. A layout that types no Latin letter at all (Korean
 * 2-set, Sinhala, Devanagari) falls back to the position, so the key in A's
 * place is still A.
 */
export function quizOptionKey(
  e: { key: string; code?: string; metaKey?: boolean; ctrlKey?: boolean; altKey?: boolean },
  options: number,
): number | null {
  if (e.metaKey || e.ctrlKey || e.altKey) return null;
  const code = e.code ?? "";
  const key = e.key.length === 1 ? e.key.toLowerCase() : "";
  let index = -1;
  const digit = /^(?:Digit|Numpad)([1-4])$/.exec(code);
  const letter = /^Key([A-D])$/.exec(code);
  if (digit) index = Number(digit[1]) - 1;
  else if (key >= "1" && key <= "4") index = Number(key) - 1;
  else if (key >= "a" && key <= "z") index = key.charCodeAt(0) - 97;
  else if (letter && key !== "" && key.charCodeAt(0) > 127) index = letter[1].charCodeAt(0) - 65;
  if (index < 0 || index >= QUIZ_KEY_OPTIONS || index >= options) return null;
  return index;
}

/**
 * The keys that move a quiz on once its question is answered: Enter and Space,
 * the two that press a button, and the right arrow, which is "next" on the
 * flashcards (app/pack/[id]/page.tsx).
 */
export function quizAdvanceKey(key: string): boolean {
  return pressesAButton(key) || key === "ArrowRight";
}
