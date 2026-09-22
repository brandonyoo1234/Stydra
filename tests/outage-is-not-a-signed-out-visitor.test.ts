/**
 * The page that told a paying student to sign up.
 *
 * `/` is two pages behind one URL. Which one renders turns on a single read —
 * `supabase.auth.getUser()` — and supabase-js does not throw when that read
 * fails. It answers `{ data: { user: null }, error }`, exactly the shape it
 * uses for a visitor who has no account. The page read only `data`, so a
 * dropped connection and a stranger were the same event: a returning student
 * on a train, in a lift, on school wifi got the sales pitch for the product
 * they already pay for, sign-up buttons and pricing table included.
 *
 * It spoiled the numbers too, quietly, and those numbers are what the
 * advertising is judged on. `useFunnelOnce("page_view", loggedIn === false)`
 * is the landing-page denominator — deliberately `=== false` and not `!`,
 * because "not yet known" is not a landing. An outage wrote `false`, so
 * returning students were counted as fresh arrivals and every rate measured
 * against that denominator came out low.
 *
 * `AuthSessionMissingError` is the ordinary case here and is not an outage;
 * `isSessionOutage` is what tells them apart. And the divergence is kept
 * narrow on purpose: a real outage *and* a token in this browser saying
 * somebody signed in here. A first-timer whose request failed still gets the
 * marketing page, because that is the right page for them and the one this
 * site buys traffic for.
 *
 * tests/session-outage.test.ts now scans this file — the guard used to sit in
 * a `useEffect` and the scan only read effects, so lifting the read into a
 * `useCallback` for the Retry button would have hidden it. That hole is closed
 * there. What is here is what is particular to this page: the third state, the
 * denominator, and the button.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src, block } from "./source-scan";
import { withoutComments } from "./strip-comments";

const PAGE = withoutComments(src("app/landing-page.tsx"));
const READ = (() => {
  const at = PAGE.indexOf("const readSession = useCallback(");
  assert.notEqual(at, -1, "the session read is gone or renamed");
  return block(PAGE, PAGE.indexOf("{", PAGE.indexOf("=>", at)));
})();

test("an unreadable session is not reported as a signed-out one", () => {
  // The whole defect in one line. `loggedIn` is the settled verdict — it picks
  // the page, it sets data-auth, it is the funnel denominator — and an outage
  // is the absence of a verdict. Writing `false` there is what handed a
  // returning student the marketing page.
  const at = READ.indexOf("isSessionOutage(");
  assert.notEqual(at, -1, "the read no longer tells an outage from an answer");
  const branch = block(READ, READ.indexOf("{", at));
  assert.doesNotMatch(branch, /setLoggedIn\(/, "an outage still settles the verdict it could not reach");
  assert.match(branch, /setOutage\(true\)/, "an outage is recognised and then not recorded");
  assert.match(branch, /console\.error\(/, "a caught outage with no log is a bug report with no evidence");
});

test("the marketing page is still the answer for someone with no token", () => {
  // The narrowness is the point. Bought traffic is strangers, and a stranger
  // whose auth request failed should see the page they were sold — not an
  // error screen about an account they do not have.
  const at = READ.indexOf("isSessionOutage(");
  const condition = READ.slice(at, READ.indexOf("{", at));
  assert.match(condition, /authHint\(\) === "in"/, "an outage now stops a first-time visitor too");
});

test("a read that never arrived is the same event as one that came back empty", () => {
  // Two channels, one thing happening to the person looking at the page:
  // `loadSupabase` can reject before there is an SDK to return an error, and
  // that used to be the one path that did set `loggedIn` false unconditionally.
  const at = READ.indexOf("catch");
  assert.notEqual(at, -1, "the thrown path is no longer caught");
  const arm = block(READ, READ.indexOf("{", at));
  assert.match(arm, /authHint\(\) === "in"/, "a thrown failure is settled without asking who it happened to");
  assert.match(arm, /setOutage\(true\)/, "a thrown failure cannot reach the outage screen");
});

test("the landing denominator still counts only landings", () => {
  // `=== false` rather than `!loggedIn`, and the difference is every visitor
  // whose auth has not settled yet. This is the line the outage was inflating,
  // and it is the number the ad spend is read against.
  assert.match(
    PAGE,
    /useFunnelOnce\("page_view", loggedIn === false/,
    "page_view is counted for a visit whose page was never decided",
  );
});

test("the outage screen offers the read again, not a dead end", () => {
  const at = PAGE.indexOf("if (outage)");
  assert.notEqual(at, -1, "the third state renders nothing");
  const screen = block(PAGE, PAGE.indexOf("{", at));
  assert.match(screen, /onRetry=\{\(\) => void readSession\(\)\}/,
    "Retry has to go back through the read that failed");
  // And the retry has to be able to leave the screen it is on: `readSession`
  // clears the flag before it starts, or a second failure looks like a button
  // that does nothing and a success never gets the chance to redraw.
  assert.match(READ.slice(0, READ.indexOf("try")), /setOutage\(false\)/,
    "a retry that leaves the banner up cannot show it failed twice");
});

test("the one screen with no navigation still says which product it is", () => {
  // It replaces both faces of the page, so it is the whole window. A bare
  // error with no mark on it, on the root URL, reads as the wrong site.
  const at = PAGE.indexOf("if (outage)");
  const screen = block(PAGE, PAGE.indexOf("{", at));
  assert.match(screen, /NavLogo/, "the outage screen is unbranded");
  assert.match(screen, /LoadFailed/, "the outage screen does not say what went wrong");
});
