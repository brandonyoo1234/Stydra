/**
 * The homepage is hidden by a stylesheet, and only one thing un-hides it.
 *
 * globals.css hides the marketing shell whenever `data-auth` says "in", so that
 * attribute is not a hint about the page — it *is* the page, for the length of
 * a session check. It is written in exactly two places: an inline script in
 * app/layout.tsx that runs once per document, and app/landing-page.tsx.
 *
 * Which means every client-side navigation into "/" arrives with the attribute
 * still holding an answer from an earlier document. Sign in at /auth, land on
 * /dashboard, click the logo — that whole journey is one document, the one that
 * loaded signed out. The homepage that mounts there has to ask again rather
 * than inherit, in both directions: inheriting "out" shows a paying student the
 * sales page, and there is no version of this where a screen is allowed to
 * state what it does not know.
 *
 * The rule is checked against the stylesheet rather than against a filename, so
 * a second guarded element is covered the day it is added.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { authAttrFor } from "../lib/auth-hint";
import { src, sources, closeParen } from "./source-scan";
import { withoutComments, withoutCssComments } from "./strip-comments";

const TOKEN = "sb-abcdefghijklm-auth-token";

// ── What the attribute should say ────────────────────────────────

test("before the session check answers, the storage answers", () => {
  // The case the whole file is about. A student who signed in during this
  // document has a token in localStorage and no `getUser()` result yet; the
  // homepage they navigated to must hide its marketing shell on the strength of
  // the token, exactly as a hard load would have.
  assert.equal(authAttrFor(null, () => [TOKEN]), "in");
});

test("before the check answers, an empty storage still says signed out", () => {
  // The stranger's case, and the crawler's. Guessing "in" here would hide the
  // homepage from the visitor it was written for.
  assert.equal(authAttrFor(null, () => ["stydra-theme", "stydra-lang"]), "out");
});

test("the answer beats the guess, both ways", () => {
  // A revoked or expired token is still a token, so the guess says "in" long
  // after it stopped being true. Once the check has answered, the storage does
  // not get a say — otherwise a signed-out visitor holding stale keys gets a
  // homepage that never appears.
  assert.equal(authAttrFor(false, () => [TOKEN]), "out");
  assert.equal(authAttrFor(true, () => []), "in");
});

test("a storage that refuses to be read is signed out, not unknown", () => {
  // Private modes and enterprise policies throw on enumeration. The marketing
  // page is the right page for someone we cannot identify.
  assert.equal(authAttrFor(null, () => { throw new Error("denied"); }), "out");
});

// ── That the homepage actually uses it ───────────────────────────

/** The attributes globals.css hides while `data-auth` says someone is signed in. */
function guardedMarkers(): string[] {
  // A rule inside a commented-out block hides nothing, and would have this
  // whole file guarding an element the browser can already see.
  const css = withoutCssComments(src("app/globals.css"));
  const out = new Set<string>();
  for (const m of css.matchAll(/html\[data-auth=["'][^"']+["']\]\s*\[([a-z-]+)\]/g)) out.add(m[1]);
  return [...out];
}

test("something is hidden on this attribute at all", () => {
  // If the stylesheet stops keying on `data-auth`, every test below passes by
  // finding nothing to check. Fail loudly instead: the guard was removed, and
  // the questions it answers have to be asked somewhere else.
  assert.ok(guardedMarkers().length > 0, "no [data-auth] rule left in app/globals.css");
});

test("every screen hidden by the guard re-decides it on mount", () => {
  const markers = guardedMarkers();
  // The marker as a JSX attribute: whitespace before it, and after it either
  // the next attribute, a value, or the end of the tag.
  const rendered = (code: string) => markers.some((m) => new RegExp(`\\s${m}(\\s|=|/|>)`).test(code));
  let checked = 0;

  for (const [rel, raw] of sources()) {
    const code = withoutComments(raw);
    if (!rendered(code)) continue;
    checked++;
    const write = code.indexOf('setAttribute("data-auth"');
    assert.notEqual(write, -1, `${rel} is hidden by the auth guard and never writes the attribute`);

    // The effect that does the writing, brace-matched from the `useEffect(`
    // nearest above it — the region a stale-inheriting early return would sit in.
    const start = code.lastIndexOf("useEffect(", write);
    assert.notEqual(start, -1, `${rel} writes data-auth outside an effect`);
    const effect = code.slice(start, closeParen(code, code.indexOf("(", start)));
    assert.ok(effect.includes('setAttribute("data-auth"'), `${rel}: couldn't read the effect that writes it`);

    // No way out of the effect that skips the write. A `return` while the
    // session check is unresolved is precisely how the attribute came to hold
    // the previous document's answer.
    assert.ok(
      !/\breturn\b/.test(effect),
      `${rel} can leave data-auth unwritten, so a client-side navigation inherits an earlier page's answer`,
    );

    // And the unknown state has to go through the function tested above, rather
    // than being flattened to one of the two settled answers. The argument is
    // the state as it stands — a bare name — because every way of touching it on
    // the way in (`loggedIn ?? false`, `!!loggedIn`, `loggedIn === true`) spends
    // the third state before the one function that knows what to do with it can
    // see it, and each of those still reads as a call to the right function.
    assert.match(
      effect,
      /setAttribute\("data-auth",\s*authAttrFor\(\s*[A-Za-z_$][\w$]*\s*\)\s*\)/,
      `${rel} decides data-auth itself instead of handing authAttrFor the unsettled state, so "not yet known" is answered as if it were known`,
    );
  }

  // Every assertion above is inside the loop, so a marker nothing renders makes
  // the whole rule vacuous — and passes.
  assert.ok(checked > 0, `nothing in the tree renders any of ${markers.join(", ")}`);
});
