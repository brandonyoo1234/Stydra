/**
 * /try's "Open this in your browser" strip is drawn only while there is
 * nothing in this webview to lose.
 *
 * The strip opens the real browser, which shares no storage with Instagram's.
 * It already stood aside for a pack (lib/pending-pack.ts) and for an account.
 * But a paste is stashed in the same storage for signup (`draftStashed`;
 * lib/pending-notes.ts), and after a refusal (demo_day_global, demo_ip_used)
 * that draft is what the alert's "Create a free account" carries. On main the
 * strip stayed under the refusal: following it opened Safari with no draft
 * and the same refused IP. Measured in the browser too: after a 429 with a
 * stashed paste the region was still on the page.
 *
 * A source pin, because the condition is a JSX guard on a page this suite
 * cannot drive through a refusal.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const PAGE = readFileSync(join(__dirname, "..", "app/try/page.tsx"), "utf8");

/** The terms of the `{… && (` guard right around `<BrowserHint`'s wrapper. */
function hintGuard(): string[] {
  const uses = [...PAGE.matchAll(/<BrowserHint\b/g)];
  assert.equal(uses.length, 1, "/try draws the strip in more than one place; pin each");
  const m = /\{([^{}]*)&& \(\s*<div [^{}>]*>\s*$/.exec(PAGE.slice(0, uses[0].index));
  assert.ok(m, "the strip is not drawn straight under a {… && ( guard");
  return `${m[1]}&&`.split("&&").map((s) => s.trim()).filter(Boolean).sort();
}

test("the strip stands aside while a paste is stashed for signup", () => {
  assert.ok(hintGuard().includes("!draftStashed"), "a refused visitor's stashed paste would be left behind by the strip");
});

test("the strip still stands aside for a pack and for an account, and nothing else gates it", () => {
  const terms = hintGuard();
  // A fresh /try, nothing typed, still shows it: no term reads the demo's
  // state or the refusal itself.
  assert.deepEqual(terms, ["!accountId", "!draftStashed", "!hasPack"]);
});

test("draftStashed is the flag the refusal's signup link reads", () => {
  // The same state, not a second notion of "stashed": SpentCta and the alert
  // send the visitor to the draft signup on it.
  assert.match(PAGE, /const \[draftStashed, setDraftStashed\] = useState\(false\);/);
  assert.match(PAGE, /draftStashed \? DRAFT_SIGNUP : signupPath\(\)/);
});
