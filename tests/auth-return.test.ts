/**
 * A sign-in link on a page somebody came to for something has to bring the
 * something with it.
 *
 * `?redirect=` is the mechanism — spelled out, or built by `signInHref` in
 * lib/safe-path.ts or by `signupPath` in lib/auth-intent.ts — and it is not
 * optional decoration: a bare `/auth` sends a brand-new account to /onboarding
 * and then the dashboard (lib/safe-path.ts), so whatever the visitor was
 * looking at is gone, and getting back to it means finding the link again in
 * whatever chat it arrived in. /invite has carried the redirect on all three
 * of its exits for a while, with a comment saying why: signing in used to land
 * on the homepage, "with the invite they were reading about nowhere in sight".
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
import en from "../lib/i18n/dictionaries/en";
import { publicModules } from "./source-scan";

/**
 * Every way a public module points at `/auth`, split by whether the reader's
 * destination goes with it, counted per file.
 *
 * Four spellings, read as one thing. A string literal that starts with
 * `/auth` is the plain one: it has to *start* the literal, which is what
 * separates a link from prose — `https://stydra.xyz/auth` in the privacy
 * policy is a whole URL and not this — and the sources come back with comments
 * already stripped, so the paragraph above doesn't count as nine violations.
 * The other three are the builders, `signupPath`, `signInHref` and
 * `loginPath`, and a call to any of them is weighed exactly as a literal is:
 * an argument is a destination, and empty parens drop one as completely as a
 * bare `/auth` does. `signupPath()` adds `?mode=signup`, which is a hint about
 * which half of the page to show and not somewhere to come back to, and
 * `loginPath()` adds nothing at all — it exists so that a link which means
 * log in says so, and so a Get started that lost its mark stops looking like
 * an ordinary link to this page. tests/auth-intent.test.ts is the guard that
 * every /auth link in app/ and components/ comes from one of the three.
 *
 * Counting only literals is how this scan would go quiet without failing. The
 * funnel moved every "Get started" onto `signupPath()` in one commit, and to a
 * literals-only walk that would have read as the homepage dropping from nine
 * links to two — seven exits it had been watching, gone on one afternoon,
 * with nothing to say about the seven that replaced them.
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
    for (const m of source.matchAll(/["'`]\/auth(\?redirect=)?|\b(?:signupPath|signInHref|loginPath)\((\s*\))?/g)) {
      const built = !/^["'`]/.test(m[0]);
      const carrying = built ? !m[2] : Boolean(m[1]);
      const into = carrying ? carries : bare;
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
    count: 8,
    why: "the homepage: two loginPath() 'Log in' links, in the nav and the footer, the router.replace(loginPath()) that sends a signed-out launch of the installed app to sign in — it came from the home-screen icon and not for a particular thing, so /auth's own default, the dashboard, is where an opened app belongs — and five signupPath() CTAs — the Free card, 'Get started' in the nav and again in the footer, the hero and the closing call to action. Nobody pressing those arrives for a particular thing, so a new account belongs in onboarding and then the dashboard. The five carry ?mode=signup, which is which heading /auth wears and not a destination. The Pro and Max cards are not here: whoever pressed 'Get Pro' came to buy, so they carry /upgrade",
  },
  "app/try/page.tsx": {
    count: 3,
    why: "the nav's loginPath() 'Log in', which is for an account that already exists, and two CTAs that are shown when there is no pack to carry — the daily cap's, and SpentCta's, which stands in the demo's own slot for a browser whose one demo was spent on an earlier visit. Both of those spell it the same way, `draftStashed ? DRAFT_SIGNUP : signupPath()`, and it is the false half that is counted here: DRAFT_SIGNUP carries the notes this browser is still holding, and the bare call is the branch where it refused to hold them, so there is nothing left to name. The two links that do have something to carry are elsewhere in the file: signupPath('/claim') under the cards, and CARRY_LOST_SIGNUP — signupPath('/upload?carry=lost') — in the panel that knows the browser refused the stash",
  },
  "components/LocalizedLanding.tsx": {
    count: 1,
    why: "the nine translated homepages' header 'Log in', for an account that already exists — the same link the English homepage's nav keeps. Every signup on those pages carries a destination: /upload, or /upgrade for the paid plans",
  },
  "app/reset-password/page.tsx": {
    count: 1,
    why: "the expired-link card's loginPath(). /auth is where 'forgot password' lives, and the stale link is the thing being left behind, not carried",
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
  // Thirteen, down from fourteen, and the one that left was never a link:
  // app/loading-wrapper.tsx compared `pathname` against a literal list of the
  // screens the mobile bottom nav stays off, and that list is now
  // lib/bottom-nav.ts — a .ts module, which publicModules() does not walk,
  // because it walks .tsx. Nothing a reader can click moved. Saying so here is
  // the price of the count going down.
  // Eleven, down from thirteen, and both moved rather than left: the homepage's
  // Pro and Max cards stopped dropping the buyer at onboarding and carry
  // signupPath("/upgrade?plan=…") now, so they are counted under `carries`.
  assert.ok(total(bare) >= 11, `only ${total(bare)} bare links found — the scan stopped resolving`);
  // Ten, and ten again the long way round. This floor was dropped to eight once,
  // when `signInHref` took over building the string in app/loading-wrapper.tsx
  // and the signed-out branch of components/CheckoutLink.tsx and a scan that
  // read only literals lost sight of both. It reads calls to the two builders
  // now, so those two are back and nothing had to be given up: the walk sees
  // /invite and /claim through `signInHref` and /share and /try's two through
  // `signupPath`, which is every page whose reader came for something. The
  // navigations behind them are still counted in tests/sign-in-return.test.ts,
  // which reads every module rather than only the public ones.
  assert.ok(total(carries) >= 10, `only ${total(carries)} carrying links found — the scan stopped resolving`);
  // Named, not just counted: these are the three pages the redirect exists for,
  // and a scan that lost one of them would still pass on totals alone.
  for (const file of ["app/invite/[token]/InviteView.tsx", "app/share/[share_id]/SharePackView.tsx", "app/claim/page.tsx"]) {
    assert.ok(carries.has(file), `${file} is missing from the walk`);
  }
});

test("the shared pack sends the classmate back to the pack", () => {
  const source = publicModules().get("app/share/[share_id]/SharePackView.tsx");
  assert.ok(source, "the share view is no longer reachable by a signed-out reader");
  // Two strings for all four exits, both built from the same `backHere`: the
  // nav and the signed-out save panel's "Create free account" carry the signup
  // mark, the panel's "Log in" and the push from a save whose session lapsed do
  // not. Which mark
  // an exit wears is tests/auth-label-matches-intent.test.ts; what this counts
  // is that no exit spells its own destination a third time. Three of them
  // carried the pack and the fourth was the loudest, which is what a second
  // copy of a destination buys.
  //
  // Eight since the save panel's pair became its own two strings: the same
  // builders on the same `backHere`, with the save intent added
  // (app/share/[share_id]/save-intent.ts) — four definitions and four uses.
  //
  // Seven since the push from a lapsed session took the panel's own log-in
  // door, so the save it interrupted is finished on the way back: the bare
  // `logInHref` it was the only user of is gone — three definitions, four uses.
  assert.equal(
    source.match(/[sS]ignUpHref|[lL]ogInHref/g)?.length, 7,
    "one of the ways off this page names its own destination again",
  );
  assert.match(source, /href=\{signedIn \? "\/dashboard" : signUpHref\}/, "the nav's button dropped the pack again");
});

test("the invite promises the return it actually makes", () => {
  const source = publicModules().get("app/invite/[token]/InviteView.tsx");
  assert.ok(source, "the invite is no longer reachable by a signed-out reader");

  // Where the signup link puts them: back on the invite, which is the right
  // destination — `/pack/<id>` would be a locked pack for somebody who has
  // still not joined it.
  //
  // With the join intent on it now (app/invite/[token]/join-intent.ts): the
  // press on "Create a free account" under an invitation is the reader saying
  // yes to the pack, so the return finishes the join once instead of asking
  // for the same yes again. tests/invite-first-paint.test.ts holds that rule.
  const back = /signupPath\(withJoinIntent\(`\/(\w+)\/\$\{encodeURIComponent\(token\)\}`\)\)/.exec(source);
  assert.ok(back, "the invite's signup link no longer carries a destination this test can read");
  assert.equal(back[1], "invite", "the signup link sends the reader somewhere other than back here");

  // And there is a press waiting for them when they land, for every arrival
  // that did not come through one of the two doors under the invitation — the
  // nav's "Sign in" carries no intent, and neither does a reload. Joining is a
  // POST and this screen makes it on its own only for an intent the reader's
  // own press put in the address; see the note on `joinPack` about the app
  // claiming things the reader pressed nothing to say.
  assert.match(source, /onClick=\{joinPack\}/, "the invite joins without being pressed");
  assert.match(
    source,
    /signInHref\(`\/invite\/\$\{encodeURIComponent\(token\)\}`\)/,
    "every way to /auth from the invite now asks for a join, including the one that did not say so",
  );

  // So the sentence under the link may not say the pack. It did: "You'll come
  // straight back to this pack once you're in" — and what arrives is this
  // screen again, with a Join button on it. A promise of the pack is a promise
  // the machinery above does not keep, and the reader who reads it as done is
  // the one who closes the tab on the last press of the whole invite funnel.
  assert.doesNotMatch(
    en.invite.redirectNote,
    /\bpacks?\b/i,
    `the return note promises the pack: "${en.invite.redirectNote}"`,
  );
  assert.match(en.invite.redirectNote, /\binvite\b/i, "the return note doesn't say where it lands");
});
