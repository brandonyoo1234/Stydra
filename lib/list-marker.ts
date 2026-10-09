import { isRuleLine } from "./markdown-inline";

/**
 * Whether a line opens with a list marker, asked in one place.
 *
 * Three cleaners each had their own answer. A stored field of a pack
 * (lib/model-prose.ts) had the careful one. The reply /solve and the tutor
 * draw (lib/reply-lines.ts) took any line that began `- ` for a bullet, so
 * the last line of
 *
 *     The answer is:
 *     - 5
 *
 * was drawn as a bullet that says 5: a negative answer shown positive, on the
 * screen a student copies from. The plain-text cleaner (lib/model-json.ts)
 * had a third rule and kept the hyphens of `- 5 apples`, `- 3 pears` that the
 * first one took off.
 *
 * A hyphen and a space is a minus as often as it is a bullet, so two things
 * are asked. Of the line: what follows the marker. Of the text around it: how
 * many of its lines carry one, because one line is never a list and
 * `- 285.8 kJ/mol` or `- sin x` on its own is a quantity with a sign.
 */

/** A line's opening marker and the space after it, up to the first character of the item. */
const MARKER = /^\s*([-*])\s+(?=\S)/;
const OPENS_WITH_NUMBER = /^\.?\d/;
const TWO_LETTERS = /\p{L}{2}/u;

/**
 * How many characters of a line are its list marker: 0 when it has none.
 * Not `-5` or `*x*`, which have no space, and not a rule (`* * *`), which is
 * dropped whole further on. A hyphen in front of a number is a bullet only
 * when words follow the number before any equals sign (`- 2 ATP per
 * glucose`): `- 5` and `- 3x = 7` in a line of working are a minus.
 *
 * Each step reads the line once from where it stands, so a line of any
 * length costs its length: the single pattern this replaced looked ahead
 * over the whole line again for every space it gave back.
 */
export function bulletLength(line: string): number {
  const marker = MARKER.exec(line);
  if (!marker || isRuleLine(line)) return 0;
  if (marker[1] === "*") return marker[0].length;
  const item = line.slice(marker[0].length);
  if (!OPENS_WITH_NUMBER.test(item)) return marker[0].length;
  const equals = item.indexOf("=");
  return TWO_LETTERS.test(equals < 0 ? item : item.slice(0, equals)) ? marker[0].length : 0;
}

/** A text holds a list when at least this many of its lines open with a marker. */
export const LIST_FROM = 2;

/** Whether these marker lengths, one per line as `bulletLength` gave them, make a list. */
export function holdsAList(lengths: readonly number[]): boolean {
  let marked = 0;
  for (const length of lengths) if (length > 0 && ++marked >= LIST_FROM) return true;
  return false;
}
