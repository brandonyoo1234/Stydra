/**
 * A signed-out launch from the home-screen icon opens sign-in, not the pitch.
 *
 * `public/manifest.json` starts the installed app at "/", and "/" signed out is
 * the marketing page. An iPhone gives a home-screen app its own storage, so the
 * first launch after Add to Home Screen — the step that unlocks push there — is
 * always signed out: the student who just installed the app was shown the sales
 * page for it, "Start free" loudest and the way into their account a header
 * link. These hold the three parts of the fix: the predicate, the stylesheet
 * rule that keeps the pitch unpainted before React runs, and the homepage
 * actually consulting both.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  STANDALONE_QUERY,
  STANDALONE_SIGNED_OUT_HOLD_CSS,
  isStandalone,
  launchesToSignIn,
  standaloneOnServer,
  subscribeStandalone,
} from "../lib/standalone";
import { loginPath } from "../lib/auth-intent";
import { withoutComments } from "./strip-comments";

const root = join(import.meta.dirname, "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");

/** A browser whose only true media query is `matching`. */
const media = (matching: string | null) => (query: string) => ({ matches: query === matching });

test("the display mode the manifest asks for is the one the query names", () => {
  const manifest = JSON.parse(read("public/manifest.json")) as { display: string; start_url: string };
  assert.equal(STANDALONE_QUERY, `(display-mode: ${manifest.display})`);
  // The rule is about "/" because that is where the icon opens.
  assert.equal(new URL(manifest.start_url, "https://stydra.xyz").pathname, "/");
});

test("an installed app on Android or desktop answers through the media query", () => {
  assert.equal(isStandalone({ matchMedia: media(STANDALONE_QUERY), navigator: {} }), true);
});

test("an iPhone home-screen app answers through navigator.standalone alone", () => {
  assert.equal(isStandalone({ matchMedia: media(null), navigator: { standalone: true } }), true);
  // …including one with no matchMedia to ask at all.
  assert.equal(isStandalone({ navigator: { standalone: true } }), true);
});

test("a browser tab is not the app", () => {
  assert.equal(isStandalone({ matchMedia: media(null), navigator: {} }), false);
  assert.equal(isStandalone({ matchMedia: media(null), navigator: { standalone: false } }), false);
  // Some other display mode being true is not this one.
  assert.equal(isStandalone({ matchMedia: media("(display-mode: browser)"), navigator: {} }), false);
  assert.equal(isStandalone({}), false);
});

test("there is no icon on the server", () => {
  assert.equal(typeof window, "undefined");
  assert.equal(isStandalone(), false);
  assert.equal(isStandalone(null), false);
  assert.equal(standaloneOnServer(), false);
  // Subscribing without a window is a no-op that still hands back an unsubscribe.
  assert.doesNotThrow(() => subscribeStandalone(() => {})());
});

test("a matchMedia that throws reads as a tab, not as an exception", () => {
  const broken = () => {
    throw new Error("no media");
  };
  assert.equal(isStandalone({ matchMedia: broken, navigator: {} }), false);
});

test("only a settled nobody, in the app, is sent to sign in", () => {
  assert.equal(launchesToSignIn(false, true), true);
  // Still asking: the address may be finishing a sign-in.
  assert.equal(launchesToSignIn(null, true), false);
  assert.equal(launchesToSignIn(true, true), false);
  // A browser tab is never sent anywhere, whatever the answer.
  for (const signedIn of [false, null, true]) assert.equal(launchesToSignIn(signedIn, false), false);
});

test("the pre-paint rule hides the pitch only for signed out, only in the app", () => {
  assert.equal(
    STANDALONE_SIGNED_OUT_HOLD_CSS,
    `@media (display-mode: standalone){html[data-auth="out"] [data-anon-home]{display:none}}`,
  );
  // The three names it leans on are the ones the rest of the app writes.
  assert.match(read("app/layout.tsx"), /setAttribute\("data-auth",__a\)/);
  assert.match(read("app/globals.css"), /html\[data-auth="in"\] \[data-anon-home\] \{ display: none; \}/);
});

/** Comments out, so a sentence about the fix can't stand in for it. */
const code = withoutComments(read("app/landing-page.tsx"));

test("the homepage reads the display mode the way a render may", () => {
  assert.match(
    code,
    /const standalone = useSyncExternalStore\(subscribeStandalone, isStandalone, standaloneOnServer\);/,
  );
});

test("a signed-out launch in the app is replaced by the sign-in page", () => {
  const effect = code.match(/useEffect\(\(\) => \{\s*if \(launchesToSignIn\(loggedIn, standalone\)\) router\.replace\(loginPath\(\)\);\s*\}, \[loggedIn, standalone, router\]\);/);
  assert.ok(effect, "the redirect effect is gone or no longer keyed on the standalone answer");
  // Log in, not sign up: the person holding the icon already has an account.
  assert.equal(loginPath(), "/auth");
});

test("the visit is counted before the launch leaves the page", () => {
  // `page_view` is where the launch tag on the manifest's start_url is read,
  // and it reads the address — which the redirect replaces. Effects run in
  // source order, so the count has to be declared first.
  const count = code.indexOf('useFunnelOnce("page_view", loggedIn === false');
  const leave = code.indexOf("router.replace(loginPath())");
  assert.ok(count > 0 && leave > 0);
  assert.ok(count < leave, "the redirect is declared before the page view that reads the launch tag");
});

test("the app never draws the pitch while it decides or leaves", () => {
  const hold = code.indexOf("if (standalone) {");
  const signedInHome = code.indexOf("if (loggedIn && user) {");
  const pitch = code.indexOf("data-anon-home\n");
  assert.ok(hold > 0, "no standalone hold in the render");
  assert.ok(signedInHome > 0 && signedInHome < hold, "the hold must not swallow the signed-in home");
  assert.ok(hold < pitch, "the hold comes after the marketing page it is meant to replace");
  // The hold is an empty frame: nothing in it to read as a page.
  const frame = code.slice(hold, pitch);
  assert.match(frame, /return <div className="min-h-screen" style=\{\{ background: S\.bg \}\} aria-busy="true" \/>;/);
});

test("the pre-paint rule ships with the page, hoisted out of its body", () => {
  // `href` + `precedence` is what makes React lift a <style> into <head>, so a
  // browser tab's <body> is the same markup it was.
  assert.match(
    code,
    /<style href="standalone-signed-out-hold" precedence="default">\s*\{STANDALONE_SIGNED_OUT_HOLD_CSS\}\s*<\/style>/,
  );
});
