/**
 * Where the mobile bottom nav appears — asked once, by the nav and by the page
 * that has to leave room for it.
 *
 * The nav is `md:hidden` and returns null on the landing page, /auth and
 * /onboarding. The reserve that keeps the last row of content out from under
 * it was a class the chrome added on `loggedIn` alone, which is a different
 * question: signed in on a desktop, or signed in on the landing page, every
 * screen ended in 4.5rem of empty scroll under a bar that was never drawn.
 *
 * The width half of the answer belongs to the stylesheet — the reserve is
 * declared inside the same `max-width: 767px` the `md:` prefix means. This is
 * the route half.
 */
import { OWNS_SCREEN } from "@/lib/owns-screen";

/** Screens the bottom nav stays off: the marketing page, and the two flows that own the whole screen. */
export const NO_BOTTOM_NAV: readonly string[] = ["/", ...OWNS_SCREEN];

/** Whether the bottom nav renders on this screen, at a width narrow enough to show it. */
export function showsBottomNav(loggedIn: boolean, pathname: string | null): boolean {
  return loggedIn && pathname !== null && !NO_BOTTOM_NAV.includes(pathname);
}
