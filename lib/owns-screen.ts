/**
 * The screens that own the whole viewport, with no room for global chrome.
 *
 * /auth and /onboarding are one decision each — sign in, pick a name — and the
 * app's chrome was written as though every signed-in route were the dashboard.
 * lib/bottom-nav.ts already kept the bottom nav off them and said why; the
 * tutor rail, the floating theme picker and the install banner never asked.
 *
 * On /onboarding that is what a brand-new account met on the one screen whose
 * only job is a username: a 320px tutor panel offering to answer questions
 * about study material the account does not have yet, a theme picker over the
 * corner, and an Install button beside the single button that mattered. The
 * rail also pushed the form off-centre, because `.main-content` reserves the
 * rail's width whether or not the screen wanted it (lib/tutor-rail.ts).
 *
 * One list, so a piece of chrome added tomorrow can ask the same question
 * instead of each one carrying its own copy of the answer.
 */

/** Sign-in and the name form: the two flows that own the screen they are on. */
export const OWNS_SCREEN: readonly string[] = ["/auth", "/onboarding"];

/** Whether `pathname` is one of them — chrome stays off when this is true. */
export function ownsScreen(pathname: string | null): boolean {
  return pathname !== null && OWNS_SCREEN.includes(pathname);
}
