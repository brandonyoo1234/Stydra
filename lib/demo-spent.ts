/**
 * Whether this browser has already spent its one free demo.
 *
 * Not the cap. The cap is `anon_try_usage` and the HttpOnly, HMAC-signed
 * cookie that keys it — see lib/anon-cookie.ts and `claimDemo` in
 * lib/anon-quota.ts — an identity the page's JavaScript deliberately cannot
 * mint itself. This is a hint, and the difference cuts both ways: clearing
 * this key buys nobody a second demo, because the route decides that and never
 * reads this; and losing it costs nobody anything, because the only thing it
 * changes is which button /try draws *before* the press.
 *
 * What it is for. tests/demo-spent.test.ts covers the visitor whose pack is
 * still on screen: the primary slot holds MoreCta, and the second press that
 * used to buy a round trip and a red refusal is gone. It does not cover the
 * same visitor a week later. lib/pending-pack.ts holds the pack for seven
 * days, so after that the stash is empty, `realPackOnScreen` is false, and the
 * page puts "Get my 6 flashcards" back in front of the one visitor on earth we
 * already know the route will refuse. That is a stranger who came back, which
 * is the warmest traffic this page gets, and what they are shown is a primary
 * button that cannot work and a red alert that arrives only after they have
 * retyped their notes and pressed it.
 *
 * So: written when the route answers `demo_ip_used`, read on mount, and never
 * expired. The cap it mirrors has no expiry either — ANON_PACKS_PER_IP is one
 * per visitor for life, not one per day — and a flag that timed out would put
 * the dead button back exactly as it was.
 *
 * Only that one refusal latches. The global daily ceiling and an outage are
 * both things a visitor who comes back tomorrow is past, and remembering
 * either would retire the demo for a browser that is still owed one.
 *
 * Fails open, like every other read in lib/pending-notes.ts next door: a
 * browser that refuses storage — a private window, an in-app webview with site
 * data off — reads false and gets today's behaviour, which is the refusal it
 * was already getting.
 */

// Not `KEY`: tests/user-scope.test.ts resolves a bare identifier used as a
// storage key by looking for its `const` across the whole app, and a second
// module calling its key `KEY` makes every storage call in either file resolve
// to both. See the same note in lib/pending-notes.ts.
const SPENT_KEY = "stydra-demo-spent";

/** Remember the refusal, so a later visit does not have to earn it again. */
export function markDemoSpent(): void {
  try {
    localStorage.setItem(SPENT_KEY, "1");
  } catch {}
}

/**
 * Whether the route has already refused this browser its demo.
 *
 * Only the exact value this module writes counts. Anything else under the key
 * — an older version of this app, an extension, a quota-truncated write — is
 * not an answer, and the safe reading of "no answer" is that the demo is still
 * there to offer: the route says otherwise if it isn't, and that refusal is
 * what writes the key.
 */
export function demoSpent(): boolean {
  try {
    return localStorage.getItem(SPENT_KEY) === "1";
  } catch {
    return false;
  }
}
