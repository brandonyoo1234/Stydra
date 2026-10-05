import type { ExitClick } from "@/lib/pending-saves";
import { replacesGuard } from "@/lib/review-session";

/**
 * A link's click, on a screen that may hold a review session's Back guard:
 * when the student is standing on the guard, the link takes the guard's place
 * in history instead of going on top of it.
 *
 * components/SessionNavLink.tsx's rule, for a link that is not on the review's
 * own page and so cannot be a SessionNavLink: the phone's tab bar
 * (app/loading-wrapper.tsx), which is drawn over /review and /weak-spots like
 * every other signed-in screen. Its tabs were plain pushes. Rate a card, tap
 * Upload, and Upload sat on the guard: Back went to a fresh review, the next
 * Back stepped onto the guard's entry — the same address, nothing on screen
 * moving — and only the third left.
 *
 * `replace` is the caller's `router.replace(href)`: a soft navigation, as the
 * push was, so a rating's write still in flight lands as it did. Off the
 * guard, and for a click the browser handles itself (a new tab or window),
 * nothing is prevented and the link is the push it always was. See
 * `replacesGuard` in lib/review-session.ts.
 */
export function takeGuardsPlace(click: ExitClick, state: unknown, replace: () => void): void {
  if (!replacesGuard(click, state)) return;
  click.preventDefault();
  replace();
}
