/**
 * Coming back to the dashboard the same day reads again and touches nothing
 * else on the screen while it does.
 *
 * Since w53 the page re-reads when it has been away for half a minute, and it
 * did so through the morning's callback, which was written for one return a
 * day: clear last night's "couldn't load" banner, or, when no library is on
 * screen, press Retry. A student on a bad connection goes between this tab
 * and their notes all evening. Each return took the banner down and the
 * failing read put it straight back, and a library that had never arrived
 * drew its skeleton again each time. On main, a local build at 390x844 with
 * the card_progress read answered 500 and five returns: the alert left the
 * document and came back five times; with the packs read answered 500, the
 * skeleton was drawn on all five.
 *
 * Two halves, both checked here. The same-day return has its own callback,
 * which only starts the read. And the loader says what it found once per run,
 * after the pack read, for a read that worked as well as one that failed: so
 * a banner left standing is cleared by a read that worked and is handed the
 * value it already holds, which React does not render for, by one that failed
 * the same way.
 *
 * The loader is the dashboard's own `loadAll`, lifted by
 * tests/dashboard-harness.ts and run over a supabase-js client on a stub
 * fetch. The standing banner is a small model of `useState` under the
 * recorded setter calls: what is counted is how many times the value on
 * screen changes.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { world, dashboard } from "./dashboard-harness";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const PAGE = withoutComments(src("app/dashboard/page.tsx"));

type Banner = "loadIncomplete" | "loadFailed" | null;

/**
 * What the banner did over a run that started with `standing` on screen: the
 * value after each setLoadError call that changed it (an equal value is no
 * render), and where it ended.
 */
function banner(standing: Banner, calls: unknown[] = []) {
  let now = standing;
  const changes: Banner[] = [];
  for (const v of calls as Banner[]) {
    if (v === now) continue;
    now = v;
    changes.push(v);
  }
  return { changes, end: now };
}

/* -------------------------------------------------- the loader, run for real */

test("a read that fails the same way again leaves the standing banner alone: no clear, no change", async () => {
  // Packs answered 500 over a standing "couldn't load": the bad connection.
  const d = await dashboard(world({ packs: "fails" }).client);
  const calls = d.set.setLoadError ?? [];
  assert.ok(!calls.includes(null), "the run cleared the banner on its way to setting it again");
  assert.deepEqual(new Set(calls), new Set(["loadFailed"]),
    `the run should say "loadFailed" and nothing else, said ${JSON.stringify(calls)}`);
  assert.deepEqual(banner("loadFailed", calls), { changes: [], end: "loadFailed" },
    "a banner already saying this should not have been touched");
});

test("the loader says what it found once per run, after the pack read", async () => {
  for (const [packs, verdict] of [["fails", "loadFailed"], [2, null]] as const) {
    const d = await dashboard(world({ packs }).client);
    assert.deepEqual(d.set.setLoadError, [verdict],
      `packs ${packs}: one setLoadError(${verdict}) per run, got ${JSON.stringify(d.set.setLoadError)}`);
  }
});

test("a read that works clears a banner left standing by the one before", async () => {
  // The same-day return no longer clears it first, so this is the only thing
  // that takes last attempt's "couldn't load" off a library that then arrived.
  const d = await dashboard(world({ packs: 2 }).client);
  for (const standing of ["loadIncomplete", "loadFailed"] as const) {
    assert.deepEqual(banner(standing, d.set.setLoadError), { changes: [null], end: null },
      `a standing ${standing} outlived a read that landed whole`);
  }
  assert.equal(d.last("setPackTotal"), 2);
  assert.equal((d.last("setPacks") as unknown[]).length, 2);
});

test("a read never raises the skeleton or forgets the library's total on its own", async () => {
  // Both belong to the Retry button. A loader that did either would undo the
  // quiet return from the inside.
  for (const packs of ["fails", 0, 2] as const) {
    const d = await dashboard(world({ packs }).client);
    assert.ok(!(d.set.setLoading ?? []).includes(true), `packs ${packs}: the loader put the skeleton up`);
    assert.deepEqual(d.set.setLoading, [false]);
    if (packs !== "fails") {
      assert.ok(!(d.set.setPackTotal ?? []).includes(null), `packs ${packs}: a read that landed left the total unknown`);
    }
  }
});

test("a signed-out answer or a session outage does not clear the banner either", async () => {
  // These return before the pack read. The outage says "loadFailed"; a missing
  // session says nothing and the shell above sends the visitor to /auth.
  const out = await dashboard(world({ signedIn: false }).client);
  assert.equal(out.set.setLoadError, undefined);
  const outage = await dashboard(world({ reply: "bad_jwt" }).client);
  assert.deepEqual(outage.set.setLoadError, ["loadFailed"]);
});

test("the verdict is one variable, written to state in one place and below both checks", () => {
  const at = PAGE.indexOf("async function loadAll()");
  const body = PAGE.slice(at, PAGE.indexOf("loadAll().catch", at));
  const writes = [...body.matchAll(/setLoadError\(([^)]*)\)/g)].map((m) => m[1]);
  // The outage branch, which returns before any read (and says "may be behind"
  // rather than "failed" over a library already drawn), and the verdict.
  assert.deepEqual(writes, ['"loadIncomplete"', '"loadFailed"', "verdict"]);
  assert.match(body, /let verdict: "loadIncomplete" \| "loadFailed" \| null = null;/);
  const incomplete = body.indexOf('verdict = "loadIncomplete";');
  const failed = body.indexOf('verdict = "loadFailed";');
  const said = body.indexOf("setLoadError(verdict);");
  assert.ok(incomplete > 0 && failed > incomplete && said > failed,
    "loadFailed outranks loadIncomplete, and the state is written after both are decided");
  // After the pack read, and after the unfinished signup has been sent away:
  // that branch leaves the skeleton up and must leave the banner alone too.
  assert.ok(said > body.indexOf("await reads(userData.user.id)"));
  assert.ok(said > body.indexOf("router.replace(ONBOARDING_PATH)"));
  assert.ok(!/setLoadError\(null\)/.test(body), "the loader should never clear the banner ahead of its own answer");
});

/* ------------------------------------------------- the two callbacks, as source */

/** The dashboard's one useNewDay call: the morning's callback body and the same-day return's. */
function callbacks(): { morning: string; sameDay: string } {
  const open = "useNewDay(() => {";
  const at = PAGE.indexOf(open);
  assert.ok(at > 0, "the dashboard should call useNewDay with a block callback");
  assert.equal(PAGE.indexOf("useNewDay(", at + 1), -1, "the dashboard should call useNewDay once");
  const end = PAGE.indexOf("\n  });", at);
  assert.ok(end > at, "the call should close with `});` at the component's indent");
  const call = PAGE.slice(at + open.length, end);
  const split = "\n  }, () => {";
  const mid = call.indexOf(split);
  assert.ok(mid > 0, "the dashboard should hand useNewDay a second callback for the same-day return");
  assert.equal(call.indexOf(split, mid + 1), -1);
  return { morning: call.slice(0, mid), sameDay: call.slice(mid + split.length) };
}

test("the same-day return starts the read and does nothing else", () => {
  const { sameDay } = callbacks();
  assert.doesNotMatch(sameDay, /setLoadError\(/, "the banner is the loader's to change, when the read lands");
  assert.doesNotMatch(sameDay, /\bretry\(/, "Retry puts the skeleton up; a return is not a Retry");
  assert.doesNotMatch(sameDay, /setLoading\(/);
  assert.doesNotMatch(sameDay, /setPackTotal\(/);
  assert.equal(sameDay.trim(), "setReloadKey((k) => k + 1);");
});

test("the morning's callback is what it was: a failed, empty library first, then clear and read", () => {
  const { morning } = callbacks();
  assert.match(
    morning,
    /^\s*if \(loadError === "loadFailed" && packs\.length === 0 && sharedPacks\.length === 0\) \{\s*retry\(\);\s*return;\s*\}\s*setLoadError\(null\);\s*setReloadKey\(\(k\) => k \+ 1\);\s*$/,
  );
});

test("the panel a failed library leaves up is drawn on the error the return does not touch", () => {
  // With no library on screen and `loading` false, the only thing between the
  // LoadFailed panel and "Let's build your first pack" is `loadError`. The
  // same-day callback leaves it standing, so the panel stays until the loader
  // answers: the library, or the same panel.
  assert.match(PAGE, /!loading && studyPacks\.length === 0 && \(\s*loadError === "loadFailed" \?\s*\(\s*<LoadFailed onRetry=\{retry\} \/>/);
  // And the loader rerun is what the bump asks for.
  assert.match(PAGE, /\}, \[reloadKey, router\]\);/);
});

test("Retry is unchanged: banner cleared, skeleton up, total unknown, then the read", () => {
  const retry = PAGE.slice(PAGE.indexOf("const retry = () => {"), PAGE.indexOf("useNewDay("));
  assert.match(retry, /^const retry = \(\) => \{\s*setLoadError\(null\);\s*setLoading\(true\);\s*setPackTotal\(null\);\s*setReloadKey\(\(k\) => k \+ 1\);\s*\};\s*$/);
});
