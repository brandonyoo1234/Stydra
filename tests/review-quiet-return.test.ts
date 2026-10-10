/**
 * /review, come back to on the same day, reads again under the session.
 *
 * The same-day return (lib/use-new-day.ts, half a minute or more away) was
 * Retry: the spinner went up, `ReviewSession` was unmounted, and it came back
 * on card 1 face down. A student who pressed Show answer, looked something up
 * in their notes for a minute and came back to rate the card found the answer
 * hidden again and their tap landing on a spinner. And when that read failed,
 * a working queue was replaced by "couldn't load".
 *
 * What the quiet run does with the rows it reads is held by behaviour, on the
 * page's own `load`, in tests/review-load.test.ts. This file holds what a
 * lifted `load` cannot see: how the run is started, that nothing on the way
 * to it touches the spinner or the banner, what the page's catch does with a
 * quiet run's throw, and that the session is keyed on the deal.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { sameCards } from "../lib/review-queue";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const PAGE = withoutComments(src("app/review/page.tsx"));

/** The text of `const <name> = () => { ... };` at the component's indent. */
function arrow(name: string): string {
  const open = `const ${name} = () => {`;
  const at = PAGE.indexOf(open);
  assert.ok(at > 0, `/review no longer declares ${name}`);
  const end = PAGE.indexOf("\n  };", at);
  assert.ok(end > at, `${name} should close at the component's indent`);
  return PAGE.slice(at + open.length, end);
}

/** The body of the hook's second callback, the same-day return. */
function onReturn(): string {
  const open = "useNewDay(retry, () => {";
  const at = PAGE.indexOf(open);
  assert.ok(at > 0, "/review should hand useNewDay Retry and a callback of its own");
  assert.equal(PAGE.indexOf("useNewDay(", at + 1), -1, "/review should call useNewDay once");
  const end = PAGE.indexOf("\n  });", at);
  assert.ok(end > at);
  return PAGE.slice(at + open.length, end);
}

test("the quiet re-read starts the load again and touches neither the spinner nor the banner", () => {
  const body = arrow("rereadQuietly");
  assert.match(body, /^\s*quiet\.current = true;\s*setReloadKey\(\(k\) => k \+ 1\);\s*$/);
  assert.doesNotMatch(body, /setLoading\(/, "the quiet re-read put the spinner over the session");
  assert.doesNotMatch(body, /setLoadFailed\(/, "the quiet re-read spoke for a read that has not happened");
  assert.doesNotMatch(body, /\bretry\(/);
});

test("Retry is still the loud one, and is not the quiet one's helper", () => {
  const body = arrow("retry");
  assert.match(body, /^\s*setLoadFailed\(false\);\s*setLoading\(true\);\s*setReloadKey\(\(k\) => k \+ 1\);\s*$/);
  assert.doesNotMatch(body, /quiet/);
});

test("a same-day return reads quietly over a session, and loudly only where there is none to keep", () => {
  assert.match(
    onReturn(),
    /^\s*if \(touched\.current\) return;\s*if \(loading \|\| loadFailed\) retry\(\);\s*else rereadQuietly\(\);\s*$/,
    "the return should leave a rated session alone, Retry a spinner or a failed load, and otherwise read under the session",
  );
});

test("the hook is called above the spinner's early return, with the quiet re-read declared before it", () => {
  const hook = PAGE.indexOf("useNewDay(retry, () => {");
  const spinner = PAGE.indexOf("  if (loading) {\n    return (");
  const quiet = PAGE.indexOf("const rereadQuietly = () => {");
  assert.ok(quiet > 0 && quiet < hook && hook < spinner, "rereadQuietly, then useNewDay, then `if (loading) return`");
});

test("a run learns it is the quiet one once, before anything is awaited, and hands the flag back", () => {
  // Taken at the top of the effect and not inside `load`: a second return
  // while this one is still reading must find the flag its own.
  assert.match(PAGE, /const quiet = useRef\(false\);/);
  const effect = PAGE.slice(0, PAGE.indexOf("async function load()"));
  assert.match(effect, /const quietRun = quiet\.current;\s*quiet\.current = false;\s*$/);
  assert.equal(PAGE.match(/quiet\.current = /g)?.length, 2, "the flag is raised by the return and lowered by the run, nowhere else");
});

test("a quiet run that throws says nothing: no banner over a working queue, no spinner to clear", () => {
  assert.match(
    PAGE,
    /load\(\)\.catch\(\(e\) => \{\s*console\.error\([^)]*\);\s*if \(!alive \|\| quietRun\) return;\s*setLoadFailed\(true\);\s*setLoading\(false\);\s*\}\);/,
  );
});

test("inside the load, a quiet run can end the spinner's state only by leaving it alone", () => {
  const at = PAGE.indexOf("async function load()");
  const load = PAGE.slice(at, PAGE.indexOf("load().catch(", at));
  const loading = load.match(/[^\n]*setLoading\([^\n]*/g)?.map((line) => line.trim()) ?? [];
  assert.ok(loading.length > 0);
  for (const line of loading) {
    // Each is either after a `if (quietRun) return;` of its own branch (the
    // mock queue, the signed-out branch) or gated on the run itself.
    assert.match(line, /^(if \(!quietRun\) )?setLoading\(false\);$/, `unexpected spinner write in load: ${line}`);
  }
  assert.match(load, /if \(!quietRun\) setLoading\(false\);\s*\}\s*(if \(!quietRun\) touched\.current = false;\s*)?$/,
    "the load's last word on the spinner should be a loud run's");
  // The two early branches leave a quiet run's screen alone: the mock queue
  // returns, and the signed-out branch (whose first `if` stays the outage
  // question, for tests/settings-session-silence.test.ts) gates each write.
  assert.match(load, /\.has\("mock"\)\) \{\s*if \(quietRun\) return;/);
  assert.match(
    load,
    /if \(!userData\.user\) \{\s*if \(isSessionOutage\(userError\)\) \{\s*console\.error\([^;]*\);\s*if \(!quietRun\) setLoadFailed\(true\);\s*\}\s*if \(!quietRun\) setLoading\(false\);\s*return;\s*\}/,
    "a quiet run that finds no session should say nothing and draw nothing",
  );
  // And a failed or interrupted read is decided before the first row is drawn.
  const gate = load.indexOf("if (quietRun && (failed || touched.current)) return;");
  assert.ok(gate > 0, "a quiet run should stop on a failed read or a rating made while it was out");
  for (const setter of ["setExamDates(", "setLoadFailed(", "setStudyPack(", "setQueue(dealt)", "setElsewhere(", "setCaughtUp(", "setMoreNew("]) {
    const drawn = load.indexOf(setter, load.indexOf("const failed ="));
    assert.ok(drawn > gate, `${setter} is called before the quiet run has decided to draw anything`);
  }
});

test("the session is keyed on the deal, so a queue that changed quietly starts a session of its own", () => {
  assert.match(PAGE, /const \[dealKey, setDealKey\] = useState\(0\);/);
  assert.match(PAGE, /<ReviewSession\s+userId=\{userId\}\s+key=\{dealKey\}/);
  // Bumped in one place, by the quiet run whose deal took the screen.
  assert.equal(PAGE.match(/setDealKey\(/g)?.length, 1);
  assert.match(
    PAGE,
    /if \(!quietRun \|\| !sameCards\(dealt, shown\.current\)\) \{\s*setQueue\(dealt\);\s*shown\.current = dealt;\s*if \(quietRun\) \{\s*touched\.current = false;\s*setDealKey\(\(n\) => n \+ 1\);\s*\}\s*\}/,
  );
  // The read that says whether rows arrived is the one the banner is set
  // from, spelled once more where other tests look for it.
  assert.match(PAGE, /const failed = !!packsRes\.error \|\| !packsRes\.complete \|\| !progressRes\.complete;/);
  assert.match(PAGE, /setLoadFailed\(!!packsRes\.error \|\| !packsRes\.complete \|\| !progressRes\.complete\);/);
});

/* ------------------------------------------------------- the comparison itself */

const card = (packId: number, cardIndex: number) => ({ packId, cardIndex });

test("two deals are the same when they hold the same cards, in any order", () => {
  assert.equal(sameCards([], []), true);
  assert.equal(sameCards([card(1, 0), card(1, 1), card(2, 0)], [card(2, 0), card(1, 1), card(1, 0)]), true);
});

test("a card more, a card fewer or a card swapped is a different deal", () => {
  const shown = [card(1, 0), card(1, 1)];
  assert.equal(sameCards(shown, []), false);
  assert.equal(sameCards([], shown), false);
  assert.equal(sameCards(shown, [card(1, 0)]), false);
  assert.equal(sameCards(shown, [...shown, card(1, 2)]), false);
  assert.equal(sameCards(shown, [card(1, 0), card(1, 2)]), false);
});

test("the same index in another pack is another card, and ids do not run together", () => {
  assert.equal(sameCards([card(1, 0)], [card(2, 0)]), false);
  // "1:12" and "11:2" must not meet.
  assert.equal(sameCards([card(1, 12)], [card(11, 2)]), false);
  assert.equal(sameCards([card(11, 2)], [card(1, 12)]), false);
});

test("a deal that repeats a card is not mistaken for one that holds another", () => {
  assert.equal(sameCards([card(1, 0), card(1, 0)], [card(1, 0), card(1, 1)]), false);
  assert.equal(sameCards([card(1, 0), card(1, 1)], [card(1, 0), card(1, 0)]), false);
});
