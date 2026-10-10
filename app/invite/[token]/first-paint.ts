import { type Flashcard } from "@/lib/pack-shape";
import { loadFailure, loadFailureView } from "@/lib/invite-join";

/**
 * What the invite screen starts from, and when it still has to ask for itself.
 *
 * The server reads the invitation before the page is sent (./page.tsx), so the
 * view no longer opens on a spinner and a request. But the server read is the
 * anonymous one — it has no session, by design — so it cannot say where *this*
 * reader stands with the pack, and it can fail in ways that are ours. These
 * three functions are the whole of what the view decides about that, kept out
 * of the component so tests/invite-first-paint.test.ts runs the rule the screen
 * runs.
 */

/** The server's answer, as the page hands it to the view. See lib/invite-read.ts. */
export type InviteInitial =
  | { status: "ok"; title: string; cardCount: number; previewCards: Flashcard[] }
  | { status: "refused"; httpStatus: 404 | 410 }
  | { status: "unavailable" };

/** The invitation as the server could state it: no pack id, no standing. */
export type ServerInvitation = { title: string; cardCount: number; previewCards: Flashcard[] };

/**
 * The first render's state, which is also the HTML.
 *
 * A live link starts as the invitation. A link the route refused starts as the
 * screen that says so — through `loadFailure`, the same table the client's own
 * read goes through, so a 410 from the server and a 410 from the browser are
 * one sentence. And "we could not find out" starts as neither: no invitation
 * and no error is the spinner, and the view asks again from the browser, which
 * is what this page did for everybody before.
 */
export function startFrom(initial: InviteInitial): { invite: ServerInvitation | null; errorKey: string | null } {
  if (initial.status === "ok") {
    return {
      invite: { title: initial.title, cardCount: initial.cardCount, previewCards: initial.previewCards },
      errorKey: null,
    };
  }
  if (initial.status === "refused") return { invite: null, errorKey: loadFailure(initial.httpStatus) };
  return { invite: null, errorKey: null };
}

/**
 * Whether the browser has to make the read itself.
 *
 * `reader` is the guess from storage — true when a session token is there (or
 * the address is carrying a sign-in to finish), false when not, null before
 * anybody has asked, which is the server render and the hydration that has to
 * match it. Nothing is requested on null.
 *
 *  - A retry always asks: it is the reader pressing "Try again".
 *  - "We could not find out" always asks: the server has nothing to show.
 *  - A live link asks only for a reader who may be signed in, because their
 *    standing — owner, member, neither — and the pack's id are answers the
 *    route gives to a session, and the server read had none.
 *  - A refused link never asks. 404 and 410 are decided before the route looks
 *    at who is asking, so a second request could only say the same thing.
 *
 * Which leaves the reader this page is for — signed out, holding a good link —
 * making no request at all and never loading the auth SDK.
 */
export function needsOwnRead(s: {
  reader: boolean | null;
  initial: InviteInitial["status"];
  attempt: number;
}): boolean {
  if (s.reader === null) return false;
  if (s.attempt > 0) return true;
  if (s.initial === "unavailable") return true;
  if (s.initial === "refused") return false;
  return s.reader;
}

/**
 * Whether a failed read of the reader's own leaves the invitation on screen.
 *
 * It does when the server already showed one and the failure is ours — a
 * deadline, a 503, a dropped connection. The invitation in front of the reader
 * is still true; what we failed to learn is only where they stand, and the
 * button under an unknown standing is already the one that is right in every
 * case (see lib/invite-standing.ts). Replacing a pack they are reading with
 * "something went wrong" because a second request stalled would be taking back
 * the thing this change exists to give.
 *
 * It does not when the route says the link is over. An invitation that expired
 * between the HTML and the re-read is expired, and the screen has to say so.
 */
export function keepsInvitation(hasInvitation: boolean, failureKey: string): boolean {
  return hasInvitation && loadFailureView(failureKey).retryable;
}

/**
 * Where a link that is over sends a classmate who has no account: the
 * generator that needs none, tagged so the arrival can be told from a shared
 * pack's (`utm_medium=pack`, app/share/[share_id]/SharePackView.tsx).
 */
export const DEAD_INVITE_TRY = "/try?utm_source=share&utm_medium=invite_dead";

/** The controls under a failed invitation: whether "make my own" is one, and which is bright. */
export type FailureDoors = { make: boolean; bright: "retry" | "make" | "exit" };

/**
 * What the screen for an invitation we could not show offers.
 *
 * It used to end in one link, and for a reader with no account that link was
 * "Back to home": somebody who tapped an invite because they wanted to study
 * was handed the front page, where a shared pack hands the same reader "Make
 * my own pack, free". So a reader who is not signed in gets that door too,
 * above the way home.
 *
 * One bright button, always, and it is the first thing that can still work:
 * the retry when the failure is ours, else making a pack, else, for a reader
 * with an account, their dashboard. A signed-in reader is not offered the
 * no-account generator; their own packs are one press away.
 */
export function failureDoors(s: { signedIn: boolean; retryable: boolean }): FailureDoors {
  const make = !s.signedIn;
  return { make, bright: s.retryable ? "retry" : make ? "make" : "exit" };
}
