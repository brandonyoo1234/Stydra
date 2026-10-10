/**
 * Where the pack editor's Cancel and Save ride, and what they must not sit on.
 *
 * Save used to live in the header beside the title and nowhere else. Editing
 * the last card of a 12-card pack left it 1285px above a 1280x720 screen, and
 * 37,745px above on a 180-card pack; on a phone the two buttons took the
 * title's own row and left the title field 71px wide in Sinhala at 320px.
 *
 * So they are a bar after the last card that sticks to the foot of the screen
 * until the student scrolls down to it (components/PackEditBar.tsx). Unlike
 * /upload's "Start studying" bar (lib/study-bar.ts) it never hides while a
 * field has focus: Save is the one press an editor cannot be without. The
 * page moves instead, so the field being typed in is above the bar.
 */
import { navCovers } from "@/lib/study-bar";

/** Clear air between the field being typed in and the top of the bar. */
export const FIELD_GAP = 12;

/**
 * How far above the screen's foot the bar rides: over the phone tab bar when
 * one is drawn, and over whatever the fixed strips hold (lib/bottom-reserve.ts).
 */
export function editBarBelow(navTop: number | null, viewport: number, reserve: number): number {
  return navCovers(navTop, viewport) + Math.max(0, Math.round(reserve));
}

export type Span = { top: number; bottom: number };

/**
 * Pixels to scroll the page down by so a focused field stops being under the
 * bar; 0 when it is clear of it already.
 *
 * A field entirely below the bar's top is not under a riding bar at all — the
 * bar is where it sits in the page, after the last card, and the field is
 * part of the bar or below it. And the page never scrolls a field's own top
 * off the screen to free its bottom.
 */
export function coveredBy(field: Span, bar: Span, gap: number = FIELD_GAP): number {
  if (field.top >= bar.top) return 0;
  const over = field.bottom + gap - bar.top;
  if (over <= 0) return 0;
  return Math.max(0, Math.round(Math.min(over, field.top)));
}
