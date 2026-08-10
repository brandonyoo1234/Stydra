/**
 * A sign-in link on a page somebody came to for something has to bring the
 * something with it.
 *
 * `/auth?redirect=` is the mechanism, and it is not optional decoration: a bare
 * `/auth` sends a brand-new account to /onboarding and then the dashboard
 * (lib/safe-path.ts), so whatever the visitor was looking at is gone, and
 * getting back to it means finding the link again in whatever chat it arrived
 * in. /invite has carried the redirect on all three of its exits for a while,
 * with a comment saying why: signing in used to land on the homepage, "with the
 * invite they were reading about nowhere in sight".
 *
 * /share had the same shape and three of its four carried it. The fourth was
 * the nav's "Sign up free" — top right, filled, the most prominent control on a
 * screen showing a locked pack a classmate sent — and it pointed at a bare
 * /auth. Three right and one wrong is what this guard is for: the wrong one
 * reads as deliberate precisely because it sits next to the right ones.
 *
 * So: every `/auth` in a module a signed-out reader can reach either carries a
 * destination, or is named below with the reason it has nothing to carry.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { publicModules } from "./source-scan";

/**
 * Every string literal that starts with `/auth`, split by whether a `?redirect=`
 * follows it, counted per file.
 *
 * The literal has to *start* with it, which is what separates a link from prose
 * — `https://stydra.xyz/auth` in the privacy policy is a whole URL and not this
 * — and the sources come back with comments already stripped, so the paragraph
 * above doesn't count as nine violations.
 *
 * Written as "starts a literal" rather than "follows href=" on purpose. The bug
 * this was written for is `href={signedIn ? "/dashboard" : "/auth"}`, where the
 * `/auth` is nowhere near the attribute; a scan anchored on `href=` would have
 * walked straight past the one link it exists to find.
 */
function authLinks(): { bare: Map<string, number>; carries: Map<string, number> } {
  const bare = new Map<string, number>();
  const carries = new Map<string, number>();
  for (const [file, source] of publicModules()) {
    for (const m of source.matchAll(/["'`]\/auth(\?redirect=)?/g)) {
      const into = m[1] ? carries : bare;
      into.set(file, (into.get(file) ?? 0) + 1);
    }
  }
  return { bare, carries };
}

/**
 * The bare ones allowed to stay, with how many and why.
 *
 * Counted rather than merely listed, so adding a tenth to a file that already
 * has nine fails too. An exemption is a sentence somebody wrote after reading
 * the branch it sits in, and inheriting one by being in the same file is how it
 * stops being that.
 */
const ALLOWED: Record<string, { count: number; why: string }> = {
  "app/landing-page.tsx": {
    count: 9,
    why: "the homepage: two nav links, three pricing cards, the hero and closing CTAs, two in the footer. Nobody arrives here for a particular thing, so a new account belongs in onboarding and then the dashboard",
  },
  "app/try/page.tsx": {
    count: 2,
    why: "the nav's 'Log in', which is for an account that already exists, and the daily-cap CTA, which is shown when there is no pack to carry. The two links that do have something to carry are elsewhere in the file: /auth?redirect=/claim under the cards, and CARRY_LOST_SIGNUP in the panel that knows the browser refused the stash",
  },
  "app/reset-password/page.tsx": {
    count: 1,
    why: "the expired-link card. /auth is where 'forgot password' lives, and the stale link is the thing being left behind, not carried",
  },
  "app/loading-wrapper.tsx": {
    count: 1,
    why: "a pathname compared against, not a link: the install banner sits out on /, /auth and /onboarding",
  },
  "app/auth/layout.tsx": {
    count: 1,
    why: "the canonical URL in the route's own metadata",
  },
};

test("a sign-in link keeps hold of where the reader was going", () => {
  const { bare } = authLinks();
  const unexplained: string[] = [];
  for (const [file, count] of bare) {
    const allowed = ALLOWED[file];
    if (!allowed) { unexplained.push(`${file} (${count})`); continue; }
    if (allowed.count !== count) unexplained.push(`${file} has ${count}, ${allowed.count} reviewed`);
  }
  assert.deepEqual(
    unexplained, [],
    "these drop whatever the reader came for; if that is right for the branch, say why in ALLOWED",
  );
});

test("every exemption still stands for a link that exists", () => {
  // A stale entry is an exemption nobody granted, waiting to be inherited.
  const { bare } = authLinks();
  assert.deepEqual(
    Object.keys(ALLOWED).filter((f) => !bare.has(f)), [],
    "these excuse a link that is no longer there",
  );
});

test("the scan for those links actually finds them", () => {
  // Without this the guard passes loudest when it is broken: a walk that
  // reaches nothing declares every page in the app clean.
  const { bare, carries } = authLinks();
  const total = (m: Map<string, number>) => [...m.values()].reduce((a, b) => a + b, 0);
  // The counts on the day this was written, minus nothing. A bare link turning
  // into a carrying one moves both numbers by one and is meant to be edited
  // here — what neither may do is fall away without anybody saying so.
  assert.ok(total(bare) >= 14, `only ${total(bare)} bare links found — the scan stopped resolving`);
  // Was ten. Two of them — the gate in app/loading-wrapper.tsx and the
  // signed-out branch of components/CheckoutLink.tsx — stopped being literals
  // when `signInHref` took over building the string, so this scan can no longer
  // see them. They are counted in tests/sign-in-return.test.ts instead, which
  // reads every module rather than only the public ones and so can follow a
  // navigation built out of a function call. Lowered deliberately, once.
  assert.ok(total(carries) >= 8, `only ${total(carries)} carrying links found — the scan stopped resolving`);
  // Named, not just counted: these are the three pages the redirect exists for,
  // and a scan that lost one of them would still pass on totals alone.
  for (const file of ["app/invite/[token]/page.tsx", "app/share/[share_id]/SharePackView.tsx", "app/claim/page.tsx"]) {
    assert.ok(carries.has(file), `${file} is missing from the walk`);
  }
});

test("the shared pack sends the classmate back to the pack", () => {
  const source = publicModules().get("app/share/[share_id]/SharePackView.tsx");
  assert.ok(source, "the share view is no longer reachable by a signed-out reader");
  // One string for all four exits — the nav, the gate's two buttons, and the
  // push from a save whose session lapsed. Three of them were right and the
  // fourth was the loudest, which is what a second copy of a destination buys.
  assert.equal(
    source.match(/signUpHref/g)?.length, 5,
    "one of the ways off this page names its own destination again",
  );
  assert.match(source, /href=\{signedIn \? "\/dashboard" : signUpHref\}/, "the nav's button dropped the pack again");
});
