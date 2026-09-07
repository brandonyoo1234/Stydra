/**
 * What a stranger's browser paints before any of this app's JavaScript runs.
 *
 * A client page that calls `useSearchParams` suspends, and Next stops the
 * static prerender at the nearest boundary and ships whatever that boundary's
 * fallback renders. Four pages here wrote `<Suspense>` with no fallback, so
 * for four routes the answer was: nothing.
 *
 * On three of them that was reasoned and right — /upload, /voice-tutor and
 * /onboarding sit behind the sign-in gate, so the only person who could read
 * their pre-hydration HTML is one who is about to be bounced to /auth. The
 * fourth was /auth itself, and the same argument inverts: /auth *is* the gate,
 * a stranger is the only person who ever arrives there cold, and it served a
 * body containing the skip link and nothing else. Production said so —
 * `curl https://stydra.xyz/auth` returned 24 KB whose entire visible text was
 * "Sign in · Stydra Skip to content", followed by 300-odd KB of script.
 *
 * That page is where every "Get started" in the app lands, and where /try's
 * "Save my pack" lands — the tap a paid click is bought for. Several seconds
 * of white, with no wordmark and no sign the tap registered, immediately after
 * being shown six real flashcards, reads as a product that broke.
 *
 * So the rule is not "every Suspense needs a fallback". It is the distinction
 * the /upload comment already drew, made into something that holds: a boundary
 * may render nothing only where nobody signed-out can see it. `needsSession`
 * is the same list the gate itself uses, so a page that stops being protected
 * fails here rather than quietly going blank for strangers.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { needsSession } from "../lib/protected-routes";
import { sources, src, tag } from "./source-scan";

/** `app/auth/page.tsx` → `/auth`, by the same rules routesOnDisk walks. */
function routeOf(rel: string): string {
  const parts = rel
    .replace(/^app\//, "")
    .replace(/\/page\.tsx$/, "")
    .split("/")
    .filter((p) => p && !p.startsWith("("));
  return "/" + parts.join("/");
}

/** Every `<Suspense …>` opening tag in the app, as [route, file, tag]. */
function boundaries(): [string, string, string][] {
  const out: [string, string, string][] = [];
  for (const [rel, source] of sources()) {
    if (!rel.startsWith("app/") || !rel.endsWith("/page.tsx")) continue;
    for (const m of source.matchAll(/<Suspense\b/g)) {
      out.push([routeOf(rel), rel, tag(source, m.index)]);
    }
  }
  return out;
}

test("a page a signed-out stranger can open never prerenders to nothing", () => {
  const found = boundaries();
  assert.ok(found.length >= 4, `expected the known Suspense boundaries, saw ${found.length}`);

  for (const [route, rel, opening] of found) {
    if (needsSession(route)) continue;
    assert.match(
      opening,
      /\bfallback=/,
      `${rel} wraps ${route} in a Suspense with no fallback, and ${route} is reachable ` +
        `signed out — so its prerendered HTML is a blank page shown to a stranger`,
    );
  }
});

test("the routes that may render nothing are the ones behind the gate", () => {
  // Not an allowlist. The exemption is spelled as the gate's own list, so a
  // page that stops being protected loses the exemption in the same commit.
  const bare = boundaries().filter(([, , opening]) => !/\bfallback=/.test(opening));
  for (const [route, rel] of bare) {
    assert.ok(
      needsSession(route),
      `${rel} leaves its boundary empty, but ${route} is not in PROTECTED_ROUTES`,
    );
  }
});

test("/auth's fallback is the same page as /auth", () => {
  // A fallback that is a *different* layout from the thing replacing it trades
  // a blank screen for a flash of the wrong one. Both sides render AuthChrome,
  // which is why AuthChrome was extracted rather than copied.
  const page = src("app/auth/page.tsx");
  assert.match(page, /function AuthChrome\(/, "the shared frame is gone");
  assert.match(
    page,
    /function AuthLoading\(\)[\s\S]{0,400}?<AuthChrome>/,
    "the fallback stopped rendering the page's own frame",
  );
  assert.match(
    page,
    /function AuthForm\(\)[\s\S]*?\n    <AuthChrome>/,
    "the form stopped rendering the frame its fallback imitates",
  );
  assert.match(
    page,
    /fallback=\{<AuthLoading \/>\}/,
    "the boundary stopped using it",
  );
});

test("both fallbacks say a page is loading, in the reader's language", () => {
  // The wordmark alone is a page that stopped. `role="status"` is what makes a
  // screen reader announce it rather than leaving the same silence in audio.
  for (const rel of ["app/auth/page.tsx", "app/onboarding/page.tsx"]) {
    const loading = /function (?:Auth|Onboarding)Loading\(\)[\s\S]*?\n}/.exec(src(rel));
    assert.ok(loading, `${rel} has no fallback component any more`);
    assert.match(loading[0], /role="status"/, `${rel}'s fallback is not announced`);
    assert.match(loading[0], /\{t\("common\.loading"\)\}/, `${rel}'s fallback stopped being translated`);
  }
});
