/**
 * Where the mobile bottom nav appears — asked once, by the nav and by the page
 * that has to leave room for it.
 *
 * The nav is `md:hidden` and returns null on the landing page, the handoff
 * screen (/continue), /auth and /onboarding. The reserve that keeps the last row of content out from under
 * it was a class the chrome added on `loggedIn` alone, which is a different
 * question: signed in on a desktop, or signed in on the landing page, every
 * screen ended in 4.5rem of empty scroll under a bar that was never drawn.
 *
 * The width half of the answer belongs to the stylesheet — the reserve is
 * declared inside the same `max-width: 767px` the `md:` prefix means. This is
 * the route half.
 */
import { OWNS_SCREEN } from "@/lib/owns-screen";

/**
 * Screens the bottom nav stays off: the marketing page, the handoff screen,
 * and the two flows that own the whole screen.
 *
 * `/continue` (lib/handoff's HANDOFF_PATH, spelled here so the chrome's first
 * scripts do not load the handoff module) is where "Open in Safari/Chrome"
 * lands from an in-app browser. Its one action is Continue, and on a short
 * phone the bar sat on top of it with Home and Library cells that only
 * duplicate it. It is not in OWNS_SCREEN: it keeps the tutor and theme chrome.
 */
export const NO_BOTTOM_NAV: readonly string[] = ["/", "/continue", ...OWNS_SCREEN];

/** Whether the bottom nav renders on this screen, at a width narrow enough to show it. */
export function showsBottomNav(loggedIn: boolean, pathname: string | null): boolean {
  return loggedIn && pathname !== null && !NO_BOTTOM_NAV.includes(pathname);
}
