/**
 * Keeping the row a student is reading still while /upload writes above it.
 *
 * A pack streams into one long column: the banner, the title, the steps, the
 * concepts, the cards. Anything that grows above the row on screen pushes that
 * row down, and nothing in the page used to push back. Measured at 390×844 with
 * scroll anchoring off (WebKit and the Instagram webview have none):
 *
 *   - at stream end the "writing…" banner is swapped for the "ready" banner in
 *     one commit, and the card being read dropped 268 px — the whole screen
 *     slid down under the student's thumb at the moment the pack was done;
 *   - when the cards arrive before the steps and concepts, every step pushed
 *     the card being read another ~320 px down until it was off the screen.
 *
 * Chrome's scroll anchoring hides both on a desktop, which is why neither was
 * ever seen there. So the page does what anchoring does, itself: before paint,
 * after every commit, the row it last saw on screen is put back where it was.
 *
 * Positions are kept relative to the document, not the screen. A student's own
 * scroll moves the screen and leaves every row's document position alone, so it
 * reads as no drift and is never undone; only content growing or shrinking
 * above the row moves it, and only that is compensated.
 *
 * Which row: the first card on screen, because the cards are what this screen
 * is for. With no card on screen, the first step or concept on screen — but not
 * at the very top of the page, where the banner that says what is happening is
 * the thing being read and the page growing below it is the news.
 */

/** Marks a row the page may hold: a card, or a step or concept. */
export const HOLD_ATTR = "data-hold";
export const HOLD_CARD = "card";
export const HOLD_ROW = "row";

export type Box = { top: number; bottom: number; height: number };
export type Holdable = { getBoundingClientRect(): Box; isConnected: boolean };
export type View = { scrollY: number; innerHeight: number };
export type Place<E extends Holdable = Holdable> = { el: E; docTop: number };

function onScreen(el: Holdable, view: View): boolean {
  const r = el.getBoundingClientRect();
  return r.height > 0 && r.bottom > 0 && r.top < view.innerHeight;
}

/** The row to hold, and where it sits in the document now; null for none. */
export function pickPlace<E extends Holdable>(cards: readonly E[], rows: readonly E[], view: View): Place<E> | null {
  const el = cards.find((c) => onScreen(c, view)) ?? (view.scrollY > 0 ? rows.find((r) => onScreen(r, view)) : undefined);
  return el ? { el, docTop: el.getBoundingClientRect().top + view.scrollY } : null;
}

/**
 * How far the held row has moved in the document since it was picked — the
 * distance to scroll by to put it back on the same pixel. 0 for no row, a row
 * that has left the page, or a move under a pixel.
 */
export function driftOf(place: Place | null, scrollY: number): number {
  if (!place || !place.el.isConnected) return 0;
  const d = place.el.getBoundingClientRect().top + scrollY - place.docTop;
  return Math.abs(d) < 1 ? 0 : d;
}

/**
 * How long after the stream ends (or the save lands) the page keeps holding.
 * The ready banner, the "cut short" notice and the not-saved panel all arrive
 * in the commits right after the stream; past this, a row that grows is one
 * the student opened to edit, and holding the card below it still would slide
 * the row they just tapped up and away from their finger.
 */
export const SETTLE_MS = 3000;
