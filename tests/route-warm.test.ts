/**
 * The next screen's code is fetched before the press that opens it — and only
 * when that is worth a visitor's data.
 *
 * Measured on a local production build on Slow 4G, "Sign up" waited about
 * 1.5 s after the signup reply for /onboarding's payload and chunks, and
 * onboarding's sample-pack button waited about 72 KB of /pack/[id] code after
 * the pack was saved. lib/route-warm.ts fetches both ahead: /auth once the
 * address has something in it, onboarding once its form is working. These
 * tests pin the four things that make that safe rather than merely fast —
 * nothing before the visitor has typed, nothing with Save-Data on, each route
 * once however often the effect runs, and /pack/[id] fetched in full, because
 * a plain prefetch of a dynamic route fetches no code at all — and the two
 * call sites that decide the moment.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PACK_CODE_HREF,
  authWarmTargets,
  createWarmer,
  isPagePath,
  onboardingWarmTargets,
  saveDataOn,
  whenIdle,
  type Prefetcher,
} from "../lib/route-warm";
import { packIdFrom } from "../lib/pack-id";
import { closeParen, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

function fakeRouter() {
  const calls: [string, unknown][] = [];
  const router: Prefetcher = { prefetch: (href, options) => { calls.push([href, options]); } };
  return { router, calls };
}

const online = () => ({ connection: { saveData: false } });

test("/auth warms nothing until the address has something in it", () => {
  for (const intent of ["signup", "login"] as const) {
    for (const redirect of [null, "/upload", "/claim"]) {
      assert.deepEqual(authWarmTargets(intent, redirect, ""), [], `${intent} ${redirect} warmed on an empty field`);
      assert.deepEqual(authWarmTargets(intent, redirect, "   "), [], `${intent} ${redirect} warmed on whitespace`);
    }
  }
});

test("/auth warms where its button will send this visitor", () => {
  const hrefs = (...a: Parameters<typeof authWarmTargets>) => authWarmTargets(...a).map((t) => t.href);
  assert.deepEqual(hrefs("signup", null, "a"), ["/onboarding"]);
  // Onboarding forwards to the redirect after the username, so both.
  assert.deepEqual(hrefs("signup", "/upload", "a"), ["/onboarding?next=%2Fupload", "/upload"]);
  // /claim does its own onboarding; signup goes straight there.
  assert.deepEqual(hrefs("signup", "/claim", "a"), ["/claim"]);
  assert.deepEqual(hrefs("login", null, "a"), ["/dashboard"]);
  assert.deepEqual(hrefs("login", "/upload", "a"), ["/upload"]);
  assert.ok(authWarmTargets("signup", "/upload", "a").every((t) => !t.full), "a static route asked for the full payload");
});

/** Same-origin paths `safeInternalPath` lets through that are not pages. */
const NOT_PAGES = [
  "/api/generate", "/api/try", "/api", "/API/generate", "/_next/static/chunks/app.js", "/_next",
  "/robots.txt", "/sitemap.xml", "/icon.png",
  // Read as the server reads them: dot segments and escapes.
  "/upload/../api/generate", "/%61pi/generate", "/api%2Fgenerate", "/%2e%2e/api/x",
  // One the server can't read at all.
  "/upload%E0%A4%A",
];

test("a destination that is not a page is never fetched ahead", () => {
  // Measured on main: authWarmTargets("login", "/api/generate", "a") was
  // [{ href: "/api/generate" }], so typing an address on
  // /auth?redirect=/api/generate prefetched the route.
  const chrome = () => {};
  for (const redirect of NOT_PAGES) {
    assert.equal(isPagePath(redirect), false, `${redirect} passed for a page`);
    assert.deepEqual(authWarmTargets("login", redirect, "a"), [], `a log-in warmed ${redirect}`);
    const signup = authWarmTargets("signup", redirect, "a").map((t) => t.href);
    assert.deepEqual(signup, [`/onboarding?next=${encodeURIComponent(redirect)}`], `a signup warmed ${redirect}`);
    // Dropped, not fetched — and the tutor chrome still warmed, because the
    // screen the save forwards to is as likely as any to draw it.
    assert.deepEqual(onboardingWarmTargets(redirect, chrome), [{ chunk: "tutor-chrome", load: chrome }],
      `onboarding warmed ?next=${redirect}, or stopped warming the tutor for it`);
  }
  // Whatever builds the list, the warm itself fetches pages alone.
  const { router, calls } = fakeRouter();
  assert.deepEqual(createWarmer(online)(router, NOT_PAGES.map((href) => ({ href }))), []);
  assert.deepEqual(calls, [], "the router was asked to prefetch something that is not a page");
  // And nothing that is not a same-origin path at all.
  for (const away of ["https://evil.example/pack/1", "//evil.example", "/\\evil.example", "javascript:alert(1)", " /upload", ""]) {
    assert.equal(isPagePath(away), false, `${JSON.stringify(away)} passed for a page`);
  }
});

test("every page a press can go to still counts as one", () => {
  for (const page of ["/", "/onboarding", "/onboarding?next=%2Fapi%2Fx", "/claim", "/dashboard", "/upload",
    "/upload?draft=topic", "/pack/9", PACK_CODE_HREF, "/apiary", "/next-steps", "/pack/9#cards"]) {
    assert.equal(isPagePath(page), true, `${page} was refused`);
  }
  const { router, calls } = fakeRouter();
  createWarmer(online)(router, [{ href: "/upload" }, { href: PACK_CODE_HREF, full: true }]);
  assert.deepEqual(calls.map(([href]) => href), ["/upload", PACK_CODE_HREF]);
});

test("onboarding with a ?next= that is not a page fetches nothing for it and still loads the tutor chrome", () => {
  // On main this list was [] for every NOT_PAGES entry, so a bad parameter
  // left the tutor cold on the screen the save forwards to.
  for (const next of NOT_PAGES) {
    const { router, calls } = fakeRouter();
    let loads = 0;
    const targets = onboardingWarmTargets(next, () => { loads++; });
    // The list itself drops the page, not only the warmer that reads it: the
    // warmer's own isPagePath check would hide a list that still carried it.
    assert.deepEqual(targets.map((t) => ("href" in t ? t.href : t.chunk)), ["tutor-chrome"], `the list for ?next=${next}`);
    const warmed = createWarmer(online)(router, targets);
    assert.deepEqual(calls, [], `onboarding asked the router to prefetch for ?next=${next}`);
    assert.deepEqual(warmed, ["tutor-chrome"], `?next=${next}`);
    assert.equal(loads, 1, `the tutor chrome was not loaded for ?next=${next}`);
  }
});

test("onboarding warms the sample pack's code in full, /upload, and the tutor chrome every next screen draws", () => {
  const chrome = () => {};
  const tutor = { chunk: "tutor-chrome", load: chrome };
  assert.deepEqual(onboardingWarmTargets(null, chrome), [{ href: PACK_CODE_HREF, full: true }, { href: "/upload" }, tutor]);
  // With ?next= the save forwards there and step 2 never shows.
  assert.deepEqual(onboardingWarmTargets("/pack/9", chrome), [{ href: "/pack/9", full: true }, tutor]);
  assert.deepEqual(onboardingWarmTargets("/upload", chrome), [{ href: "/upload", full: false }, tutor]);
});

test("lazily imported code is fetched through its own loader, once, and never with Save-Data on", () => {
  const { router, calls } = fakeRouter();
  let loads = 0;
  const chrome = { chunk: "tutor-chrome", load: () => { loads++; } };
  const warm = createWarmer(online);
  assert.deepEqual(warm(router, [chrome]), ["tutor-chrome"]);
  assert.deepEqual(warm(router, [chrome]), []);
  assert.equal(loads, 1, "the loader ran more than once, or not at all");
  assert.equal(calls.length, 0, "the router was asked to prefetch a chunk name as if it were a page");

  let saverLoads = 0;
  createWarmer(() => ({ connection: { saveData: true } }))(router, [{ chunk: "tutor-chrome", load: () => { saverLoads++; } }]);
  assert.equal(saverLoads, 0, "a Save-Data visitor was sent the tutor's code before any screen drew it");
});

test("the id the pack code is fetched under is nobody's pack", () => {
  const id = PACK_CODE_HREF.match(/^\/pack\/([^/?#]+)$/)?.[1];
  assert.ok(id !== undefined, "PACK_CODE_HREF is not a /pack/[id] path");
  assert.equal(packIdFrom(id), null, "PACK_CODE_HREF names an id a real pack could have");
});

test("a full target is prefetched as a full route, a static one plainly", () => {
  const { router, calls } = fakeRouter();
  createWarmer(online)(router, [{ href: "/pack/0", full: true }, { href: "/upload" }]);
  assert.equal(calls.length, 2);
  assert.equal(calls[0][0], "/pack/0");
  assert.equal((calls[0][1] as { kind?: unknown } | undefined)?.kind, "full", "the dynamic route lost its full prefetch, which fetches none of its code");
  assert.deepEqual(calls[1], ["/upload", undefined]);
});

test("each route is warmed once, however often the effect runs", () => {
  const { router, calls } = fakeRouter();
  const warm = createWarmer(online);
  assert.deepEqual(warm(router, [{ href: "/onboarding" }]), ["/onboarding"]);
  for (let i = 0; i < 5; i++) assert.deepEqual(warm(router, [{ href: "/onboarding" }]), []);
  assert.deepEqual(warm(router, [{ href: "/onboarding" }, { href: "/upload" }]), ["/upload"]);
  assert.deepEqual(calls.map(([href]) => href), ["/onboarding", "/upload"]);
});

test("nothing is warmed with Save-Data on", () => {
  assert.equal(saveDataOn({ connection: { saveData: true } }), true);
  for (const nav of [undefined, null, {}, { connection: null }, { connection: {} }, { connection: { saveData: false } }]) {
    assert.equal(saveDataOn(nav), false, JSON.stringify(nav));
  }
  const { router, calls } = fakeRouter();
  const warm = createWarmer(() => ({ connection: { saveData: true } }));
  assert.deepEqual(warm(router, [{ href: "/onboarding" }, { href: PACK_CODE_HREF, full: true }]), []);
  assert.equal(calls.length, 0, "a Save-Data visitor was sent a page they had not opened");
});

test("a prefetch that throws costs the warm, not the page", () => {
  const warm = createWarmer(online);
  const router: Prefetcher = { prefetch: () => { throw new Error("router not ready"); } };
  assert.doesNotThrow(() => warm(router, [{ href: "/onboarding" }]));
});

test("whenIdle waits for idle time, and falls back to a timer where there is none", () => {
  const idle: (() => void)[] = [];
  const cancelled: number[] = [];
  let ran = 0;
  const cancel = whenIdle(() => { ran++; }, {
    requestIdleCallback: (cb) => { idle.push(cb); return 7; },
    cancelIdleCallback: (h) => { cancelled.push(h); },
    setTimeout: () => { throw new Error("used the timer with idle callbacks available"); },
    clearTimeout: () => {},
  });
  assert.equal(ran, 0, "ran before the idle callback");
  idle[0]();
  assert.equal(ran, 1);
  cancel();
  assert.deepEqual(cancelled, [7]);

  // Safari, which is Instagram's browser on an iPhone.
  const timers: [() => void, number][] = [];
  const cleared: number[] = [];
  const cancelTimer = whenIdle(() => { ran++; }, {
    setTimeout: (cb, ms) => { timers.push([cb, ms]); return 3; },
    clearTimeout: (h) => { cleared.push(h); },
  });
  assert.equal(ran, 1, "the fallback ran synchronously");
  assert.equal(timers.length, 1);
  cancelTimer();
  assert.deepEqual(cleared, [3]);
});

const AUTH = withoutComments(src("app/auth/page.tsx"));
const ONBOARDING = withoutComments(src("app/onboarding/page.tsx"));

test("/auth warms from one effect keyed on the address, behind the Supabase client", () => {
  assert.equal((AUTH.match(/\bwarmRoutes\(/g) ?? []).length, 1, "/auth warms from somewhere other than the one effect");
  assert.doesNotMatch(AUTH, /\brouter\.prefetch\(/, "/auth prefetches around lib/route-warm.ts, which is where Save-Data and once-only live");
  const call = AUTH.indexOf("warmRoutes(");
  const open = AUTH.lastIndexOf("useEffect(", call) + "useEffect".length;
  const effect = AUTH.slice(open, closeParen(AUTH, open));
  assert.match(effect, /authWarmTargets\(intent, redirect, email\)/, "the targets are no longer read from what was typed");
  assert.match(effect, /if \(targets\.length === 0\) return;/, "the effect fetches something before the address has input");
  assert.match(
    effect,
    /loadSupabase\(\)\.then\(\(\) => \{ if \(live\) warmRoutes\(router, targets\); \}/,
    "the warm no longer waits for the Supabase client the press needs first",
  );
  assert.match(effect, /\[email, intent, redirect, router\]\s*\)$/, "the effect doesn't run again when the address changes");
});

test("onboarding warms once its form is working, on idle", () => {
  assert.equal((ONBOARDING.match(/\bwarmRoutes\(/g) ?? []).length, 1, "onboarding warms from more than one place");
  assert.doesNotMatch(ONBOARDING, /\brouter\.prefetch\(/, "onboarding prefetches around lib/route-warm.ts");
  const warm = ONBOARDING.indexOf("whenIdle(() => warmRoutes(router, onboardingWarmTargets(next, loadTutorChrome)));");
  assert.ok(warm > 0, "the warm is no longer deferred to idle time");
  const account = ONBOARDING.indexOf("setUserId(user.id);");
  const named = ONBOARDING.indexOf("await freeNameFor(user);");
  assert.ok(account > 0 && named > 0);
  assert.ok(account < named && named < warm, "the warm runs before the account is known and its name suggested");
  const between = ONBOARDING.slice(named, warm);
  assert.doesNotMatch(between, /useEffect\(|\bfunction\b|\}\)\.catch\(/, "the warm left the effect that loads the account");
});

test("the tutor chrome is warmed through the very import its mount makes", () => {
  // Not merely the same specifier: an `import()` written inside `dynamic()`
  // is built into a chunk of its own, so a second `import()` of the same file
  // warmed a chunk the mount never asked for. One loader, used by both.
  const WRAPPER = withoutComments(src("app/loading-wrapper.tsx"));
  assert.equal((WRAPPER.match(/\bimport\("\.\/ai-tutor-chrome"\)/g) ?? []).length, 1, "the tutor chrome is imported from more than one place");
  // Its `.catch` (a failed download draws no tutor) is pinned in
  // tests/chunk-load-recovery.test.ts; what matters here is that it is the one
  // loader both callers go through.
  assert.match(WRAPPER, /function importTutorChrome\(\)[^\n]* \{\s*return import\("\.\/ai-tutor-chrome"\)/);
  assert.match(WRAPPER, /const AITutorChrome = dynamic\(importTutorChrome, \{ ssr: false \}\);/, "the mount no longer loads through the shared loader");
  const at = WRAPPER.indexOf("export function loadTutorChrome(): void {");
  assert.ok(at > 0, "app/loading-wrapper.tsx no longer exports the loader onboarding warms");
  const body = WRAPPER.slice(at, WRAPPER.indexOf("\n}", at));
  assert.ok(
    body.includes("importTutorChrome().catch(() => {});"),
    "the warm loads something other than what the mount loads, so it fetches chunks nobody asks for",
  );
  assert.match(ONBOARDING, /import \{ loadTutorChrome \} from "@\/app\/loading-wrapper";/);
});
