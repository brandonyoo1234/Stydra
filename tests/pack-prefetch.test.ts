/**
 * What the pack page fetches besides the pack while the pack is loading.
 *
 * A <Link> prefetches its route as soon as it is on screen. On /pack that put
 * other routes on the student's connection in the same moment as the pack's
 * own reads, inside the wait for the first card: the landing page, from the
 * header's wordmark, and the bottom nav's tabs.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { src, tag, closeParen, block } from "./source-scan";
import { withoutComments } from "./strip-comments";
import {
  NAV_HOLD_MAX_MS, holdNavPrefetch, holdsNavPrefetch, navPrefetch,
  settleNavPrefetch, trackNavHold, unsettleNavPrefetch, type HoldTimers,
} from "../lib/nav-prefetch";

const PAGE = withoutComments(src("app/pack/[id]/page.tsx"));
const WRAPPER = withoutComments(src("app/loading-wrapper.tsx"));
const HOLD = withoutComments(src("lib/nav-prefetch.ts"));
const CHROME = withoutComments(src("app/ai-tutor-chrome.tsx"));

/** Every opening <Link …> tag in `source`, `>` inside braces stepped over. */
function links(source: string): string[] {
  return [...source.matchAll(/<Link\b/g)].map((m) => tag(source, m.index));
}

/** Every opening <Link …> tag whose href is exactly "/". */
function landingLinks(source: string): string[] {
  return links(source).filter((l) => /\bhref="\/"/.test(l));
}

/* ------------------------------------------------------ the landing page */

test("the pack page's links to the landing page never prefetch it", () => {
  const found = landingLinks(PAGE);
  // The wordmark in the header and the paused panel's "Done — see today". A
  // third one is a new link to decide about, not one to let through.
  assert.equal(found.length, 2, found.join("\n"));
  for (const link of found) assert.match(link, /\bprefetch=\{false\}/, link);
});

test("the landing-link scan sees a Link without the opt-out", () => {
  // The check above is only as good as this pattern, so it is run against the
  // shape it exists to catch — including one with an arrow handler, whose `>`
  // a plain regex would stop at.
  assert.deepEqual(landingLinks(`<Link href="/" className="x">`), [`<Link href="/" className="x">`]);
  assert.doesNotMatch(landingLinks(`<Link href="/" className="x">`)[0], /\bprefetch=\{false\}/);
  assert.match(landingLinks(`<Link href="/" onClick={() => go()} prefetch={false}>`)[0], /\bprefetch=\{false\}/);
  assert.deepEqual(landingLinks(`<Link href="/dashboard">`), []);
});

/* ------------------------------------------------------ the bottom nav's tabs */

test("only a pack holds the tabs' prefetch", () => {
  assert.equal(holdsNavPrefetch("/pack/26026"), true);
  for (const path of ["/dashboard", "/review", "/quiz", "/quiz/26026", "/upload", "/", "/packs", "/share/abc"]) {
    assert.equal(holdsNavPrefetch(path), false, path);
  }
});

test("a held tab gets prefetch={false}; every other tab gets Next's own default", () => {
  // `undefined`, not `true`: `true` is a full prefetch of a dynamic route,
  // which is more than these tabs ever fetched. Off a pack nothing changes.
  assert.equal(navPrefetch("/dashboard", null), undefined);
  assert.equal(navPrefetch("/dashboard", "/pack/1"), undefined);
  assert.equal(navPrefetch("/pack/1", null), false);
  assert.equal(navPrefetch("/pack/1", "/pack/1"), undefined);
  assert.equal(navPrefetch("/pack/2", "/pack/1"), false, "one pack's release let another pack's tabs go");
});

/** Timers a test runs by hand: nothing fires until the test says so. */
function handTimers() {
  const idle: { fn: () => void; cancelled: boolean }[] = [];
  const later: { fn: () => void; ms: number; cancelled: boolean }[] = [];
  const timers: HoldTimers = {
    idle: (fn) => { const t = { fn, cancelled: false }; idle.push(t); return () => { t.cancelled = true; }; },
    later: (fn, ms) => { const t = { fn, ms, cancelled: false }; later.push(t); return () => { t.cancelled = true; }; },
  };
  const fire = (list: { fn: () => void; cancelled: boolean }[]) => { for (const t of list) if (!t.cancelled) t.fn(); };
  return { timers, idle, later, fireIdle: () => fire(idle), fireLater: () => fire(later) };
}

/** Each hold test starts from nothing settled, whatever the one before it left. */
function fresh(...paths: string[]) {
  for (const p of paths) unsettleNavPrefetch(p);
}

test("the tabs wait for the pack's reads to end, and only then for idle", () => {
  fresh("/pack/1", "/pack/2");
  const h = handTimers();
  let released = 0;
  const cancel = holdNavPrefetch("/pack/1", () => { released++; }, h.timers);

  // The main thread is idle all through the reads; that must not be enough.
  assert.equal(h.idle.length, 0, "idle was asked for before the pack said it was done");
  settleNavPrefetch("/pack/2");
  assert.equal(h.idle.length, 0, "another pack's load released this one");

  settleNavPrefetch("/pack/1");
  assert.equal(h.idle.length, 1);
  assert.equal(released, 0, "released on the settle itself instead of at idle");
  h.fireIdle();
  assert.equal(released, 1);

  // Once: the fallback is cancelled, and a second settle schedules nothing.
  assert.ok(h.later.every((t) => t.cancelled), "the fallback outlived the release");
  settleNavPrefetch("/pack/1");
  h.fireIdle();
  h.fireLater();
  assert.equal(released, 1);
  cancel();
  fresh("/pack/1", "/pack/2");
});

test("a pack that settled before the tabs started waiting still counts", () => {
  // The page and the nav are siblings, and an id that isn't a pack settles
  // without a single await — before the nav's effect may even have run.
  fresh("/pack/1");
  settleNavPrefetch("/pack/1");
  const h = handTimers();
  let released = 0;
  holdNavPrefetch("/pack/1", () => { released++; }, h.timers);
  assert.equal(h.idle.length, 1);
  h.fireIdle();
  assert.equal(released, 1);
  fresh("/pack/1");
});

test("leaving a pack takes its release back, so coming back is a new hold", () => {
  fresh("/pack/1", "/pack/2");
  settleNavPrefetch("/pack/1");
  unsettleNavPrefetch("/pack/2");
  const stillSettled = handTimers();
  holdNavPrefetch("/pack/1", () => {}, stillSettled.timers)();
  assert.equal(stillSettled.idle.length, 1, "leaving one pack took back another's release");

  unsettleNavPrefetch("/pack/1");
  const h = handTimers();
  let released = 0;
  holdNavPrefetch("/pack/1", () => { released++; }, h.timers);
  assert.equal(h.idle.length, 0, "a pack reloading was treated as loaded");
  settleNavPrefetch("/pack/1");
  h.fireIdle();
  assert.equal(released, 1);
  fresh("/pack/1");
});

test("a pack that never says it is done still lets its tabs go, once", () => {
  fresh("/pack/1");
  const h = handTimers();
  let released = 0;
  holdNavPrefetch("/pack/1", () => { released++; }, h.timers);
  assert.equal(h.later.length, 1);
  assert.equal(h.later[0].ms, NAV_HOLD_MAX_MS);
  assert.ok(NAV_HOLD_MAX_MS > 0 && NAV_HOLD_MAX_MS <= 15_000, `held for ${NAV_HOLD_MAX_MS} ms`);
  h.fireLater();
  assert.equal(released, 1);
  settleNavPrefetch("/pack/1");
  assert.equal(h.idle.length, 0, "a released hold went on listening");
  h.fireIdle();
  assert.equal(released, 1);
  fresh("/pack/1");
});

test("a hold that is cancelled never releases", () => {
  fresh("/pack/1");
  const h = handTimers();
  let released = 0;
  const cancel = holdNavPrefetch("/pack/1", () => { released++; }, h.timers);
  cancel();
  settleNavPrefetch("/pack/1");
  h.fireIdle();
  h.fireLater();
  assert.equal(released, 0);
  assert.ok(h.later.every((t) => t.cancelled));

  // Cancelled between the settle and the idle, too.
  fresh("/pack/1");
  const h2 = handTimers();
  const cancel2 = holdNavPrefetch("/pack/1", () => { released++; }, h2.timers);
  settleNavPrefetch("/pack/1");
  cancel2();
  assert.ok(h2.idle.every((t) => t.cancelled), "the idle outlived the cancel");
  h2.fireIdle();
  assert.equal(released, 0);
  fresh("/pack/1");
});

/* ------------------------------------------------ a screen, from mount to unmount */

/**
 * A component running `useNavPrefetch`, the way React runs it: each move to a
 * new address renders there first, with the state it already had, and only
 * then runs the old address's cleanup and the new address's effect. `go`
 * returns the `prefetch` that first render hands the Link, which is the one
 * Next acts on if the Link is on screen; `prefetch` is the value after that.
 */
function screenOn(timers: HoldTimers) {
  let pathname = "";
  let releasedFor: string | null = null;
  let cleanup: (() => void) | undefined;
  const setReleasedFor = (path: string | null) => { releasedFor = path; };
  return {
    go(to: string): false | undefined {
      pathname = to;
      const first = navPrefetch(pathname, releasedFor);
      cleanup?.();
      cleanup = trackNavHold(to, setReleasedFor, timers);
      return first;
    },
    unmount() {
      cleanup?.();
      cleanup = undefined;
    },
    get prefetch() {
      return navPrefetch(pathname, releasedFor);
    },
  };
}

test("a bar that stays mounted holds a pack again every time it comes back to it", () => {
  // The bottom nav is not remounted from screen to screen. Once it had been
  // released on a pack, a student who went Home and came back to that pack
  // had the tabs prefetch in the middle of the pack's reads — unless leaving
  // took the release back.
  fresh("/pack/a", "/pack/b");
  const h = handTimers();
  const nav = screenOn(h.timers);

  assert.equal(nav.go("/dashboard"), undefined, "Home's tabs were held");
  assert.equal(nav.go("/pack/a"), false, "a pack's first render prefetched");
  settleNavPrefetch("/pack/a");
  assert.equal(nav.prefetch, false, "released on the settle, before idle");
  h.fireIdle();
  assert.equal(nav.prefetch, undefined, "the reads ended and the browser idled, and the tabs stayed held");

  // Home, and back. The page's own cleanup takes its settle back as it goes.
  unsettleNavPrefetch("/pack/a");
  assert.equal(nav.go("/dashboard"), undefined);
  assert.equal(nav.go("/pack/a"), false, "came back to a pack released once and prefetched during its reads");
  assert.equal(nav.prefetch, false);
  settleNavPrefetch("/pack/a");
  h.fireIdle();
  assert.equal(nav.prefetch, undefined, "the second visit was never released");

  // Straight from one pack to another, and back to the first.
  unsettleNavPrefetch("/pack/a");
  assert.equal(nav.go("/pack/b"), false, "one pack's release let the next pack's tabs go");
  assert.equal(nav.go("/pack/a"), false, "a pack left for another came back released");
  nav.unmount();
  fresh("/pack/a", "/pack/b");
});

test("a hold left before it released never releases afterwards", () => {
  // Leaving has to cancel the hold, not only forget its release: the one left
  // behind would still fire at NAV_HOLD_MAX_MS and mark the pack released
  // while the student is somewhere else — and so on arrival next time.
  fresh("/pack/a");
  const h = handTimers();
  const nav = screenOn(h.timers);
  assert.equal(nav.go("/pack/a"), false);
  assert.equal(nav.go("/dashboard"), undefined);
  h.fireLater();
  h.fireIdle();
  assert.equal(nav.go("/pack/a"), false, "a hold abandoned on the way out released the pack for the way back");
  nav.unmount();
  fresh("/pack/a");
});

test("off a pack there is no hold to track", () => {
  const h = handTimers();
  let set = 0;
  for (const path of ["/dashboard", "/review", "/quiz/1", "/"]) {
    assert.equal(trackNavHold(path, () => { set++; }, h.timers), undefined, path);
  }
  assert.equal(h.later.length + h.idle.length + set, 0);
});

/** The body of `BottomNav` in app/loading-wrapper.tsx. */
function bottomNav(): string {
  const at = WRAPPER.indexOf("function BottomNav(");
  assert.ok(at > 0, "BottomNav was renamed or moved");
  const params = closeParen(WRAPPER, WRAPPER.indexOf("(", at));
  return block(WRAPPER, WRAPPER.indexOf("{", params));
}

test("useNavPrefetch is trackNavHold run as an effect, and nothing more", () => {
  // The behaviour is driven above through trackNavHold; this is that the hook
  // the screens use is that function, keyed on the address, and reads the
  // result through navPrefetch.
  const at = HOLD.indexOf("export function useNavPrefetch(");
  assert.ok(at > 0, "useNavPrefetch was renamed or moved");
  const body = block(HOLD, HOLD.indexOf("{", closeParen(HOLD, HOLD.indexOf("(", at))));
  assert.equal(
    body.replace(/\s+/g, " "),
    "{ const [releasedFor, setReleasedFor] = useState<string | null>(null); "
      + "useEffect(() => trackNavHold(pathname, setReleasedFor), [pathname]); "
      + "return navPrefetch(pathname, releasedFor); }",
  );
});

test("the bottom nav's tabs take their prefetch from the hold", () => {
  const body = bottomNav();
  const tabs = links(body);
  assert.equal(tabs.length, 1, `the tabs are no longer one mapped Link:\n${tabs.join("\n")}`);
  assert.match(tabs[0], /\bprefetch=\{prefetch\}/, tabs[0]);
  assert.match(body, /const prefetch = useNavPrefetch\(pathname\);/);
  // And the hold is the only thing that decides it: nothing else in the file
  // turns a tab's prefetch off or on.
  assert.equal(links(WRAPPER).filter((l) => /\bprefetch=/.test(l)).length, 1);
});

test("the pack header's My packs waits for the pack's reads, the way the tabs do", () => {
  // It was on screen from the first paint with Next's default, so /dashboard's
  // route went out inside the wait for the first card on every harness run.
  // Held, not switched off: `prefetch={false}` for good would leave the way
  // back to a student's packs cold.
  const mine = links(PAGE).filter((l) => /\bhref="\/dashboard"/.test(l));
  assert.equal(mine.length, 1, `a new link to /dashboard is one to decide about:\n${mine.join("\n")}`);
  assert.match(mine[0], /\bprefetch=\{heldPrefetch\}/, mine[0]);
  assert.match(PAGE, /const heldPrefetch = useNavPrefetch\(usePathname\(\)\);/);
});

test("the pack's Quiz and tutor buttons wait for the pack's reads too", () => {
  // Drawn as soon as the cards are, which on the sample pack is inside the
  // wait for the first card: on main, two /quiz and /voice-tutor route
  // requests left before the card was up on every Slow 4G run (w29 harness).
  // Held, not switched off, so the quiz is still instant once the pack is up.
  const buttons = links(PAGE).filter((l) => /\bhref=\{?[`"]\/(quiz|voice-tutor)\b/.test(l));
  assert.equal(buttons.length, 2, `the pack page's quiz and tutor links changed:\n${buttons.join("\n")}`);
  for (const link of buttons) assert.match(link, /\bprefetch=\{heldPrefetch\}/, link);
});

test("the desktop tutor panel's mic waits for the pack's reads too", () => {
  // The panel beside a desktop pack draws its /voice-tutor link from the first
  // paint, so with Next's default it prefetched the tutor's route inside the
  // same wait the tabs and the pack's own tutor button already hold for.
  // Every Link in the tutor chrome is one to decide about: it is on screen on
  // every signed-in page, a pack included.
  const found = links(CHROME);
  assert.equal(found.length, 1, `the tutor chrome's links changed:\n${found.join("\n")}`);
  assert.match(found[0], /\bhref="\/voice-tutor"/, found[0]);
  assert.match(found[0], /\bprefetch=\{prefetch\}/, found[0]);
  // Declared in the panel that draws the link, from the address the tabs read.
  const at = CHROME.indexOf("function AISidebar(");
  assert.ok(at > 0, "AISidebar was renamed or moved");
  const body = block(CHROME, CHROME.indexOf("{", closeParen(CHROME, CHROME.indexOf("(", at))));
  assert.match(body, /const prefetch = useNavPrefetch\(usePathname\(\)\);/);
  assert.ok(body.includes('<Link href="/voice-tutor" prefetch={prefetch}'), "the mic is no longer drawn by AISidebar");
});

test("the pack page tells the nav when its load ends, and takes it back on the way out", () => {
  // Driven for real, every exit of the load, in tests/pack-load.test.ts. This
  // is only that the page and the nav agree on the address: the pathname, as
  // the nav's usePathname() sees it.
  assert.match(PAGE, /const here = window\.location\.pathname;/);
  assert.match(PAGE, /\.finally\(\(\) => \{\s*if \(alive\) settleNavPrefetch\(here\);\s*\}\)/);
  assert.match(PAGE, /return \(\) => \{ alive = false; unsettleNavPrefetch\(here\); \};/);
});
