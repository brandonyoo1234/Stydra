/**
 * The pages a stranger lands on first do not start invisible.
 *
 * app/loading-wrapper.tsx opens with a splash: `.main-content` is rendered at
 * `opacity: 0` for 750ms, then crossfaded in over 400ms. Inside the app that is
 * a brand moment. On a page someone reached from a search result it is 1150ms
 * of a blank screen before the first word appears, and a browser does not count
 * an opacity-0 paint as a contentful one — so it moves FCP and LCP out by the
 * whole animation on exactly the pages where a first-time visitor decides
 * whether to stay.
 *
 * The wrapper knew that. It skipped the splash for a hand-written list of
 * public routes — and that list had six entries while nine more routes a
 * signed-out visitor can reach were missing from it, including all three
 * non-branded search landing pages. `/pdf-to-flashcards` exists for no reason
 * other than being the first thing a stranger from Google sees, and it opened
 * with its `<h1>` in the DOM at `opacity: 0`.
 *
 * Two lists that have to agree will stop agreeing. There is one now, in
 * lib/protected-routes.ts: the splash belongs to the routes that need a
 * session, because those are the routes belonging to someone already signed in.
 * These tests enumerate the routes from disk rather than restating them, so a
 * public page added tomorrow is covered without anyone remembering to come back
 * here.
 *
 * There is no DOM here, so the wiring is checked by reading it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { routesOnDisk, sources } from "./source-scan";
import { safeInternalPath, signInHref } from "../lib/safe-path";
import { uploadModeFrom } from "../lib/upload-mode";
import { PUBLIC_PAGES } from "../lib/public-pages";
import { LIBRARY_LISTED, LIBRARY_PATH } from "../lib/public-library";
import { PROTECTED_ROUTES, needsSession } from "../lib/protected-routes";
import { withoutComments } from "./strip-comments";
import { splashTimers } from "../lib/splash-timer";
import { DEFAULT_LOCALE, LOCALES, localeHomePath } from "../lib/i18n/config";

const ROOT = join(import.meta.dirname, "..");
const WRAPPER = "app/loading-wrapper.tsx";
const wrapper = readFileSync(join(ROOT, WRAPPER), "utf8");

/**
 * The wrapper's real decision, lifted out of the file and run.
 *
 * Restating the rule here instead would leave the tests below agreeing with a
 * copy of it — which is the failure mode that produced this bug in the first
 * place. `needsSession` is imported, so there is nothing to copy; what stays
 * compiled is `showsSplash`, because the claim being made about it is that it
 * consults that function and nothing else. A splash routed through anything
 * else — a second list, a negation, a new helper — either fails to extract or
 * throws when it is called.
 *
 * The type annotations are the only thing stripped; `new Function` parses JS.
 */
function compileSplash(): (p: string) => boolean {
  const m = wrapper.match(/function showsSplash\(pathname: string\) \{[\s\S]*?\n\}/);
  assert.ok(m, "showsSplash moved — the splash decision is no longer where these tests read it");
  const body = `${m[0].replaceAll(": string", "")}\nreturn showsSplash;`;
  return new Function("needsSession", body)(needsSession) as (p: string) => boolean;
}

const showsSplash = compileSplash();

// ── One list, not two ──────────────────────────────────────────────────────

test("the splash list and the sign-in list are the same list", () => {
  const code = withoutComments(wrapper);
  // The bug was a second, hand-written list of public routes. Its absence is
  // the fix; anything reintroducing one puts these pages back at opacity 0.
  assert.doesNotMatch(code, /isMarketingRoute/, "a second list of public routes is back");
  // The list itself is no longer in this file at all — tests/public-exits.test.ts
  // needed to read it too, and a third copy would have been the same mistake
  // wearing a test's hat.
  assert.doesNotMatch(code, /const PROTECTED_ROUTES\s*=/, "the wrapper has its own copy of the list again");
  assert.match(code, /import \{ needsSession \} from "@\/lib\/protected-routes";/);
  assert.match(code, /function showsSplash\(pathname: string\) \{\s*return needsSession\(pathname\);\s*\}/);
  assert.match(code, /const skipSplash = !showsSplash\(pathname\);/);
  // And nothing between the rule and the decision names a path of its own, so
  // the two checks above can't be satisfied by something that quietly consults
  // a different set of routes on the way past. It starts after `needsSession`,
  // whose own body is pinned character for character by the test below —
  // including the "/" it appends to match a route's children.
  //
  // Sliced, not file-wide: BottomNav further down compares `pathname` to its
  // own hrefs to draw the active tab, which is not route classification and is
  // none of this test's business.
  const decision = code.slice(
    code.indexOf("function showsSplash"),
    code.indexOf("const skipSplash = !showsSplash(pathname);"),
  );
  assert.notEqual(decision.length, 0, "the splash decision moved");
  assert.doesNotMatch(decision, /"\//, "a route is being matched by hand outside PROTECTED_ROUTES");
});

test("the matching rule covers a route's children", () => {
  // /pack is in the list and the route on disk is /pack/[id]; without the
  // prefix arm the study screen would be public.
  assert.match(
    withoutComments(readFileSync(join(ROOT, "lib/protected-routes.ts"), "utf8")),
    /PROTECTED_ROUTES\.some\(\(r\) => pathname === r \|\| pathname\.startsWith\(r \+ "\/"\)\)/,
  );
  assert.ok(needsSession("/pack/[id]"), "a child route escapes the gate");
  assert.ok(!needsSession("/packages"), "a route matches on a name prefix rather than a path segment");
});

// ── Nothing public opens on a blank screen ─────────────────────────────────

test("no page a stranger can land on starts invisible", () => {
  const routes = routesOnDisk();
  assert.ok(routes.length > 20, `only found ${routes.length} routes — the walk is wrong`);
  for (const route of routes) {
    // The implication the fix establishes: a page only opens on a blank screen
    // if it belongs to someone who is already signed in.
    if (!showsSplash(route)) continue;
    assert.ok(needsSession(route), `${route} costs 750ms of blank screen and is gated by nothing`);
  }
  // Named individually, because "all of them pass" is what the old six-entry
  // list also reported. These nine are the ones that were regressed.
  const wereBroken = [
    "/free-flashcard-maker",
    "/pdf-to-flashcards",
    "/youtube-to-notes",
    "/auth",
    "/claim",
    "/invite/[token]",
    "/reset-password",
    "/offline",
    "/feedback",
  ];
  for (const route of wereBroken) {
    assert.ok(routes.includes(route), `${route} is not a route any more — update this list`);
    assert.ok(!showsSplash(route), `${route} opens with 750ms of blank screen again`);
  }
});

test("every page we submit to Google opens immediately", () => {
  // The sharpest form of the same rule. A URL in the sitemap is one we asked to
  // be crawled and ranked, and LCP is a ranking input. Read from the list the
  // sitemap is built from rather than scraped back out of its source.
  assert.ok(PUBLIC_PAGES.length >= 8, `only ${PUBLIC_PAGES.length} public pages`);
  for (const { path } of PUBLIC_PAGES) {
    assert.ok(!showsSplash(path), `${path} is in the sitemap and starts at opacity 0`);
  }
});

test("every search landing page is in the sitemap it is checked against", () => {
  // The test above is only worth anything if these are in it, and this used to
  // name the three of them. Derived from disk instead, because the list grows:
  // a page whose whole reason to exist is being found by a stranger, left out
  // of the sitemap, is the one omission with no symptom — it renders, it works,
  // and nobody is ever sent to it.
  const paths = new Set(PUBLIC_PAGES.map((p) => p.path));
  const landing = sources()
    .filter(([rel, code]) => /^app\/[^/]+\/page\.tsx$/.test(rel) && code.includes("@/components/UseCasePage"))
    .map(([rel]) => `/${rel.slice("app/".length, -"/page.tsx".length)}`);
  assert.ok(landing.length >= 3, `only found ${landing.length} search landing pages — the scan is wrong`);
  for (const p of landing) {
    // /library is the one page here whose contents are a list that can be
    // empty, and an empty page in the sitemap is Search Console's soft 404. So
    // the rule for it is the same rule conditioned: submitted exactly when it
    // has something to list. lib/public-library.ts is why that list is empty.
    if (p === LIBRARY_PATH) {
      assert.equal(paths.has(p), LIBRARY_LISTED, `${p} is submitted iff it lists something`);
      continue;
    }
    assert.ok(paths.has(p), `${p} is not submitted for crawling`);
  }
});

// ── The cost being avoided is the cost the comments claim ──────────────────

test("the splash really is the content held at zero", () => {
  const code = withoutComments(wrapper);
  assert.match(code, /opacity: splash === "show" \? 0 : 1/, "the splash no longer hides the content");
  // Both timers pinned whole, one assertion each, and the one guard in front
  // of them: a page that started without the splash arms neither.
  //
  // The waits are lib/splash-timer.ts's now — 750ms from navigation, then the
  // 450ms fade — and tests/splash-timer.test.ts holds the arithmetic, and runs
  // the effect. What is pinned here is that the numbers the comments cite are
  // still those, and that a skipped splash never reaches a timer. The guard
  // asks what the first render said and not `skipSplash` as it is now: the
  // pathname moves under a splash that is still up (a signed-out /dashboard is
  // replaced onto /auth), and an exit that asked again there would never run.
  assert.match(code, /const \[startedBehindSplash\] = useState\(!skipSplash\);/);
  assert.match(
    code,
    /if \(!startedBehindSplash \|\| !wordsSettled\) return;\s*const \{ exitIn, doneIn \} = splashTimers\(sinceNavigation\(\)\);\s*const exitTimer = setTimeout\(\(\) => setSplash\("exit"\), exitIn\);\s*const doneTimer = setTimeout\(\(\) => setSplash\("done"\), doneIn\);/,
    "a skipped splash still arms a timer, or the timers left the helper's clock",
  );
  assert.equal(code.match(/setSplash\(/g)?.length, 2, "something else moves the splash, past the guard");
  assert.deepEqual(splashTimers(0), { exitIn: 750, doneIn: 1200 }, "the 750ms and 1200ms the comments cite moved");
  // Skipping starts at the end state rather than racing the timers.
  assert.match(code, /useState<"show" \| "exit" \| "done">\(skipSplash \? "done" : "show"\)/);
});

// ── The list can't rot in the other direction ──────────────────────────────

test("every protected route is a route that exists", () => {
  const routes = routesOnDisk();
  for (const r of PROTECTED_ROUTES) {
    assert.ok(
      routes.some((route) => route === r || route.startsWith(r + "/")),
      `PROTECTED_ROUTES names ${r}, which has no page — it now also decides the splash`,
    );
  }
});

test("every screen that isn't deliberately public is behind the gate", () => {
  // The one list now decides two things, so an entry dropped from it costs the
  // auth gate as well as the splash. Stated as the inverse — these are the
  // routes a signed-out visitor is *meant* to reach — because that way a new
  // page under app/ is gated by default and making it public is a deliberate
  // edit to this list rather than an omission from the other one.
  const PUBLIC = new Set([
    "/", // landing
    "/try", // the no-signup demo
    "/example", // the finished pack, which asks for nothing at all
    "/auth",
    "/claim", // where signing up from the demo lands
    "/reset-password",
    // Where "Open in Safari/Chrome" lands, in a browser with no session yet:
    // the one-time token in its fragment is what signs the student in there.
    "/continue",
    "/feedback",
    // The prices. Deliberate (live#5): the one page in the app that names an
    // amount with a button under it used to bounce every stranger to /auth.
    // Public to read, not public to crawl — its layout keeps `index: false`,
    // and the page Google is offered is still the table on /#pricing.
    "/upgrade",
    "/offline", // the service worker's fallback
    "/privacy",
    "/terms",
    "/free-flashcard-maker", // search intent
    "/pdf-to-flashcards",
    "/youtube-to-notes",
    "/powerpoint-to-flashcards",
    "/handwritten-notes-to-flashcards",
    "/vs/turbolearn", // the comparison pages
    "/vs/anki",
    "/vs/solvely",
    "/vs/quizlet",
    // The public shelf of curated packs. Public to read by definition — it is
    // a page for a stranger who has never heard of this product — and it never
    // shows anything a signed-out visitor could not already open.
    "/library",
    "/share/[share_id]", // a shared pack
    "/invite/[token]", // a friend's invite
    // The translated landing pages. Built from LOCALES rather than typed out:
    // this list is deliberately the inverse — gated by default — so a locale
    // added without its line here would be a page the auth gate bounces every
    // visitor off, and the page exists for visitors who have no account.
    ...LOCALES.filter((l) => l !== DEFAULT_LOCALE).map(localeHomePath),
  ]);
  for (const route of routesOnDisk()) {
    if (PUBLIC.has(route)) {
      assert.ok(!needsSession(route), `${route} is listed here as public but the gate bounces it`);
      continue;
    }
    assert.ok(needsSession(route), `${route} is reachable signed out and isn't in the public list`);
  }
  for (const route of PUBLIC) {
    assert.ok(routesOnDisk().includes(route), `${route} has no page — take it out of this list`);
  }
});

/**
 * The gate's own redirect rule, run rather than restated.
 *
 * It is three lines inside an effect, so there is nothing to import. Compiling
 * the source means a test that describes the rule wrongly fails, instead of
 * agreeing with itself. `window` is the only thing it reaches for.
 */
function compileGate(): (pathname: string, search: string) => string {
  const found = withoutComments(wrapper).match(
    /(?:const search[^\n]*\n\s*)?router\.replace\([^\n]*\);/,
  );
  assert.ok(found, "the signed-out gate no longer navigates — find where it went");
  const body = found[0].replace("router.replace(", "return (");
  // `signInHref` is handed in rather than stubbed: the gate builds the string
  // through it now, and a stub here would be this test agreeing with itself
  // about the one function whose job is the encoding these assertions check.
  const fn = new Function("pathname", "location", "signInHref", `const window = { location };\n${body}`);
  return (pathname, search) => fn(pathname, { search }, signInHref) as string;
}

const ORIGIN = "https://stydra.app";

test("the signed-out gate still sends them where they were going, with what they asked for", () => {
  const gate = compileGate();
  /** What /auth will make of the bounce — its own vetting, not a copy of it. */
  const honoured = (pathname: string, search: string) =>
    safeInternalPath(new URL(gate(pathname, search), ORIGIN).searchParams.get("redirect"));

  assert.equal(honoured("/dashboard", ""), "/dashboard");

  // usePathname drops the query — the docs give `/dashboard?v=2` as
  // `'/dashboard'`. For most of these routes the query is the whole request:
  // someone who opened /upload?mode=pdf from a bookmark, or came back to a
  // shared link after their session expired, signed in and landed on the
  // textarea. The page was right and the answer they gave was gone.
  const upload = honoured("/upload", "?mode=pdf");
  assert.equal(upload, "/upload?mode=pdf");
  assert.equal(uploadModeFrom(new URLSearchParams(upload!.split("?")[1]).get("mode")), "pdf");

  // Encoded whole, so the page's own query can't be read as /auth's. Unencoded,
  // `?tab=quiz` would arrive as a parameter of the sign-in page and the redirect
  // would truncate to /pack/9.
  const pack = new URL(gate("/pack/9", "?tab=quiz&card=3"), ORIGIN);
  assert.equal(pack.searchParams.get("tab"), null, "the page's query leaked into /auth's");
  assert.equal(pack.searchParams.get("redirect"), "/pack/9?tab=quiz&card=3");
});
