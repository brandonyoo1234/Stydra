/**
 * Who arrived on a shared pack, and whether they kept it — as rows the funnel
 * table already accepts.
 *
 * Sharing is the one acquisition loop that costs nothing to run, and this page
 * wrote nothing the table would keep: its only call was `share_saved`, a name
 * the live `funnel_events` check constraint refuses, so every count of
 * arrivals and of saves read zero whatever happened. /invite had the same
 * problem and solved it without a migration: a `page_view` — one of the names
 * the constraint has always admitted — labelled in `refusal_code`, which is
 * unconstrained text on every row (see `refusalCode` in lib/funnel.ts). This
 * is that, for /share.
 *
 * Pure, so the rule the page runs is the rule tests/share-page.test.ts reads.
 */

/** What a reader arrived at. On a `page_view` whose path is `/share/*`. */
export type ShareArrival = "share_anon" | "share_reader" | "share_gone";

/** A copy that reached a library, and whether signing up was on the way. */
export type ShareSaved = "share_saved" | "share_saved_after_signup";

/**
 * The label for this arrival, or null while there is nothing true to say.
 *
 * Null until the route has answered. The cards are on screen from the first
 * paint, but who is reading them is not known until /api/share has said, and
 * the page's first guess at `signedIn` is only whether a token is stored — a
 * stored token can be expired. A row fired on the guess files a lapsed session
 * as a reader.
 *
 * Null for the owner. They opened their own link, usually to check what they
 * are about to send; counting that would put a share's author in the
 * denominator of their own share.
 *
 * Null when the load failed on our side. `share_gone` is a verdict about the
 * link — the route said 404, the pack is unshared or deleted — and a 503 is
 * not one. The reader still has the server's cards in front of them and a
 * reload may well answer; a label spent here would be the only one this tab
 * ever sends (see `claimShareMark`), and it would be the wrong one.
 *
 * What this cannot see: a link the server page itself 404s never mounts the
 * view (app/share/[share_id]/page.tsx calls `notFound()`), so `share_gone`
 * counts only a pack that went between the server's read and the route's, or
 * one the server could not read and the route then refused. A count of dead
 * links from this label is a floor.
 */
export function shareArrival(s: {
  loading: boolean;
  loadError: boolean;
  answered: boolean;
  signedIn: boolean | null;
  ownPack: boolean;
}): ShareArrival | null {
  if (s.loading) return null;
  if (s.answered) {
    if (s.ownPack) return null;
    if (s.signedIn === true) return "share_reader";
    if (s.signedIn === false) return "share_anon";
    return null;
  }
  return s.loadError ? null : "share_gone";
}

/**
 * Which save this was: the reader's own press, or the one the page finished
 * for them after they made an account or logged in to get it (./save-intent).
 * The second is the share loop closing end to end — a stranger, an account, a
 * copy — and it is the number the two doors in the Save panel exist to move.
 */
export function shareSavedLabel(finishedIntent: boolean): ShareSaved {
  return finishedIntent ? "share_saved_after_signup" : "share_saved";
}

const MARKS = { arrival: "stydra:share-arrival:", saved: "stydra:share-saved-mark:" } as const;

/**
 * One row of each kind per pack per tab.
 *
 * A latch in a ref is once per mount, and this page mounts again for reasons
 * that are not an arrival: a reload, Back from the saved copy, Back again
 * through /auth, the return from signing up. Each would add one to the number
 * every save rate is divided by. The history those come from belongs to the
 * tab, so the record does too — `sessionStorage`, the same reasoning as
 * `claimAutoSave`, under a key of its own so the count and the save cannot
 * spend each other's claim.
 *
 * So a reader who arrives signed out and comes back from /auth with an account
 * is one arrival, filed as `share_anon`: that is what they were when the link
 * worked on them.
 *
 * Fails open, which is the opposite of `claimAutoSave` and on purpose. That
 * one guards a write to somebody's library, where a browser that cannot
 * remember must not act twice. This one guards a count, and a webview with
 * storage refused is exactly the reader this page is for: answering false
 * there would drop them from the denominator altogether, where answering true
 * costs at most one extra row per mount — the page's own ref holds it to that.
 *
 * The share id is part of the key and goes nowhere else: it is written to this
 * tab's storage, like the claim next door, and is in no event.
 */
export function claimShareMark(
  storage: () => Pick<Storage, "getItem" | "setItem">,
  kind: keyof typeof MARKS,
  shareId: string,
): boolean {
  try {
    const store = storage();
    const key = `${MARKS[kind]}${shareId}`;
    if (store.getItem(key) !== null) return false;
    store.setItem(key, "1");
    return true;
  } catch {
    return true;
  }
}
