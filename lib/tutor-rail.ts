/**
 * The desktop AI tutor rail's footprint on the right edge, measured once.
 *
 * Two things have to agree about how wide that footprint is: the panel's own
 * box, and the margin `.main-content` reserves so the page does not run
 * underneath it. They were pairs of literals in app/loading-wrapper.tsx, and
 * once app/layout.tsx put the document into `viewport-fit=cover` only the
 * panel knew about the right safe-area inset. A notched phone in landscape
 * therefore drew the rail one inset further in than the page had reserved, so
 * the rail covered the page by exactly the inset.
 *
 * (There was a third: the offset the floating theme picker used to sit beside
 * the rail in the top right corner. That corner is the page header's, and the
 * picker sat on its right-hand button on every signed-in screen, so the picker
 * lives in the bottom left now and asks this file for nothing.)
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
/**
 * The narrowest window the rail opens expanded in.
 *
 * The page's grids break on the viewport (`md:` is 768px), not on what the
 * rail leaves them, so an open rail on an iPad or a half-screen laptop window
 * handed a three-column page 442px at 768 and 698px at 1024. Measured on
 * /upgrade, the plan cards stop colliding once the window is 1100px wide,
 * which leaves the page 780px beside the open rail.
 */
export const RAIL_STARTS_OPEN_FROM_PX = 1100;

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
 * Whether the rail starts as its handle, in a window `viewportWidth` CSS
 * pixels wide. Only where it starts: the student's own toggle, and anything
 * that asks for the tutor, open it at any width, and nothing closes it again.
 */
export function railStartsCollapsed(viewportWidth: number): boolean {
  return viewportWidth < RAIL_STARTS_OPEN_FROM_PX;
}
