/**
 * /auth's open-in-your-browser line is shown by the HTML, and only to the
 * visitors React would show it to.
 *
 * lib/webview-prepaint.ts has the why. What this pins: the stylesheet shows
 * the HTML's copy only with both marks on <html>; the script that writes the
 * second mark withholds it for every visit /auth leaves the line out of (a
 * `redirect`, a stashed pack, a dismissal, unreadable storage); the names it
 * reads are the ones the rest of the app writes; and BrowserHint goes from
 * the HTML's copy to its own verdict in one render, with the mark gone.
 * app/auth/page.tsx's server render carrying the marked line is in
 * tests/auth-prerender.test.ts, which already renders it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import {
  HINT_CLEAR_ATTR,
  HINT_PREPAINT_ATTR,
  HINT_PREPAINT_CSS,
  PENDING_PACK_KEY,
  REDIRECT_PARAM,
  WEBVIEW_MARK,
  hintPrepaintScript,
} from "../lib/webview-prepaint";
import { BROWSER_HINT_DISMISS_KEY } from "../lib/webview";
import { markWebview, prepaintScript } from "../lib/auth-prepaint";

const IG_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0.0.0.0";

// ── The stylesheet ─────────────────────────────────────────────────────────

/**
 * Whether the HTML's copy is displayed under these <html> attributes, by the
 * stylesheet's own rules: every rule whose selector ends at the mark, whose
 * `html[…]` attributes are all present, in source order — the later rule is
 * also the more specific one, so order and specificity agree.
 */
function shown(htmlAttrs: string[]): boolean {
  let display: string | null = null;
  for (const [, selector, value] of HINT_PREPAINT_CSS.matchAll(/([^{}]+)\{display:(\w+)\}/g)) {
    assert.ok(selector.trim().endsWith(`[${HINT_PREPAINT_ATTR}]`), `a rule that is not about the mark: ${selector}`);
    const html = /^html((?:\[[^\]]+\])+)\s/.exec(selector.trim());
    const needs = html ? [...html[1].matchAll(/\[([^\]]+)\]/g)].map((m) => m[1]) : [];
    if (needs.every((attr) => htmlAttrs.includes(attr))) display = value;
  }
  assert.ok(display, "no rule reaches the mark at all");
  return display !== "none";
}

test("the HTML's copy of the line shows only in Meta's browser, on a visit the script cleared", () => {
  assert.equal(shown([]), false, "shown in every browser");
  assert.equal(shown([WEBVIEW_MARK]), false, "shown on a visit the line is wrong for");
  assert.equal(shown([HINT_CLEAR_ATTR]), false, "shown outside Meta's browsers");
  assert.equal(shown([WEBVIEW_MARK, HINT_CLEAR_ATTR]), true, "never shown, so the line still waits for hydration");
});

test("the webview mark is the one lib/auth-prepaint.ts writes, from the page and after a client-side visit", () => {
  const set: string[] = [];
  const root = { setAttribute: (name: string) => void set.push(name), removeAttribute() {} };
  const doc = { documentElement: root, addEventListener() {} };
  new Function("window", "document", "navigator", "location", "URLSearchParams", prepaintScript())(
    {}, doc, { userAgent: IG_UA }, { search: "", hash: "" }, URLSearchParams,
  );
  assert.ok(set.includes(WEBVIEW_MARK), `the page's script marks ${set.join(", ")}, not ${WEBVIEW_MARK}`);
  set.length = 0;
  markWebview(IG_UA, root);
  assert.deepEqual(set, [WEBVIEW_MARK]);
});

// ── The script ─────────────────────────────────────────────────────────────

/** Run the script against a fake page, and say whether it cleared the line. */
function clears(search: string, stored: Record<string, string> = {}, storageThrows = false): boolean {
  const attrs = new Set<string>();
  const localStorage = {
    getItem(key: string) {
      if (storageThrows) throw new Error("SecurityError");
      return key in stored ? stored[key] : null;
    },
  };
  const document = { documentElement: { setAttribute: (name: string) => void attrs.add(name) } };
  new Function("location", "localStorage", "document", "URLSearchParams", hintPrepaintScript())(
    { search }, localStorage, document, URLSearchParams,
  );
  return attrs.has(HINT_CLEAR_ATTR);
}

test("an advert's signup visit is cleared for the line", () => {
  assert.equal(clears("?mode=signup"), true);
  assert.equal(clears("?mode=signup&utm_source=ig&lang=si"), true);
  assert.equal(clears(""), true);
});

test("a visit on its way anywhere is not: /claim's, and /try's PDF nudge to /upload with a stash", () => {
  assert.equal(clears("?mode=signup&redirect=/claim"), false);
  assert.equal(clears("?mode=signup&redirect=%2Fupload"), false);
  assert.equal(clears("?redirect="), false);
});

test("a browser holding a pack is not, whatever the pack looks like", () => {
  assert.equal(clears("?mode=signup", { [PENDING_PACK_KEY]: '{"flashcards":[]}' }), false);
  assert.equal(clears("?mode=signup", { [PENDING_PACK_KEY]: "not json" }), false);
  assert.equal(clears("?mode=signup", { [PENDING_PACK_KEY]: "" }), false);
});

test("a visitor who dismissed the line is not shown it again for a moment", () => {
  assert.equal(clears("?mode=signup", { [BROWSER_HINT_DISMISS_KEY]: "1" }), false);
});

test("storage that throws leaves the line to React", () => {
  assert.equal(clears("?mode=signup", {}, true), false);
});

test("the script asks the storage and the address the rest of the app writes", () => {
  // lib/pending-pack.ts keeps its key to itself; this is the copy's check.
  const pending = withoutComments(src("lib/pending-pack.ts"));
  assert.equal(/\bconst KEY = "([^"]+)";/.exec(pending)?.[1], PENDING_PACK_KEY, "the stash moved and the script would miss it");
  assert.match(pending, /export function readStashedPack\([\s\S]*?localStorage\.getItem\(KEY\)/, "/auth's stash reader stopped reading KEY");
  // /auth's destination, which `midClaim` is read from.
  assert.match(withoutComments(src("app/auth/page.tsx")), new RegExp(`searchParams\\.get\\(${JSON.stringify(REDIRECT_PARAM)}\\)`));
});

// ── The component and the page ─────────────────────────────────────────────

const HINT = withoutComments(src("components/BrowserHint.tsx"));
const AUTH = withoutComments(src("app/auth/page.tsx"));

test("BrowserHint draws the HTML's copy only before its effect, then decides as it always did", () => {
  assert.match(HINT, /const early = prepaint && !settled;\s*if \(!early\) \{\s*if \(!inApp \|\| dismissed\) return null;\s*\}/);
  // Settled in the same effect as the dismissal read, which runs in the same
  // flush as useInAppBrowser's — one render from the HTML's copy to the verdict.
  const effect = /useEffect\(\(\) => \{([\s\S]*?)\}, \[locale, ownDismissal\]\);/.exec(HINT)?.[1] ?? "";
  assert.match(effect, /setDismissed\(/);
  assert.match(effect, /setSettled\(true\);/);
  assert.equal(HINT.split("setSettled(").length, 2, "settled is set somewhere else too");
  // The mark and the rule that hides it exist only on the HTML's copy, on the
  // one strip element both renders share.
  assert.match(HINT, /\{\.\.\.\(early \? \{ \[HINT_PREPAINT_ATTR\]: "" \} : \{\}\)\}/);
  assert.match(HINT, /\{early && <style dangerouslySetInnerHTML=\{\{ __html: HINT_PREPAINT_CSS \}\} \/>\}/);
  assert.equal(HINT.split('role="region"').length, 2, "a second strip element would be a second paint");
});

test("/auth prepaints the line where it draws it, and clears the visit's mark when it goes", () => {
  assert.match(AUTH, /\{!midClaim && !holdsStash && <BrowserHint variant="line" prepaint \/>\}/);
  assert.match(AUTH, /\{hint === null && <script dangerouslySetInnerHTML=\{\{ __html: hintPrepaintScript\(\) \}\} \/>\}/);
  assert.match(AUTH, /useEffect\(\(\) => \(\) => document\.documentElement\.removeAttribute\(HINT_CLEAR_ATTR\), \[\]\);/);
});
