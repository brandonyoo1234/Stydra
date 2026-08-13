/**
 * Where a password that worked puts you.
 *
 * app/auth/page.tsx has three exits and they disagreed. The mount check — the
 * one for a visitor who was already signed in — sent people to `/dashboard`.
 * Signup went through `signupDestination`, which is `/onboarding`. And the
 * successful password login, the exit almost everybody leaves by, pushed
 * `redirect ?? "/"`.
 *
 * `/` is the marketing page, and on this navigation it is the marketing page
 * for real rather than for an instant. `router.push` is client-side: no new
 * document loads, so the `data-auth` hint app/layout.tsx stamps at request time
 * still holds the value it had when /auth was served — "out" — and the CSS that
 * hides the pitch from a signed-in reader never applies. app/landing-page.tsx
 * then renders the marketing page in earnest, because its own `loggedIn` starts
 * `null` and only settles after a dynamic import of the Supabase client and a
 * `getUser()` round trip. Hero, pricing, "Start free" — to a student who is
 * signed in, one second after typing their password.
 *
 * Every login link on the landing page is a bare `/auth` with no `?redirect=`,
 * so the default is not the edge case here. It is the path.
 *
 * The rule this file keeps is not "the login goes to /dashboard" — a fourth
 * exit could be added tomorrow with its own opinion. It is that the exits from
 * this page agree with each other, and that what they agree on is a page you
 * need a session to open. Landing a student who just proved they have one on a
 * page written for people who don't is the whole defect, in any spelling.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { needsSession, PROTECTED_ROUTES } from "../lib/protected-routes";
import { signupDestination } from "../lib/safe-path";

const AUTH = withoutComments(src("app/auth/page.tsx"));

/** Every `router.push|replace(redirect ?? "…")` default in the file. */
function fallbacks(source: string): string[] {
  return [...source.matchAll(/router\.(?:push|replace)\(\s*redirect \?\? "([^"]*)"\s*\)/g)]
    .map((m) => m[1]);
}

test("the page has more than one way out, so they can be compared at all", () => {
  // The parse is the test. A regex that matches nothing agrees with itself
  // perfectly, and would go on doing so with the defect back in place.
  const found = fallbacks(AUTH);
  assert.ok(
    found.length >= 2,
    `only ${found.length} \`redirect ?? "…"\` exits found — the parse below is measuring nothing`,
  );
});

test("the exits from a successful sign-in agree with one another", () => {
  // They differed by one word for a year: `/dashboard` on the check that runs
  // when the page loads, `/` on the branch that runs when the password is
  // accepted. Both are "you are signed in, go somewhere useful", and only one
  // of them was ever read by anybody, because the other only fires for a
  // visitor who was signed in before they arrived.
  const found = fallbacks(AUTH);
  assert.deepEqual(
    [...new Set(found)],
    [found[0]],
    "two exits from the same page send the same student to different places",
  );
});

test("what they agree on is behind the session gate", () => {
  // Derived from the gate, not written out again: a default that doesn't need
  // a session is a default that renders for signed-out readers, which is to
  // say a page whose whole job is to sell the product to someone who has
  // already bought it.
  // Every one of them, not the one they agree on: the agreement is checked
  // above, and a rule that leans on another rule having run is a rule that
  // stops applying the day someone splits the two tests up.
  for (const dest of fallbacks(AUTH)) {
    assert.ok(
      needsSession(dest),
      `a sign-in lands on ${dest}, which app/loading-wrapper.tsx serves to signed-out visitors`,
    );
  }
});

test("the homepage is not behind that gate, which is what makes the rule bite", () => {
  // The teeth, stated. If `/` ever joined the list the test above would pass
  // over the original defect, so the two facts are asserted together.
  assert.equal(needsSession("/"), false);
  assert.ok(!PROTECTED_ROUTES.includes("/"));
});

test("the signup exit lands behind it too", () => {
  // The third exit, which doesn't take a default of its own — it asks
  // signupDestination, and a redirect-less signup is the same question this
  // file is about.
  assert.match(AUTH, /router\.push\(signupDestination\(redirect\)\);/);
  assert.ok(
    needsSession(signupDestination(null)),
    "a new account is dropped on a public page instead of being asked for a username",
  );
});

test("nothing on this page navigates on the raw parameter", () => {
  // The defaults are only half of it. `redirect` is vetted once, at the top;
  // an exit that reached past it into searchParams would hand a visitor who
  // just typed their password to whoever wrote the link.
  const navigations = [...AUTH.matchAll(/router\.(?:push|replace)\(([^;]*)\)/g)].map((m) => m[1]);
  assert.ok(navigations.length >= 3, "the navigations moved or changed shape");
  for (const arg of navigations) {
    assert.doesNotMatch(arg, /searchParams/, `a navigation reads the parameter instead of the vetted path: ${arg}`);
  }
  assert.match(AUTH, /const redirect = safeInternalPath\(searchParams\.get\("redirect"\)\)/);
});
