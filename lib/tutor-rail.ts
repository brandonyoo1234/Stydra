/**
 * The desktop AI tutor rail's footprint on the right edge, measured once.
 *
 * Three separate things have to agree about how wide that footprint is: the
 * panel's own box, the margin `.main-content` reserves so the page does not
 * run underneath it, and the offset the floating theme picker uses to sit
 * clear of it. They were three pairs of literals in app/loading-wrapper.tsx,
 * and once app/layout.tsx put the document into `viewport-fit=cover` only the
 * panel knew about the right safe-area inset. A notched phone in landscape
 * therefore drew the rail one inset further in than the page had reserved —
 * the rail covered the page by exactly the inset — and dropped the theme
 * picker inside the rail it was supposed to clear.
 *
 * The band is the panel plus the inset, not either alone: the panel is pinned
 * to the physical right edge (`right-0`) and pays for the inset with padding
 * (`.safe-right`), so its box has to be wide enough to hold its contents and
 * the inset both, and the page has to reserve all of that.
 */

/** The panel's usable width, expanded. */
export const RAIL_OPEN_PX = 320;
/** The panel's usable width, collapsed to its handle. */
export const RAIL_COLLAPSED_PX = 48;
/** Breathing room between the rail and anything floating beside it. */
export const RAIL_GAP_PX = 16;

/** A length measured from the physical right edge: `px` of chrome over the inset. */
function fromRightEdge(px: number): string {
  return `calc(${px}px + var(--safe-right))`;
}

/** The panel's usable width in CSS pixels, not counting the inset it covers. */
export function railWidthPx(collapsed: boolean): number {
  return collapsed ? RAIL_COLLAPSED_PX : RAIL_OPEN_PX;
}

/** The whole band the rail occupies, measured from the physical right edge. */
export function railBand(collapsed: boolean): string {
  return fromRightEdge(railWidthPx(collapsed));
}

/** The right margin the page content reserves for the rail. */
export function railReserve(showRail: boolean, collapsed: boolean): string {
  return showRail ? railBand(collapsed) : "0px";
}

/**
 * Where an element pinned to the right edge sits to stay one gap clear of the
 * rail. With no rail it still clears the inset, or it hides under the notch.
 */
export function clearOfRail(showRail: boolean, collapsed: boolean): string {
  return fromRightEdge((showRail ? railWidthPx(collapsed) : 0) + RAIL_GAP_PX);
}
