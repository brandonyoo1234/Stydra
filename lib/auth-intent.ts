/**
 * Which of the two things /auth is, on the visit it's being read on.
 *
 * /auth is one page doing two jobs, and it was headed "Welcome back" whichever
 * one was happening. Every signup link in the funnel lands there: the nav's
 * "Get started", the hero button, the final call to action, the footer, all
 * three pricing cards, and /try's "Save my pack" — so the first sentence a
 * brand-new student ever reads from this product told them they had been here
 * before. It is the one page every customer passes through exactly once, and it
 * opened by getting them wrong.
 *
 * The signal was always there and simply wasn't carried: which link they
 * pressed. Signup links now say so, and the page reads it.
 *
 * A hint, not a mode. It picks the heading and which of the two buttons Enter
 * belongs to; both buttons stay on screen and both do exactly what they did, so
 * a visitor who arrives under the wrong one is a single click from the right
 * one rather than stuck on the wrong form. Nothing here reaches the auth calls.
 */

export type AuthIntent = "login" | "signup";

/** The parameter, spelled once. */
export const INTENT_PARAM = "mode";

/**
 * What the visitor came to do.
 *
 * Login is the fallback because it is what an unmarked /auth has always meant —
 * a bookmark, a shared link, an expired session bouncing through
 * `lib/safe-path.ts` — and because being wrongly greeted as a returning
 * student costs less than being wrongly greeted as a new one.
 */
export function authIntent(mode: string | null | undefined): AuthIntent {
  return mode === "signup" ? "signup" : "login";
}

/**
 * The job the visitor didn't come for — which is the one the second button is.
 *
 * The pair is the whole point: whichever way the hint falls, the other way in
 * is still on screen, labelled for what it does and running what it says. A
 * second button that ran the same job as the first, or that always ran signup
 * whatever its label read, would be the wrong form with a spare button on it.
 */
export function otherIntent(intent: AuthIntent): AuthIntent {
  return intent === "login" ? "signup" : "login";
}

/**
 * Which password the one password box on this page is asking for.
 *
 * `autocomplete` is not styling. It is the field's own statement, to the
 * browser and to the student's password manager, about which password it
 * wants — and /auth said `current-password` on both of its jobs. On the signup
 * half that statement is false, and a manager acts on it: `new-password` is
 * the token that turns on generating one and offering to save it,
 * `current-password` is the token that turns that off and offers what is
 * already stored instead. So a student creating an account on a shared or
 * family laptop, or a second account of their own, was handed a saved Stydra
 * password, passed `MIN_PASSWORD` with it, and ended up owning an account
 * whose password they never saw — locked out of it everywhere the fill
 * doesn't reach. Signup with an unconfirmed address then lands on "check your
 * email" rather than signed in, and a box the page called `current-password`,
 * prefilled with what the manager already held, is the weakest shape there is
 * for a browser's save-password heuristic, so nothing was offered to save
 * either. Every other password box in the app already states its purpose:
 * /reset-password sets, /settings authenticates with one box and sets with
 * two. This was the only one whose purpose isn't a constant.
 *
 * It follows `intent` because `intent` is what the rest of the page already
 * reads to decide which job it is doing — the heading, which of the pair of
 * buttons is filled, and which one Enter belongs to. Pinning the token either
 * way is the page stating something it has a better answer for.
 *
 * A hint, not a mode, here as above. A visitor who arrives unmarked and
 * presses "Sign up" still gets `current-password` and still isn't offered a
 * generated one — this doesn't fix that, it moves the false claim from every
 * signup to only the signups that arrive without the mark, which is the same
 * tradeoff `authIntent` states and for the same reason.
 */
export function passwordPurpose(intent: AuthIntent): "new-password" | "current-password" {
  return intent === "signup" ? "new-password" : "current-password";
}

/**
 * Where a "log in" link points.
 *
 * The mark is absent on purpose — unmarked /auth has always meant log in. It
 * is spelled here anyway so that every link in the app to this page states
 * which of its two jobs it is for, and so a "get started" that quietly loses
 * its mark reads as a hand-written link rather than as an ordinary one.
 *
 * A login link that needs to come back somewhere wants `signInHref` in
 * lib/safe-path.ts, which vets the destination first.
 */
export function loginPath(): string {
  return "/auth";
}

/**
 * Where a "get started" link points.
 *
 * Built here rather than spelled into each CTA so the funnel can't drift a
 * link at a time, and so `?redirect=` keeps going through one encoder — /try's
 * two signup buttons carry a destination, and an unencoded one is how a query
 * string in it gets eaten.
 */
export function signupPath(redirect?: string): string {
  const base = `/auth?${INTENT_PARAM}=signup`;
  return redirect ? `${base}&redirect=${encodeURIComponent(redirect)}` : base;
}
