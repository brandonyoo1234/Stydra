import { type Standing } from "@/lib/invite-standing";

/**
 * "I pressed Join before I had an account" — carried through /auth and back.
 *
 * A classmate who opens an invite signed out is sent to make an account, and
 * both doors bring them back here. That used to be where the loop stalled:
 * back on the invitation, signed in now, facing a Join button for the thing
 * they had already said yes to — after a sign-up form, a confirmation email and
 * the onboarding questions, on a phone. Every one who did not find the button a
 * second time is an account with nothing in it and no reason to return.
 *
 * So the two doors under the invitation name the way back with `?join=1` on it,
 * and the page finishes what the reader asked for. Only those two. The nav's
 * "Sign in" was pressed by somebody who had not said they wanted this pack, and
 * a membership nobody asked for is a pack in a stranger's library.
 *
 * The same shape as app/share/[share_id]/save-intent.ts, for the same reasons,
 * and pure for the same one: the rule the page runs is the rule
 * tests/invite-first-paint.test.ts reads.
 */

export const JOIN_INTENT_PARAM = "join";

/** The way back to this invitation, asking the page to join on arrival. */
export function withJoinIntent(path: string): string {
  return `${path}${path.includes("?") ? "&" : "?"}${JOIN_INTENT_PARAM}=1`;
}

/**
 * Whether this visit asked to join. Read once, from the address the page was
 * opened at — the page strips it straight away (see `withoutJoinIntent`).
 */
export function hasJoinIntent(search: string): boolean {
  return new URLSearchParams(search).get(JOIN_INTENT_PARAM) === "1";
}

/**
 * The same query without the intent, `?`-prefixed or empty.
 *
 * Stripped the moment it has been read, not after the join. An invite link is
 * copied out of the address bar and pasted into the group chat more than any
 * other address in the app, and one with the intent still on it would join the
 * next signed-in classmate who only opened it to look. A reload is the same
 * case one tap closer.
 */
export function withoutJoinIntent(search: string): string {
  const params = new URLSearchParams(search);
  params.delete(JOIN_INTENT_PARAM);
  const rest = params.toString();
  return rest ? `?${rest}` : "";
}

/**
 * Run the join by itself, or not.
 *
 * Every condition is the route's answer, not a guess. `answered` is false
 * until /api/invite has replied to this reader's own session: until then
 * `signedIn` is only a token in storage, and a stored token can be expired.
 * `signedIn === true`, never truthy-null: a reader nobody verified has no
 * library to put a pack in, and the POST would bounce them to "Welcome back".
 * `standing === "outsider"`, and only that: the owner and a member are already
 * in and have a panel that says so, and "unknown" is the route saying it could
 * not find out — the button under that answer is deliberately labelled "Open
 * pack" rather than "Join", and a press nobody made should not claim more than
 * the label would. And once.
 */
export function wantsAutoJoin(s: {
  intent: boolean;
  answered: boolean;
  signedIn: boolean | null;
  standing: Standing | null;
  ran: boolean;
}): boolean {
  return s.intent && s.answered && s.signedIn === true && s.standing === "outsider" && !s.ran;
}

/**
 * One automatic join per pack per tab, however many times the intent arrives.
 *
 * Taking `?join=1` off this page's address is not enough, because this page's
 * address is not the only place it is written. The door the reader pressed
 * left `/auth?…redirect=…%3Fjoin%3D1` in the tab's history, and /auth leaves
 * itself with a push, so that entry stays. Back from the pack is this page;
 * Back again is /auth, which sees an account and forwards to its redirect — the
 * intent, intact, a second time. A second join is harmless to the database (the
 * route reads the unique violation as success) and wrong for the reader: every
 * Back would throw them forward into the pack again, and a student who left the
 * group on purpose would be put back in it by their own history.
 *
 * The history that replays the intent belongs to the tab, so the record that it
 * was honoured does too: `sessionStorage`. Claimed before the join starts, and
 * only by a visit that passed every condition in `wantsAutoJoin`, so arriving
 * signed out does not spend it.
 *
 * Keyed by the pack, which the route has just told a verified reader, and
 * never by the token: the token is the credential, and a credential does not
 * get written anywhere it does not have to be.
 *
 * False when the claim cannot be recorded — storage refused, or the write did
 * not read back. A browser that cannot remember it joined cannot be trusted
 * not to join twice, and the cost of saying no is the Join button this page
 * always had.
 */
const AUTO_JOIN_CLAIM = "stydra:invite-autojoin:";

export function claimAutoJoin(storage: () => Pick<Storage, "getItem" | "setItem">, packId: number): boolean {
  try {
    const store = storage();
    const key = `${AUTO_JOIN_CLAIM}${packId}`;
    if (store.getItem(key) !== null) return false;
    store.setItem(key, "1");
    return store.getItem(key) === "1";
  } catch {
    return false;
  }
}

/**
 * Gives the claim back, for a join that was refused for want of a session.
 *
 * The claim is made before the join starts. When the route answers 401 — the
 * browser held a token the server no longer accepts — no join happened, and
 * the reader is sent to /auth with the intent on the way back. Left in place,
 * the claim would refuse that return: the reader signs in, lands on the
 * invitation, and has to press "Join pack" for a join they have asked for
 * twice already. Released, the return claims it again and joins once; the
 * claim made then is what stops Back from replaying it.
 *
 * Only for the 401. Any other failure leaves the claim, and the button.
 */
export function releaseAutoJoin(storage: () => Pick<Storage, "removeItem">, packId: number): void {
  try {
    storage().removeItem(`${AUTO_JOIN_CLAIM}${packId}`);
  } catch {}
}
