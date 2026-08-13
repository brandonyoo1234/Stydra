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
