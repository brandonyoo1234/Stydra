/**
 * When the "Start studying" bar at the foot of /upload shows.
 *
 * The pack is saved while the student is reading it, and on a phone they are
 * reading the cards: w23 brings the first card on screen, so by the time the
 * pack is done the ready banner — the only place "Start studying" was, bar a
 * copy after the last card — is three to five screens above them. Measured at
 * 390×844 before this bar: "Start studying" came on screen never, in either
 * stream order, unless the student scrolled for it.
 *
 * So the copy after the last card is sticky: it rides the bottom of the screen
 * (above the tab bar) until the student scrolls down to where it sits, and there
 * it is simply the last thing on the page, under the last card rather than over
 * it. Two cases take it off the screen while it is riding:
 *
 *   - the ready banner's own "Start studying" is on screen above it — the same
 *     button twice in one glance reads as two different things;
 *   - a field has focus: the student opened a card to fix it, the keyboard is
 *     up, and a bar pinned to the bottom sits on what they are typing.
 *
 * Only after the save: the page renders it for a saved pack and nothing else,
 * so a pack that failed to save never offers to study cards that are not there.
 */

/** Riding the bottom of the screen, rather than sitting where it would in the page. */
export function isStuck(barTop: number, naturalTop: number): boolean {
  return barTop < naturalTop - 1;
}

/** Input types that bring up a keyboard or a picker over the bottom of the screen. */
const NO_KEYBOARD = new Set(["button", "submit", "reset", "checkbox", "radio", "range", "file", "image", "color", "hidden"]);

export function isTyping(el: { tagName: string; isContentEditable?: boolean; type?: string } | null): boolean {
  if (!el) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName.toUpperCase();
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  return tag === "INPUT" && !NO_KEYBOARD.has((el.type || "text").toLowerCase());
}

export type BarAsk = {
  /** Riding the bottom of the screen. */
  stuck: boolean;
  /** The ready banner's own Start studying is on screen, above the bar. */
  twinOnScreen: boolean;
  /** A field has focus. */
  typing: boolean;
};

export function barHides(at: BarAsk): boolean {
  return at.stuck && (at.twinOnScreen || at.typing);
}

/**
 * Pixels the tab bar covers at the foot of the screen, from its top edge; 0 when
 * there is no tab bar (signed out, or a screen wide enough for the sidebar).
 * Measured rather than assumed: the bar is 4rem of links plus its own padding
 * for the home indicator, and a guess at that sum left the bar's top pixel
 * under the tab bar.
 */
export function navCovers(navTop: number | null, viewport: number): number {
  if (navTop === null || !Number.isFinite(navTop)) return 0;
  return Math.max(0, Math.round(viewport - navTop));
}

export type Rect = { top: number; bottom: number; height: number };

/** What the bar measures, each time the screen, the keyboard or the focus changes. */
export type BarScene = {
  /** The bar itself, where it is drawn now. */
  bar: Rect;
  /** The marker right after the bar: where the bar's bottom would be in the page. */
  foot: Rect;
  /** The ready banner's own Start studying, if it is in the page. */
  twin: Rect | null;
  /** The tab bar, if one is showing. */
  nav: Rect | null;
  /** The viewport's height. */
  viewport: number;
  /** Pixels the fixed bars hold at the foot of the page (lib/bottom-reserve.ts). */
  reserve: number;
  /** The focused element. */
  focused: Parameters<typeof isTyping>[0];
};

export type BarLook = { stuck: boolean; hidden: boolean; below: number };

/**
 * All of the bar's decisions from one set of measurements, so each of them is
 * tested with numbers rather than trusted to the component: riding or not,
 * hidden or not, and how far above the screen's foot it rides.
 *
 * The twin counts as on the screen only when enough of it is between the top of
 * the screen and the bar's own top — the bar covers anything below that — to
 * be read and pressed: `TWIN_SEEN` of its height. "Any of it" used to be the
 * rule, and a one-pixel sliver of the banner's button under the status bar, or
 * peeking over the bar's top edge, hid the only Start studying anyone could
 * actually see.
 */
export const TWIN_SEEN = 0.5;

export function barLook(s: BarScene): BarLook {
  const stuck = isStuck(s.bar.top, s.foot.top - s.bar.height);
  const t = s.twin;
  const seen = t ? Math.min(t.bottom, s.bar.top) - Math.max(t.top, 0) : 0;
  const twinOnScreen = !!t && t.height > 0 && seen >= t.height * TWIN_SEEN;
  const hidden = barHides({ stuck, twinOnScreen, typing: isTyping(s.focused) });
  const below = navCovers(s.nav ? s.nav.top : null, s.viewport) + s.reserve;
  return { stuck, hidden, below };
}
