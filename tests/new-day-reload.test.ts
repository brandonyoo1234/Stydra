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
  assert.match(body, /watchNewDay\(document, window, \(\) => localDateKey\(\), \(\) => latest\.current\(\)\)/);
  assert.match(body, /\[\],?\s*\)/, "the binding effect should have no dependencies");
});

// The three screens, each calling the hook with its own re-read.
const SCREENS: { file: string; call: RegExp; why: string }[] = [
  { file: "app/signed-in-home.tsx", call: /useNewDay\(retry\);/, why: "Retry, which keeps the screen up while it reads" },
  { file: "app/review/page.tsx", call: /useNewDay\(retry\);/, why: "Retry, which deals today's queue" },
  {
    file: "app/dashboard/page.tsx",
    call: /useNewDay\(\(\) => \{/,
    why: "its own callback: last night's error cleared, then a reload-key bump",
  },
];

// The dashboard's morning callback, body only, split at its first statement:
// `failed` is the branch for a night whose pack read failed, `quiet` the rest.
// Code only: a commented-out line must not pass a pin (Session 49 (d)).
const FAILED_FIRST =
  /^\s*if \(loadError === "loadFailed" && packs\.length === 0 && sharedPacks\.length === 0\) \{\s*retry\(\);\s*return;\s*\}/;
function dashboardNewDay(): { body: string; failed: RegExpExecArray | null; quiet: string } {
  const src = withoutComments(read("app/dashboard/page.tsx"));
  const open = "useNewDay(() => {";
  const at = src.indexOf(open);
  assert.ok(at > 0, "the dashboard should call useNewDay with a block callback");
  assert.equal(src.indexOf("useNewDay(", at + 1), -1, "the dashboard should call useNewDay once");
  const end = src.indexOf("\n  });", at);
  assert.ok(end > at, "the callback should close with `});` at the component's indent");
  const body = src.slice(at + open.length, end);
  const failed = FAILED_FIRST.exec(body);
  return { body, failed, quiet: failed ? body.slice(failed[0].length) : body };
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
  const at = src.indexOf("useNewDay(retry);");
  const spinner = src.indexOf("  if (loading) {\n    return (");
  assert.ok(at > 0 && spinner > 0 && at < spinner, "useNewDay(retry) should come before `if (loading) return`");
  // And Retry, which it is handed, is the one that puts the spinner back.
  const retry = src.slice(src.indexOf("const retry = () => {"), at);
  assert.match(retry, /setLoading\(true\);\s*setReloadKey\(\(k\) => k \+ 1\);/);
});
