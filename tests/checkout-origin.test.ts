/**
 * After paying, one link back to the page the buyer pressed Buy on.
 *
 * Inside Instagram's browser the buy button replaces the page, and the receipt
 * brings the buyer to `/?upgraded=1`, where the home said "You're on Pro" and
 * nothing about getting back to /solve's wall, the tutor, /upload or the pack
 * they were buying for. lib/checkout-origin.ts keeps the press's page; this
 * holds what it keeps, what it refuses, and that the button writes it on every
 * branch and the home draws it only under the paid-from-checkout line.
 */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  CHECKOUT_ORIGIN_KEY,
  CHECKOUT_ORIGIN_TTL_MS,
  decodeCheckoutOrigin,
  encodeCheckoutOrigin,
  forgetCheckoutOrigin,
  peekCheckoutOrigin,
  rememberCheckoutOrigin,
  resumablePath,
} from "../lib/checkout-origin";
import { scopedKey } from "../lib/user-scope";
import en from "../lib/i18n/dictionaries/en";

const ROOT = join(import.meta.dirname, "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
const BUTTON = read("components/CheckoutLink.tsx");
const HOME = read("app/signed-in-home.tsx");

const NOW = 1_790_000_000_000;
const ALICE = "11111111-1111-1111-1111-111111111111";
const BOB = "22222222-2222-2222-2222-222222222222";

/** A localStorage for node, and one that throws like a webview that refuses storage. */
class MemoryStorage {
  data = new Map<string, string>();
  getItem(k: string) { return this.data.has(k) ? this.data.get(k)! : null; }
  setItem(k: string, v: string) { this.data.set(k, String(v)); }
  removeItem(k: string) { this.data.delete(k); }
}
const g = globalThis as unknown as { localStorage: unknown };
let store: MemoryStorage;
beforeEach(() => {
  store = new MemoryStorage();
  g.localStorage = store;
});

// ── what is kept ─────────────────────────────────────────────────────────

test("a press on a feature page comes back out, query and all", () => {
  for (const path of ["/solve", "/upload?mode=pdf", "/pack/12?tab=quiz", "/podcast", "/tutor/7"]) {
    rememberCheckoutOrigin(ALICE, path, NOW);
    assert.equal(peekCheckoutOrigin(ALICE, NOW + 60_000), path, path);
  }
});

test("localStorage, not sessionStorage: the receipt's button may open a new tab", () => {
  rememberCheckoutOrigin(ALICE, "/solve", NOW);
  assert.equal(store.getItem(scopedKey(CHECKOUT_ORIGIN_KEY, ALICE)!), `${NOW} /solve`);
});

test("peeking does not consume it; forgetting does", () => {
  rememberCheckoutOrigin(ALICE, "/solve", NOW);
  assert.equal(peekCheckoutOrigin(ALICE, NOW), "/solve");
  assert.equal(peekCheckoutOrigin(ALICE, NOW), "/solve", "a second read (StrictMode) gets the same answer");
  forgetCheckoutOrigin(ALICE);
  assert.equal(peekCheckoutOrigin(ALICE, NOW), null);
  assert.equal(store.getItem(scopedKey(CHECKOUT_ORIGIN_KEY, ALICE)!), null);
});

test("one account's press is not another's way back", () => {
  rememberCheckoutOrigin(ALICE, "/pack/12", NOW);
  assert.equal(peekCheckoutOrigin(BOB, NOW), null);
  forgetCheckoutOrigin(BOB);
  assert.equal(peekCheckoutOrigin(ALICE, NOW), "/pack/12", "Bob's arrival leaves Alice's record alone");
  // No account, no record: nothing is written or read under a bare key.
  rememberCheckoutOrigin(null, "/solve", NOW);
  assert.equal(store.getItem(CHECKOUT_ORIGIN_KEY), null);
  assert.equal(peekCheckoutOrigin(undefined, NOW), null);
});

// ── what is refused ──────────────────────────────────────────────────────

test("nothing off this origin, however it is spelled", () => {
  for (const bad of ["//evil.com/x", "/\\evil.com", "https://evil.com/solve", "javascript:alert(1)", "solve", "/\tsolve", ""]) {
    assert.equal(resumablePath(bad), null, JSON.stringify(bad));
    assert.equal(encodeCheckoutOrigin(bad, NOW), null, JSON.stringify(bad));
  }
});

test("not the home, the sign-in screen or the price list — nothing to resume there", () => {
  for (const bad of ["/", "/?upgraded=1", "/?lang=si", "/#pricing", "/auth", "/auth?redirect=/solve", "/upgrade", "/upgrade?plan=max", "/upgrade/"]) {
    assert.equal(resumablePath(bad), null, bad);
  }
  // A segment, not a prefix.
  assert.equal(resumablePath("/authors"), "/authors");
  assert.equal(resumablePath("/upgrades-faq"), "/upgrades-faq");
});

test("a press on one of those clears an older record instead of leaving it", () => {
  rememberCheckoutOrigin(ALICE, "/solve", NOW);
  rememberCheckoutOrigin(ALICE, "/upgrade?plan=pro", NOW + 1000);
  assert.equal(peekCheckoutOrigin(ALICE, NOW + 2000), null);
});

test("stale after two hours, and not from a clock far in the future", () => {
  rememberCheckoutOrigin(ALICE, "/solve", NOW);
  assert.equal(peekCheckoutOrigin(ALICE, NOW + CHECKOUT_ORIGIN_TTL_MS), "/solve");
  assert.equal(peekCheckoutOrigin(ALICE, NOW + CHECKOUT_ORIGIN_TTL_MS + 1), null);
  assert.equal(peekCheckoutOrigin(ALICE, NOW - 30_000), "/solve", "a little skew is the same press");
  assert.equal(peekCheckoutOrigin(ALICE, NOW - 10 * 60_000), null);
});

test("garbage in storage reads as nothing", () => {
  for (const raw of ["", "/solve", "abc /solve", `${NOW}`, `${NOW}/solve`, ` ${NOW} /solve`, `-5 /solve`, `1e12 /solve`, `${NOW} //evil.com`, `${NOW} /`, "9".repeat(30) + " /solve"]) {
    assert.equal(decodeCheckoutOrigin(raw, NOW), null, JSON.stringify(raw));
  }
});

test("never throws when storage does", () => {
  g.localStorage = {
    getItem() { throw new Error("SecurityError"); },
    setItem() { throw new Error("QuotaExceededError"); },
    removeItem() { throw new Error("SecurityError"); },
  };
  assert.doesNotThrow(() => rememberCheckoutOrigin(ALICE, "/solve", NOW));
  assert.equal(peekCheckoutOrigin(ALICE, NOW), null);
  assert.doesNotThrow(() => forgetCheckoutOrigin(ALICE));
  delete (globalThis as { localStorage?: unknown }).localStorage;
  assert.doesNotThrow(() => rememberCheckoutOrigin(ALICE, "/solve", NOW));
  assert.equal(peekCheckoutOrigin(ALICE, NOW), null);
});

// ── the button writes it on every press ──────────────────────────────────

test("every press that marks a checkout also remembers where it came from", () => {
  // Two press paths: `go()` (no id yet, resolves the session) and `press`
  // (both anchor branches, same tab in a webview and a new tab elsewhere).
  const marks = BUTTON.split("markUpgradeStarted();").length - 1;
  assert.equal(marks, 2, "the press paths moved; follow them");
  const remembers = BUTTON.match(/markUpgradeStarted\(\);\s*recordCheckout\([^;]*\);\s*rememberCheckoutOrigin\((?:userId|user\.id), hereNow\(\)\);/g) ?? [];
  assert.equal(remembers.length, marks);
  // Both anchors take `press`.
  assert.equal((BUTTON.match(/onClick=\{press\}/g) ?? []).length, 2);
});

// ── the home draws it only under the paid line ───────────────────────────

test("the link sits inside the paid-from-checkout line and nowhere else", () => {
  assert.equal(HOME.split('t("home.backToWhereYouWere")').length - 1, 1);
  const m = HOME.match(
    /\{fromCheckout && isPlan\(plan\) && planRank\(plan\) > planRank\("free"\) && \(\s*<p role="status"[\s\S]*?<\/p>\s*\)\}/,
  );
  assert.ok(m, "the paid line is where it was");
  assert.match(m![0], /\{checkoutOrigin && \(\s*<span[^>]*>\s*<Link href=\{checkoutOrigin\}\s+className="btn-glow[^"]*min-h-\[44px\][^"]*">\s*\{t\("home\.backToWhereYouWere"\)\}/);
});

test("the home reads the record only on a checkout arrival, and forgets it only once paid", () => {
  assert.match(HOME, /useState\(\(\) => \(fromCheckout \? peekCheckoutOrigin\(userId\) : null\)\)/);
  assert.match(HOME, /const paidFromCheckout = fromCheckout && isPlan\(plan\) && planRank\(plan\) > planRank\("free"\);/);
  assert.match(HOME, /if \(paidFromCheckout && checkoutOrigin\) forgetCheckoutOrigin\(userId\);/);
  assert.equal(HOME.split("forgetCheckoutOrigin(userId)").length - 1, 1);
});

test("the words exist", () => {
  assert.equal(en.home.backToWhereYouWere, "Back to where you were");
});
