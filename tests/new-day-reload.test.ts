/**
 * Home, the dashboard and /review re-read when the day changes under them.
 *
 * All three read once, on mount or on Retry. A tab or installed app left open
 * overnight resumed on yesterday's reads — "Nothing is due", "You're all
 * caught up", yesterday's date — over a morning's due cards, and the due
 * push's service worker focuses that very tab without reloading it. On main,
 * a local build with the browser clock moved from 21:00 to 08:30 the next day
 * and visibilitychange, pageshow and focus fired made 0 packs/card_progress
 * reads on all three screens.
 *
 * lib/use-new-day.ts is driven here with bare EventTargets and a fake clock;
 * the three screens are pinned to call it with their own re-read.
 *
 * And the same day, since w53. A queue of 14 cleared on a second device left
 * the first one's dashboard and home on "14 cards ready for review" and
 * /review on card 1 of 14: on main, a local build with the page hidden and
 * blurred for 31 s and then shown and focused made 0 packs/card_progress
 * reads on all three. The hook's second trigger is driven below the same way,
 * with a fake millisecond clock and a connection that can be taken away.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { withoutComments } from "./strip-comments";

const root = join(__dirname, "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");
const HOOK = "lib/use-new-day.ts";

// Imported lazily: on a tree without the file the source pins below should
// still fail as themselves rather than the whole file failing to load.
async function hook() {
  assert.ok(existsSync(join(root, HOOK)), `${HOOK} should exist`);
  return import("../lib/use-new-day");
}

test("isNewDay: the same day is not new; the next day, or a clock put back across midnight, is", async () => {
  const { isNewDay } = await hook();
  assert.equal(isNewDay("2026-10-02", "2026-10-02"), false);
  assert.equal(isNewDay("2026-10-02", "2026-10-03"), true);
  assert.equal(isNewDay("2026-10-03", "2026-10-02"), true);
  assert.equal(isNewDay("2026-12-31", "2027-01-01"), true);
});

class FakeDoc extends EventTarget {
  visibilityState = "visible";
}

function rig(startDay: string) {
  let day = startDay;
  let calls = 0;
  const doc = new FakeDoc();
  const win = new EventTarget();
  return {
    doc, win,
    today: () => day,
    onNewDay: () => { calls++; },
    setDay: (d: string) => { day = d; },
    get calls() { return calls; },
    show() {
      doc.visibilityState = "hidden"; doc.dispatchEvent(new Event("visibilitychange"));
      doc.visibilityState = "visible"; doc.dispatchEvent(new Event("visibilitychange"));
    },
  };
}

test("a tab brought back on the same evening does nothing, by any of the three events", async () => {
  const { watchNewDay } = await hook();
  const r = rig("2026-10-02");
  const stop = watchNewDay(r.doc, r.win, r.today, r.onNewDay);
  r.show();
  r.win.dispatchEvent(new Event("pageshow"));
  r.win.dispatchEvent(new Event("focus"));
  assert.equal(r.calls, 0);
  stop();
});

for (const [name, fire] of [
  ["visibilitychange to visible", (r: ReturnType<typeof rig>) => r.show()],
  ["pageshow (a back/forward-cache restore)", (r: ReturnType<typeof rig>) => r.win.dispatchEvent(new Event("pageshow"))],
  ["window focus", (r: ReturnType<typeof rig>) => r.win.dispatchEvent(new Event("focus"))],
] as const) {
  test(`the next morning, ${name} re-reads once`, async () => {
    const { watchNewDay } = await hook();
    const r = rig("2026-10-02");
    const stop = watchNewDay(r.doc, r.win, r.today, r.onNewDay);
    r.setDay("2026-10-03");
    fire(r);
    assert.equal(r.calls, 1);
    // The new day is now the one compared against: the other events that
    // arrive with the same resume, and later ones that morning, do nothing.
    r.show();
    r.win.dispatchEvent(new Event("pageshow"));
    r.win.dispatchEvent(new Event("focus"));
    assert.equal(r.calls, 1);
    // And the morning after re-reads again.
    r.setDay("2026-10-04");
    r.win.dispatchEvent(new Event("focus"));
    assert.equal(r.calls, 2);
    stop();
  });
}

test("the tab going hidden past midnight is not the tab coming back", async () => {
  const { watchNewDay } = await hook();
  const r = rig("2026-10-02");
  const stop = watchNewDay(r.doc, r.win, r.today, r.onNewDay);
  r.setDay("2026-10-03");
  r.doc.visibilityState = "hidden";
  r.doc.dispatchEvent(new Event("visibilitychange"));
  assert.equal(r.calls, 0);
  stop();
});

test("unmounting unbinds all three listeners", async () => {
  const { watchNewDay } = await hook();
  const r = rig("2026-10-02");
  const stop = watchNewDay(r.doc, r.win, r.today, r.onNewDay);
  stop();
  r.setDay("2026-10-03");
  r.show();
  r.win.dispatchEvent(new Event("pageshow"));
  r.win.dispatchEvent(new Event("focus"));
  assert.equal(r.calls, 0);
});

test("the hook keeps the latest callback in a ref and binds its listeners once per mount", () => {
  assert.ok(existsSync(join(root, HOOK)), `${HOOK} should exist`);
  const src = read(HOOK);
  const body = src.slice(src.indexOf("export function useNewDay"));
  assert.match(body, /useRef\(onNewDay\)/);
  assert.match(body, /latest\.current = onNewDay/);
  assert.match(body, /watchNewDay\(document, window, \(\) => localDateKey\(\), \(\) => latest\.current\(\), \{/);
  assert.match(body, /\[\],?\s*\)/, "the binding effect should have no dependencies");
});

test("the hook hands the same-day trigger the real clock, the browser's word on the connection and the latest onReturn", () => {
  const src = withoutComments(read(HOOK));
  const body = src.slice(src.indexOf("export function useNewDay"));
  // The dashboard passes one callback and is re-read by it on both triggers.
  assert.match(body, /^export function useNewDay\(onNewDay: \(\) => void, onReturn: \(\) => void = onNewDay\): void \{/);
  assert.match(body, /useRef\(onReturn\)/);
  assert.match(body, /latestReturn\.current = onReturn;/);
  assert.match(body, /now: \(\) => Date\.now\(\),/);
  assert.match(body, /online: \(\) => navigator\.onLine !== false,/);
  assert.match(body, /onReturn: \(\) => latestReturn\.current\(\),/);
});

// The same day. `rig` above with a millisecond clock, a connection, and the
// two ways a page goes away kept apart from the two ways it comes back.
function away(startDay = "2026-10-10") {
  const r = rig(startDay);
  let ms = 1_000_000;
  let online = true;
  let returns = 0;
  return {
    doc: r.doc, win: r.win, today: r.today, onNewDay: r.onNewDay, setDay: r.setDay,
    get calls() { return r.calls; },
    get returns() { return returns; },
    sameDay: { now: () => ms, online: () => online, onReturn: () => { returns++; } },
    wait: (seconds: number) => { ms += seconds * 1000; },
    setOnline: (on: boolean) => { online = on; },
    hide() { r.doc.visibilityState = "hidden"; r.doc.dispatchEvent(new Event("visibilitychange")); },
    unhide() { r.doc.visibilityState = "visible"; r.doc.dispatchEvent(new Event("visibilitychange")); },
    blur() { r.win.dispatchEvent(new Event("blur")); },
    focus() { r.win.dispatchEvent(new Event("focus")); },
  };
}

test("AWAY_MS is half a minute", async () => {
  const { AWAY_MS } = await hook();
  assert.equal(AWAY_MS, 30_000);
});

test("hidden, then visible 31 s later the same day: onReturn once, onNewDay never", async () => {
  const { watchNewDay } = await hook();
  const r = away();
  const stop = watchNewDay(r.doc, r.win, r.today, r.onNewDay, r.sameDay);
  r.hide();
  r.wait(31);
  r.unhide();
  assert.equal(r.returns, 1);
  assert.equal(r.calls, 0);
  // The focus and pageshow that arrive with the same resume read nothing more.
  r.focus();
  r.win.dispatchEvent(new Event("pageshow"));
  assert.equal(r.returns, 1);
  stop();
});

test("hidden, then visible 5 s later: nothing, and the 5 s are not carried into the next glance", async () => {
  const { watchNewDay } = await hook();
  const r = away();
  const stop = watchNewDay(r.doc, r.win, r.today, r.onNewDay, r.sameDay);
  for (let i = 0; i < 10; i++) {
    r.hide();
    r.wait(5);
    r.unhide();
    r.wait(60);
  }
  assert.equal(r.returns, 0);
  assert.equal(r.calls, 0);
  stop();
});

test("the threshold is the half minute itself: 29.999 s is a glance, 30 s is away", async () => {
  const { watchNewDay } = await hook();
  const r = away();
  const stop = watchNewDay(r.doc, r.win, r.today, r.onNewDay, r.sameDay);
  r.hide(); r.wait(29.999); r.unhide();
  assert.equal(r.returns, 0);
  r.hide(); r.wait(30); r.unhide();
  assert.equal(r.returns, 1);
  stop();
});

test("a window left for another one and focused again: blur is the leaving, focus the return", async () => {
  const { watchNewDay } = await hook();
  const r = away();
  const stop = watchNewDay(r.doc, r.win, r.today, r.onNewDay, r.sameDay);
  r.blur();
  r.wait(45);
  r.focus();
  assert.equal(r.returns, 1);
  stop();
});

test("blurred and then hidden is one leaving, timed from the first", async () => {
  const { watchNewDay } = await hook();
  const r = away();
  const stop = watchNewDay(r.doc, r.win, r.today, r.onNewDay, r.sameDay);
  r.blur();
  r.wait(20);
  r.hide();
  r.wait(15);
  r.unhide();
  r.focus();
  assert.equal(r.returns, 1);
  stop();
});

test("a page that never went away is not back: focus and pageshow on their own do nothing", async () => {
  const { watchNewDay } = await hook();
  const r = away();
  const stop = watchNewDay(r.doc, r.win, r.today, r.onNewDay, r.sameDay);
  r.wait(600);
  r.focus();
  r.win.dispatchEvent(new Event("pageshow"));
  r.unhide();
  assert.equal(r.returns, 0);
  stop();
});

for (const [name, fire] of [
  ["visibilitychange", (r: ReturnType<typeof away>) => r.unhide()],
  ["focus", (r: ReturnType<typeof away>) => r.focus()],
] as const) {
  test(`a date change answered by ${name} calls onNewDay once and onReturn never`, async () => {
    const { watchNewDay } = await hook();
    const r = away("2026-10-10");
    const stop = watchNewDay(r.doc, r.win, r.today, r.onNewDay, r.sameDay);
    r.hide();
    r.blur();
    r.wait(8 * 3600);
    r.setDay("2026-10-11");
    fire(r);
    // Every other event of that resume, in any order.
    r.unhide();
    r.focus();
    r.win.dispatchEvent(new Event("pageshow"));
    assert.equal(r.calls, 1);
    assert.equal(r.returns, 0);
    // And the new day's own afternoon away is a same-day return again.
    r.hide(); r.wait(31); r.unhide();
    assert.equal(r.calls, 1);
    assert.equal(r.returns, 1);
    stop();
  });
}

test("offline, a same-day return reads nothing; the next return online does", async () => {
  const { watchNewDay } = await hook();
  const r = away();
  const stop = watchNewDay(r.doc, r.win, r.today, r.onNewDay, r.sameDay);
  r.setOnline(false);
  r.hide(); r.wait(31); r.unhide();
  r.focus();
  assert.equal(r.returns, 0);
  // Back on the network, the window focused: the leaving was kept.
  r.setOnline(true);
  r.focus();
  assert.equal(r.returns, 1);
  r.focus();
  assert.equal(r.returns, 1);
  stop();
});

test("offline does not hold back a new day's re-read, which was never gated on it", async () => {
  const { watchNewDay } = await hook();
  const r = away("2026-10-10");
  const stop = watchNewDay(r.doc, r.win, r.today, r.onNewDay, r.sameDay);
  r.setOnline(false);
  r.hide(); r.wait(8 * 3600); r.setDay("2026-10-11"); r.unhide();
  assert.equal(r.calls, 1);
  assert.equal(r.returns, 0);
  stop();
});

test("unmounting unbinds the leaving and the return too", async () => {
  const { watchNewDay } = await hook();
  const r = away();
  const stop = watchNewDay(r.doc, r.win, r.today, r.onNewDay, r.sameDay);
  r.hide();
  stop();
  r.wait(31);
  r.unhide();
  r.focus();
  assert.equal(r.returns, 0);
});

test("every listener bound is unbound: four on, the same four off", async () => {
  // A leaked listener on a dead binding calls nothing a test can see, so the
  // binding itself is counted.
  const { watchNewDay } = await hook();
  class Counted extends EventTarget {
    on: string[] = [];
    off: string[] = [];
    addEventListener(...args: Parameters<EventTarget["addEventListener"]>) { this.on.push(args[0]); super.addEventListener(...args); }
    removeEventListener(...args: Parameters<EventTarget["removeEventListener"]>) { this.off.push(args[0]); super.removeEventListener(...args); }
  }
  const doc = Object.assign(new Counted(), { visibilityState: "visible" });
  const win = new Counted();
  const r = away();
  watchNewDay(doc, win, r.today, r.onNewDay, r.sameDay)();
  assert.deepEqual(doc.on, ["visibilitychange"]);
  assert.deepEqual(win.on.sort(), ["blur", "focus", "pageshow"]);
  assert.deepEqual(doc.off, doc.on);
  assert.deepEqual(win.off.sort(), win.on);
});

test("without the second trigger's argument only the day is watched, as before", async () => {
  const { watchNewDay } = await hook();
  const r = away();
  const stop = watchNewDay(r.doc, r.win, r.today, r.onNewDay);
  r.hide(); r.blur(); r.wait(31); r.unhide(); r.focus();
  assert.equal(r.returns, 0);
  assert.equal(r.calls, 0);
  stop();
});

// The three screens, each calling the hook with its own re-read.
const SCREENS: { file: string; call: RegExp; why: string }[] = [
  {
    file: "app/signed-in-home.tsx",
    call: /useNewDay\(retry, retry\);/,
    why: "Retry, which keeps the screen up while it reads, and the same on a same-day return",
  },
  {
    file: "app/review/page.tsx",
    // What the second callback does once it is past `touched` is
    // tests/review-quiet-return.test.ts's: a read under the session, w54.
    call: /useNewDay\(retry, \(\) => \{\s*if \(touched\.current\) return;/,
    why: "Retry, which deals today's queue, and on a same-day return only an untouched session",
  },
  {
    file: "app/dashboard/page.tsx",
    call: /useNewDay\(\(\) => \{/,
    why: "its own callback: last night's error cleared, then a reload-key bump",
  },
];

test("the dashboard's same-day return is its own callback, and only starts the read again", () => {
  // It was the morning callback until w54, by the hook's default. The morning
  // one clears last night's error and sends a library that never arrived to
  // Retry; run on every return to the tab, that took the "couldn't load" banner
  // down and put it back each time on a connection still failing, and blanked
  // the LoadFailed panel to the skeleton. The same-day one changes nothing on
  // screen: the loader writes what the read found when the read lands.
  // tests/library-not-yet-read and tests/library-total-counted let this quiet
  // `setReloadKey` stand only as exactly this.
  const { sameDay } = dashboardNewDay();
  assert.equal(sameDay.trim(), "setReloadKey((k) => k + 1);");
  assert.doesNotMatch(sameDay, /\bretry\(/, "a return to the tab should not be a Retry, which puts the skeleton up");
  assert.doesNotMatch(sameDay, /setLoadError\(/, "a return to the tab should leave the error for the loader to replace");
  assert.doesNotMatch(sameDay, /setLoading\(/);
  assert.doesNotMatch(sameDay, /setPackTotal\(/);
  // The default is still there for a screen that passes one callback.
  assert.match(withoutComments(read(HOOK)), /onReturn: \(\) => void = onNewDay/);
});

test("/review knows an untouched session from the session itself, and forgets at each deal", () => {
  const page = withoutComments(read("app/review/page.tsx"));
  assert.match(page, /const touched = useRef\(false\);/);
  // Raised by the session's first rating, through a function that does not
  // change between renders (the session's key listener is bound on it).
  assert.match(page, /const onRated = useCallback\(\(\) => \{ touched\.current = true; \}, \[\]\);/);
  assert.match(page, /<ReviewSession[\s\S]*?onRated=\{onRated\}[\s\S]*?\/>/);
  // Put down as each deal starts, in the effect that runs once per reloadKey
  // and outside the `load` that tests/review-load.test.ts lifts: Keep going,
  // Retry and a re-deal all start untouched. The one run that does not is a
  // same-day return's quiet one (w54), which has a session under it while it
  // reads and so can be rated into: that run reads the ref once and lowers it
  // once, where its deal takes the screen (tests/review-quiet-return.test.ts).
  const lowered = "if (!quietRun) touched.current = false;";
  assert.match(page, /\n    if \(!quietRun\) touched\.current = false;\s*load\(\)\.catch\(/);
  const load = page.slice(page.indexOf("async function load()"), page.indexOf(lowered));
  assert.ok(load.length > 0, "the effect should lower the ref after declaring load");
  assert.deepEqual(
    load.match(/[^\n]*touched[^\n]*/g)?.map((line) => line.trim()),
    ["if (quietRun && (failed || touched.current)) return;", "touched.current = false;"],
    "load should name the ref only for a quiet run",
  );
  assert.match(load, /if \(quietRun\) \{\s*touched\.current = false;\s*setDealKey\(/);
  assert.match(page.slice(page.indexOf(lowered)), /^[\s\S]{0,400}?\}, \[reloadKey\]\);/);
  assert.equal(page.match(/touched\.current = /g)?.length, 3, "nothing else should raise or lower it");

  const session = withoutComments(read("components/ReviewSession.tsx"));
  assert.match(session, /onRated\?: \(\) => void;/);
  // In the rating handler, past the double-tap guard, on the first rating only.
  assert.match(
    session,
    /if \(!next \|\| ratedAt\.current === step\) return;\s*ratedAt\.current = step;[\s\S]{0,400}?if \(session\.rated === 0\) onRated\?\.\(\);[\s\S]{0,600}?setSession\(next\);/,
  );
});

// The dashboard's morning callback, body only, split at its first statement:
// `failed` is the branch for a night whose pack read failed, `quiet` the rest.
// Code only: a commented-out line must not pass a pin (Session 49 (d)).
const FAILED_FIRST =
  /^\s*if \(loadError === "loadFailed" && packs\.length === 0 && sharedPacks\.length === 0\) \{\s*retry\(\);\s*return;\s*\}/;
// `sameDay` is the second callback's body, the one a return on the same day runs.
function dashboardNewDay(): { body: string; failed: RegExpExecArray | null; quiet: string; sameDay: string } {
  const src = withoutComments(read("app/dashboard/page.tsx"));
  const open = "useNewDay(() => {";
  const at = src.indexOf(open);
  assert.ok(at > 0, "the dashboard should call useNewDay with a block callback");
  assert.equal(src.indexOf("useNewDay(", at + 1), -1, "the dashboard should call useNewDay once");
  const end = src.indexOf("\n  });", at);
  assert.ok(end > at, "the call should close with `});` at the component's indent");
  const between = "\n  }, () => {";
  const split = src.indexOf(between, at);
  assert.ok(split > at && split < end, "the dashboard should pass the same-day return a callback of its own");
  const body = src.slice(at + open.length, split);
  const failed = FAILED_FIRST.exec(body);
  return {
    body,
    failed,
    quiet: failed ? body.slice(failed[0].length) : body,
    sameDay: src.slice(split + between.length, end),
  };
}

test("the dashboard's morning re-read clears last night's 'couldn't load' banner", () => {
  // An evening read that failed set loadError, and only Retry and the
  // banner's close button cleared it: the fixed alert stayed over a library
  // the morning read loaded fine. If the morning read fails too, the loader
  // sets it again.
  const { quiet } = dashboardNewDay();
  assert.match(quiet, /setLoadError\(null\);/, "the new-day callback should clear loadError");
  assert.match(quiet, /setReloadKey\(\(k\) => k \+ 1\);/, "the new-day callback should bump reloadKey");
  assert.ok(
    quiet.indexOf("setLoadError(null)") < quiet.indexOf("setReloadKey("),
    "loadError should be cleared before the re-read starts",
  );
});

test("a morning after a failed pack read is a Retry, not a quiet re-read", () => {
  // With last night's pack read failed, the library area holds the LoadFailed
  // panel, drawn on `!loading && studyPacks.length === 0 && loadError ===
  // "loadFailed"`. Clearing the error with `loading` still false draws the
  // empty-library hero and its /upload link over an intact library for as
  // long as the morning read takes. Retry puts the skeleton up instead.
  const { failed } = dashboardNewDay();
  assert.ok(failed, "the callback's first statement should send a failed, empty library to retry() and return");
  const src = withoutComments(read("app/dashboard/page.tsx"));
  assert.match(src, /!loading && studyPacks\.length === 0 && \(\s*loadError === "loadFailed" \?\s*\(\s*<LoadFailed onRetry=\{retry\} \/>/,
    "the LoadFailed panel's gate has moved; the morning callback must ask the same question");
  assert.match(src, /const studyPacks = useMemo\(\s*\(\) => \[\.\.\.packs, \.\.\.coerceStoredPacks\(sharedPacks\)\]/,
    "studyPacks is no longer packs plus sharedPacks; the callback's emptiness check must follow it");
  const retry = src.slice(src.indexOf("const retry = () => {"), src.indexOf("useNewDay("));
  assert.match(retry, /setLoading\(true\);/, "Retry should put the skeleton back");
});

test("the dashboard's morning re-read keeps the library up: no skeleton, no packTotal reset", () => {
  const { quiet } = dashboardNewDay();
  assert.doesNotMatch(quiet, /setLoading\(/, "a new day should not put the skeleton back over a library");
  assert.doesNotMatch(quiet, /setPackTotal\(/, "a new day should not reset packTotal as Retry does");
  assert.doesNotMatch(quiet, /\bretry\(/, "a new day over a library should not call Retry, which does both");
});

for (const { file, call, why } of SCREENS) {
  test(`${file} re-reads on a new day with ${why}`, () => {
    const src = read(file);
    assert.match(src, /import \{ useNewDay \} from "@\/lib\/use-new-day";/);
    assert.match(src, call);
  });
}

test("/review calls the hook above the spinner's early return, as a hook must be", () => {
  const src = read("app/review/page.tsx");
  const at = src.indexOf("useNewDay(retry, () => {");
  const spinner = src.indexOf("  if (loading) {\n    return (");
  assert.ok(at > 0 && spinner > 0 && at < spinner, "useNewDay(retry, ...) should come before `if (loading) return`");
  // And Retry, which it is handed, is the one that puts the spinner back.
  const retry = src.slice(src.indexOf("const retry = () => {"), src.indexOf("const rereadQuietly = () => {"));
  assert.match(retry, /setLoading\(true\);\s*setReloadKey\(\(k\) => k \+ 1\);/);
});
