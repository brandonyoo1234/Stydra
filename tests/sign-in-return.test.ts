/**
 * A screen that finds the session gone has to remember where the reader was.
 *
 * tests/auth-return.test.ts asks this about links, on the modules a signed-out
 * reader can reach. That is the right question for a sign-up button on the
 * landing page, and it cannot see the case here at all: the screens where a
 * session lapses *while you are using it* are, by definition, screens you were
 * already signed in to, so the reachability walk behind that guard never labels
 * them public and never reads a line of them.
 *
 * Four had gone wrong in that blind spot, all with the same shape — an effect
 * or a handler that reads `getUser()`, gets nothing back, and does
 * `router.replace("/auth")`. The gate in app/loading-wrapper.tsx does not catch
 * this: it asks `getSession()`, which reads storage, so a refresh token that
 * expired or was revoked mid-visit leaves the screen mounted and the page's own
 * guard is the one that fires. Signing back in then landed on the dashboard.
 *
 * On /settings and /voice-tutor that costs a screen. On /onboarding it cost the
 * pack: that page's entire query string is `?next=` pointing at what /claim
 * just saved, so a student who signed up to keep a pack, and whose token
 * lapsed on the username form, signed back in and was shown a dashboard — the
 * pack safe in the database and nowhere in front of them.
 *
 * So the rule is about navigations rather than links, and it reads every module
 * rather than the public ones. `signInHref` in lib/safe-path.ts builds the
 * string; what this file checks is that nothing navigates to /auth without it
 * or an explicit destination of its own.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { hereNow, signInHref } from "../lib/safe-path";
import { sources, publicModules, closeParen } from "./source-scan";
import { withoutComments } from "./strip-comments";

// ── the builder ─────────────────────────────────────────────────────────────

test("the sign-in link carries where the reader was", () => {
  assert.equal(signInHref("/settings"), "/auth?redirect=%2Fsettings");
  // The query is half the destination, and encoding is what keeps it from
  // being read as /auth's own second parameter.
  assert.equal(
    signInHref("/onboarding?next=%2Fpack%2F12"),
    "/auth?redirect=%2Fonboarding%3Fnext%3D%252Fpack%252F12",
  );
  assert.equal(new URLSearchParams(signInHref("/upload?mode=pdf").slice("/auth?".length)).get("redirect"),
    "/upload?mode=pdf", "the destination doesn't survive a round trip through the query");
});

test("a destination it would have had to repair is dropped, not repaired", () => {
  // Same rule as safeInternalPath, which is where the reasoning is. Nothing
  // hands this an attacker's string today; the point is that a bare /auth is a
  // working link and a guessed-at destination is not worth honouring.
  for (const bad of ["//evil.com", "/\\evil.com", "https://evil.com", "", "dashboard"]) {
    assert.equal(signInHref(bad), "/auth", `${JSON.stringify(bad)} came back as a destination`);
  }
});

test("where the reader is includes what they asked for", () => {
  const g = globalThis as { window?: unknown };
  const had = "window" in g;
  const before = g.window;
  try {
    g.window = { location: { pathname: "/pack/12", search: "?tab=quiz" } };
    // Not just the path: `?tab=quiz` is which screen, and coming back to the
    // pack on the wrong tab is the app quietly forgetting what was asked.
    assert.equal(hereNow(), "/pack/12?tab=quiz");
    g.window = { location: { pathname: "/settings", search: "" } };
    assert.equal(hereNow(), "/settings");
  } finally {
    if (had) g.window = before; else delete g.window;
  }
});

// ── the sweep ───────────────────────────────────────────────────────────────

type Nav = { rel: string; dest: string };

/**
 * Every place the app sends the browser somewhere itself, with the destination
 * as written.
 *
 * Navigations, not links: a `<Link href>` is the other guard's subject, and the
 * bug this file exists for never wore an href. The three verbs are the three
 * the app uses — `router.push`, `router.replace`, and the `window.location`
 * assignment that CheckoutLink needs because it is leaving for a payment page.
 */
function navigations(): Nav[] {
  const out: Nav[] = [];
  for (const [rel, code] of sources()) {
    const bare = withoutComments(code);
    for (const m of bare.matchAll(/router\.(?:push|replace)\(|window\.location\.href\s*=/g)) {
      const after = m.index + m[0].length;
      const dest = m[0].endsWith("(")
        ? bare.slice(after, closeParen(bare, after - 1))
        : bare.slice(after).split(";")[0];
      out.push({ rel, dest: dest.trim() });
    }
  }
  return out;
}

/** The ones headed for the sign-in form, however the string was built. */
const toSignIn = () => navigations().filter((n) => /["'`]\/auth\b/.test(n.dest) || /\bsignInHref\(/.test(n.dest));

test("nothing sends a reader to sign in and forgets where they were", () => {
  const bare = toSignIn()
    .filter((n) => !/\bsignInHref\(/.test(n.dest))
    .filter((n) => !/["'`]\/auth\?redirect=/.test(n.dest))
    .map((n) => `${n.rel} -> ${n.dest}`);
  assert.deepEqual(
    bare, [],
    "these drop the screen the reader was on; a destination has to be carried or written out",
  );
});

test("the four that used to are the four that now go through the builder", () => {
  const built = new Set(toSignIn().filter((n) => /\bsignInHref\(/.test(n.dest)).map((n) => n.rel));
  for (const rel of [
    "app/settings/page.tsx",
    "app/voice-tutor/page.tsx",
    "app/onboarding/page.tsx",
    // The two that were already right, and are the reason the builder is worth
    // having: the string was being written out by hand in three places.
    "app/loading-wrapper.tsx",
    "components/CheckoutLink.tsx",
  ]) {
    assert.ok(built.has(rel), `${rel} builds its own sign-in URL again`);
  }
  // /onboarding has two — the load effect and the save handler — and the save
  // handler is the one a student reaches with a username already typed.
  const onboarding = toSignIn().filter((n) => n.rel === "app/onboarding/page.tsx");
  assert.equal(onboarding.length, 2, "one of onboarding's two session guards stopped navigating");
});

test("the sweep actually finds them", () => {
  // Without this the rule passes loudest when it is broken: a scan that matches
  // nothing declares every screen in the app clean.
  const navs = navigations();
  // 27 when this was written, 26 since /profile and /settings stopped writing
  // their own post-sign-out redirect and lib/sign-out.ts started doing it for
  // all three buttons, 25 since /invite's signed-out join became a link the
  // reader presses instead of a push the app decides. A floor is not a count:
  // it is here so a scan that has stopped resolving can't pass by matching
  // nothing, and moving it down for a consolidation — or for a navigation that
  // turned back into words on screen — is the one legitimate reason to touch it.
  assert.ok(navs.length >= 25, `only ${navs.length} navigations found — the scan stopped resolving`);
  // Nine on the day this was written: the gate, CheckoutLink, /settings,
  // /voice-tutor, /onboarding twice, /claim's four-second fallback, and
  // /invite's two. Eight since 2026-09-18: /invite's signed-out push is a link
  // the reader presses now, because the app was deciding on its own that an
  // invited stranger wants the sign-up form (tests/auth-label-matches-intent).
  // A navigation becoming a word on screen is the one legitimate reason this
  // number goes down. A floor otherwise, so adding a screen only raises it.
  assert.ok(toSignIn().length >= 8, `only ${toSignIn().length} sign-in navigations found`);
  // Named, because a scan that lost the file this rule was written for would
  // still pass on totals alone.
  const files = new Set(toSignIn().map((n) => n.rel));
  assert.ok(files.has("app/claim/page.tsx"), "the claim fallback is missing from the scan");
});

test("the guard that already asked this could never have seen them", () => {
  // Not trivia: it is the whole reason this file exists rather than three more
  // entries in the other one. If these ever do become public modules, the two
  // rules overlap and this one can go.
  const seen = publicModules();
  for (const rel of ["app/settings/page.tsx", "app/voice-tutor/page.tsx", "app/onboarding/page.tsx"]) {
    assert.ok(!seen.has(rel), `${rel} is public now — tests/auth-return.test.ts covers it, so drop it from here`);
  }
});
