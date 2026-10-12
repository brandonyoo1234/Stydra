/**
 * A library already on screen survives a re-read that fails.
 *
 * Coming back to the dashboard tab re-runs its load in place. That run used to
 * write whatever it got: a packs read that failed wrote an empty list, so three
 * packs left the screen and the "couldn't load" panel took their place after
 * one dropped request; a progress read that failed wrote an empty schedule, so
 * the due count went. And the banner's X cleared the error itself, which is
 * the only thing between that panel and "Let's build your first pack" — a
 * student whose library never arrived could close their way to an empty one.
 *
 * The first half runs the page's own `loadAll` twice over one client, sharing
 * the ref that says whose library is drawn. The second half pins the parts of
 * the page a lifted loader cannot reach: the X, and where the banner is drawn.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { world, dashboard, USER } from "./dashboard-harness";

const PACK_SETTERS = ["setPacks", "setSharedPacks", "setPackTotal"];

/** A first load that lands whole, and the ref it leaves behind. */
async function drawn(packs = 3) {
  const w = world({ packs });
  const libraryOf: { current: string | null } = { current: null };
  const first = await dashboard(w.client, Date.now, libraryOf);
  assert.equal((first.last("setPacks") as unknown[]).length, packs, "the first load should draw the library");
  assert.equal(first.last("setPackTotal"), packs);
  assert.deepEqual(first.set.setLoadError, [null]);
  assert.equal(libraryOf.current, USER.id, "a library read whole is this student's library on screen");
  return { w, libraryOf };
}

/* ------------------------------------------------------------ the loader */

test("a packs read that fails over a drawn library writes no pack list, and says the screen may be behind", async () => {
  const { w, libraryOf } = await drawn();
  w.state.packs = "fails";
  for (let i = 0; i < 3; i++) {
    const again = await dashboard(w.client, Date.now, libraryOf);
    for (const s of PACK_SETTERS) {
      assert.equal(again.set[s], undefined, `${s} was called on a failed re-read, replacing what is drawn`);
    }
    assert.equal(again.set.setQueueWhole, undefined, "the ring's answer is about the lists on screen, which did not change");
    assert.deepEqual(again.set.setLoadError, ["loadIncomplete"],
      "a kept library is on screen and intact: the banner, never the panel that stands in for a library");
    assert.deepEqual(again.set.setLoading, [false]);
    assert.equal(libraryOf.current, USER.id, "the library is still the one drawn");
  }
});

test("a progress read that fails over a drawn library keeps the schedule the due count is counted from", async () => {
  const { w, libraryOf } = await drawn();
  w.state.progress = "fails";
  const again = await dashboard(w.client, Date.now, libraryOf);
  assert.equal(again.set.setCardProgress, undefined, "an empty schedule was written over the one on screen");
  assert.equal(again.set.setQueueWhole, undefined);
  // The packs did land, so they are written: a pack made elsewhere still shows.
  assert.equal((again.last("setPacks") as unknown[]).length, 3);
  assert.equal(again.last("setPackTotal"), 3);
  assert.deepEqual(again.set.setLoadError, ["loadIncomplete"]);
});

test("an exam read that fails over a drawn library keeps the countdowns", async () => {
  const { w, libraryOf } = await drawn();
  w.state.exams = "fails";
  const again = await dashboard(w.client, Date.now, libraryOf);
  assert.equal(again.set.setExamDates, undefined, "the exam dates on screen were replaced by none");
  assert.equal((again.set.setCardProgress ?? []).length, 1, "the progress read landed and is written");
  assert.deepEqual(again.set.setLoadError, ["loadIncomplete"]);
});

test("a re-read that lands whole writes everything and clears the banner", async () => {
  const { w, libraryOf } = await drawn();
  w.state.packs = "fails";
  await dashboard(w.client, Date.now, libraryOf);
  w.state.packs = 4;
  const back = await dashboard(w.client, Date.now, libraryOf);
  assert.equal((back.last("setPacks") as unknown[]).length, 4);
  assert.equal(back.last("setPackTotal"), 4);
  assert.deepEqual(back.set.setQueueWhole, [true]);
  assert.equal((back.set.setCardProgress ?? []).length, 1, "the due count is counted again");
  assert.equal((back.set.setExamDates ?? []).length, 1);
  assert.deepEqual(back.set.setLoadError, [null]);
});

test("with nothing drawn, a failed read is what it was: the empty list, the unknown total and loadFailed", async () => {
  const w = world({ packs: "fails" });
  const libraryOf: { current: string | null } = { current: null };
  for (let i = 0; i < 2; i++) {
    const run = await dashboard(w.client, Date.now, libraryOf);
    assert.deepEqual(run.last("setPacks"), []);
    assert.equal(run.last("setPackTotal"), null);
    assert.deepEqual(run.set.setQueueWhole, [false]);
    assert.deepEqual(run.set.setLoadError, ["loadFailed"]);
    assert.equal(libraryOf.current, null, "a library that never arrived is not one to keep on the next read");
  }
  // And a first load whose progress read fails still writes the empty schedule.
  const p = world({ packs: 2, progress: "fails" });
  const first = await dashboard(p.client);
  assert.deepEqual(first.last("setCardProgress"), []);
  assert.deepEqual(first.set.setQueueWhole, [false]);
  assert.deepEqual(first.set.setLoadError, ["loadIncomplete"]);
});

test("somebody else's library on screen is not kept for this student", async () => {
  const w = world({ packs: "fails" });
  const libraryOf: { current: string | null } = { current: "eeeeeeee-0000-4000-8000-00000000000e" };
  const run = await dashboard(w.client, Date.now, libraryOf);
  assert.deepEqual(run.last("setPacks"), [], "another account's packs were left on screen");
  assert.deepEqual(run.set.setLoadError, ["loadFailed"]);
  assert.equal(libraryOf.current, null);
});

/* ---------------------------------------------------------------- the page */

const PAGE = withoutComments(src("app/dashboard/page.tsx"));

test("the three pack setters sit behind the one guard, and the ref is written with them", () => {
  const at = PAGE.indexOf("async function loadAll()");
  const body = PAGE.slice(at, PAGE.indexOf("loadAll().catch", at));
  assert.match(body, /const kept = libraryOf\.current === userData\.user\.id;/);
  assert.match(body, /const keepPacks = kept && \(!!packsRes\.error \|\| !packsRes\.complete\);/);
  assert.match(body, /const keepProgress = kept && \(!!progressRes\.error \|\| !progressRes\.complete\);/);
  assert.match(
    body,
    /if \(!keepPacks\) \{\s*setPacks\([^;]*;\s*setSharedPacks\([^;]*;\s*setPackTotal\([^;]*;\s*libraryOf\.current = packsRes\.error \? null : userData\.user\.id;\s*\}/,
  );
  for (const s of PACK_SETTERS) {
    assert.equal(body.split(`${s}(`).length, 2, `${s} is written somewhere the guard does not cover`);
  }
  assert.match(body, /if \(!keepPacks && !keepProgress\) \{\s*setQueueWhole\(/);
  assert.match(body, /if \(!keepExams\) setExamDates\(examRes\.rows\);/);
  assert.match(body, /if \(!keepProgress\) setCardProgress\(/);
  assert.match(body, /if \(packsRes\.error\) \{[^}]*if \(keepPacks\) verdict = "loadIncomplete";\s*else verdict = "loadFailed";\s*\}/);
});

test("a load that throws leaves no library to keep", () => {
  const at = PAGE.indexOf("loadAll().catch");
  const handler = PAGE.slice(at, PAGE.indexOf("return () => { alive = false; };", at));
  assert.match(handler, /libraryOf\.current = null;\s*setLoadError\("loadFailed"\);/);
});

test("the banner's X closes the banner and leaves the error standing", () => {
  const at = PAGE.indexOf('role="alert"');
  assert.ok(at > 0, "the dashboard should still draw its banner as an alert");
  const banner = PAGE.slice(PAGE.lastIndexOf("{loadError &&", at), PAGE.indexOf("</div>", at));
  assert.match(banner, /onClick=\{\(\) => setBannerClosed\(loadError\)\}/);
  assert.doesNotMatch(banner, /setLoadError\(/,
    "closing the banner cleared the error, and with no packs on screen that error is all that stands between the couldn't-load panel and \"build your first pack\"");
  // `loadError` is written by the loader, its catch and Retry, and by the
  // morning's callback that starts a fresh day; nothing drawn writes it.
  const jsx = PAGE.slice(PAGE.indexOf("const libraryFailed ="));
  assert.doesNotMatch(jsx, /setLoadError\(/);
});

test("a closed banner comes back when the verdict changes, and is not drawn over the couldn't-load panel", () => {
  assert.match(PAGE, /const \[bannerClosed, setBannerClosed\] = useState<"loadIncomplete" \| "loadFailed" \| null>\(null\);/);
  assert.match(PAGE, /if \(bannerClosed !== null && bannerClosed !== loadError\) setBannerClosed\(null\);/);
  assert.match(PAGE, /const libraryFailed = !loading && studyPacks\.length === 0 && loadError === "loadFailed";/);
  assert.match(PAGE, /\{loadError && bannerClosed !== loadError && !libraryFailed && \(/);
  // The panel's own condition, which `libraryFailed` restates for the banner.
  assert.match(PAGE, /!loading && studyPacks\.length === 0 && \(\s*loadError === "loadFailed" \?\s*\(\s*<LoadFailed onRetry=\{retry\} \/>/);
});

test("an auth server that does not answer says loadIncomplete over a drawn library, loadFailed over none", () => {
  const at = PAGE.indexOf("if (isSessionOutage(userError)) {");
  const arm = PAGE.slice(at, PAGE.indexOf("setLoading(false);", at));
  assert.match(arm, /if \(libraryOf\.current\) setLoadError\("loadIncomplete"\);\s*else setLoadError\("loadFailed"\);/);
  for (const s of PACK_SETTERS) assert.ok(!arm.includes(s), "the outage branch writes no list: what is drawn stays");
});
