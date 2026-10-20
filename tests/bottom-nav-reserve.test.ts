/**
 * The rule: the room a screen reserves for the mobile bottom nav exists
 * exactly where the bar does — the same routes, the same widths, and at least
 * the bar's own height.
 *
 * The bar answers three questions before it draws: signed in, not on the
 * landing page or the two flows that own the whole screen, and narrow enough
 * that `md:hidden` has not removed it. The reserve answered one of them, and
 * only the first. Signed in on a desktop, the reserve was 4.5rem of empty
 * scroll at the bottom of every screen under a bar nobody drew.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src, tag, blockEnd, routesOnDisk } from "./source-scan";
import { withoutComments, withoutCssComments } from "./strip-comments";
import { showsBottomNav, NO_BOTTOM_NAV } from "../lib/bottom-nav";
import { ownsScreen } from "../lib/owns-screen";

const WRAPPER = "app/loading-wrapper.tsx";
/** The class the content wrapper adds, and the bar's own class. */
const RESERVE = "has-bottom-nav";
const BAR = "bottom-nav";
/** What Tailwind's `md:` prefix means, as a stylesheet has to spell it. */
const MOBILE_ONLY = "(max-width: 767px)";

/** The `@media` condition guarding `.token`, or null if the rule is unconditional. */
function mediaGuarding(css: string, token: string): string | null {
  const at = new RegExp(`(^|[^-\\w.])\\.${token}\\s*\\{`, "m").exec(css);
  assert.notEqual(at, null, `app/globals.css does not define .${token}`);
  let guard: string | null = null;
  for (const m of css.matchAll(/@media([^{]*)\{/g)) {
    const open = m.index + m[0].length - 1;
    if (open < at!.index && at!.index < blockEnd(css, open)) guard = m[1].trim();
  }
  return guard;
}

/** The `<n>rem` a `calc(<n>rem + …)` reserves. */
function rem(rule: string): number {
  const m = /calc\((\d+(?:\.\d+)?)rem\s*\+/.exec(rule);
  assert.notEqual(m, null, `no rem reserve in: ${rule}`);
  return Number(m![1]);
}

/** The tag that opens with `<nav` / `<div` … `className` containing `token`. */
function tagWith(source: string, token: string): string {
  const at = new RegExp(`className=[^\\n]*\\b${token}\\b`).exec(source);
  assert.notEqual(at, null, `no element in ${WRAPPER} carries ${token}`);
  return tag(source, source.lastIndexOf("<", at!.index));
}

/** Every route the app ships, plus the ones the nav is told to stay off. */
function screens(): string[] {
  return [...new Set([...routesOnDisk(), ...NO_BOTTOM_NAV])];
}

test("the bar and the reserve answer the same question about the same screen", () => {
  const wrapper = withoutComments(src(WRAPPER));
  // Both sites ask the shared question, and neither carries the route list.
  assert.equal(
    wrapper.split("showsBottomNav(").length - 1, 2,
    "the bar and the content wrapper do not both ask lib/bottom-nav.ts whether the bar is there",
  );
  for (const route of NO_BOTTOM_NAV.filter((r) => r !== "/")) {
    assert.ok(
      !wrapper.includes(`"${route}"`),
      `${WRAPPER} still spells out ${route} — where the bar appears is lib/bottom-nav.ts's answer`,
    );
  }
  // The reserve rides on that answer, not on a looser one.
  const at = wrapper.indexOf(RESERVE);
  assert.notEqual(at, -1, `nothing in the chrome adds ${RESERVE}`);
  const decision = wrapper.slice(wrapper.lastIndexOf("\n", at) + 1, wrapper.indexOf("\n", at));
  assert.ok(
    decision.includes("showsBottomNav("),
    `the reserve is added on something other than whether the bar is there: ${decision.trim()}`,
  );
});

test("no screen reserves room for a bar it does not draw, and none draws one it did not reserve", () => {
  let shown = 0;
  for (const route of screens()) {
    for (const loggedIn of [true, false]) {
      // One function answers for both, which is the fix; what is worth
      // asserting is that its answer is the one each screen deserves.
      const shows = showsBottomNav(loggedIn, route);
      assert.equal(
        shows, loggedIn && !NO_BOTTOM_NAV.includes(route),
        `${route} signed ${loggedIn ? "in" : "out"}: the bar ${shows ? "draws" : "does not draw"}`,
      );
      shown += shows ? 1 : 0;
    }
  }
  // The corpus has to contain both answers, or it proves nothing.
  assert.ok(shown > 0 && shown < screens().length * 2, `the corpus is one-sided: ${shown} of ${screens().length * 2}`);
  assert.ok(NO_BOTTOM_NAV.length >= 3);
  // A route the router has not resolved yet is not a screen with a bar on it.
  assert.equal(showsBottomNav(true, null), false);
});

test("the reserve is declared at the width the bar is drawn at", () => {
  const css = withoutCssComments(src("app/globals.css"));
  const wrapper = withoutComments(src(WRAPPER));
  const bar = tagWith(wrapper, BAR);
  assert.match(bar, /\bmd:hidden\b/, `the bar is no longer mobile-only: ${bar}`);
  assert.equal(
    mediaGuarding(css, RESERVE), MOBILE_ONLY,
    `.${RESERVE} is not declared inside ${MOBILE_ONLY}, so it reserves room on desktop too`,
  );
  // The bar's own rule is unconditional: the element carries md:hidden, so the
  // class never lands on a wide screen and has nothing to guard against.
  assert.equal(mediaGuarding(css, BAR), null);
});

test("the reserve is at least as tall as the bar it makes room for", () => {
  const css = withoutCssComments(src("app/globals.css"));
  const wrapper = withoutComments(src(WRAPPER));
  const barRule = new RegExp(`\\.${BAR}\\s*\\{([^}]*)\\}`).exec(css);
  assert.notEqual(barRule, null, `app/globals.css does not define .${BAR}`);
  const reserveRule = new RegExp(`\\.${RESERVE}\\s*\\{([^}]*)\\}`).exec(css);
  assert.notEqual(reserveRule, null, `app/globals.css does not define .${RESERVE}`);

  // The bar is its grid's height plus the padding it puts under it.
  const barTag = tagWith(wrapper, BAR);
  const at = wrapper.indexOf(barTag);
  const rows = /className="grid h-(\d+)"/.exec(wrapper.slice(at, at + barTag.length + 400));
  assert.notEqual(rows, null, "the bar's row is no longer a Tailwind height step");
  const barRem = Number(rows![1]) / 4 + rem(barRule![1]);
  assert.ok(
    rem(reserveRule![1]) >= barRem,
    `the reserve is ${rem(reserveRule![1])}rem and the bar is ${barRem}rem, so the bar covers the last of the page`,
  );
  // Both sit above the home indicator, or the bar and the content under it move apart.
  for (const rule of [barRule![1], reserveRule![1]]) {
    assert.match(rule, /var\(--safe-bottom\)/, `a bottom-edge rule that never reads the bottom inset: ${rule}`);
  }
});

test("the handoff screen draws no tab bar, and keeps the chrome a screen-owning flow drops", () => {
  // /continue has one action, Continue, and on a 360x620 phone with a review
  // day the 65px bar sat on top of it — with Home and Library cells that only
  // duplicate it. Signed in or not, no bar there.
  assert.equal(showsBottomNav(true, "/continue"), false, "a signed-in /continue still draws the tab bar");
  assert.equal(showsBottomNav(false, "/continue"), false);
  // Off the bar's list, not the full-screen list: /continue keeps the tutor and
  // the theme chrome that OWNS_SCREEN would also take away.
  assert.ok(!ownsScreen("/continue"), "/continue was made a screen-owning flow, which drops more than the bar");
  // The route is spelled here, not imported from lib/handoff: that import would
  // put the handoff module in the chrome's first scripts.
  assert.doesNotMatch(withoutComments(src("lib/bottom-nav.ts")), /from\s+["']@\/lib\/handoff["']/);
  // The screens around it keep theirs.
  for (const route of ["/dashboard", "/library", "/pack/abc"]) assert.equal(showsBottomNav(true, route), true, route);
});
