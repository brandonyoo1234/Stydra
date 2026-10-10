/**
 * A total is a claim about a whole list, and an empty array is not a count.
 *
 * Every list screen in this app holds its rows in `useState<Row[]>([])` and
 * fills that array from an effect, so `rows.length` is `0` three times over:
 * before the read runs, after a read that failed, and — as a prefix rather
 * than a zero — after one that stopped at a page boundary. A number printed
 * from it is therefore not a count of anything. It is the screen reporting the
 * size of what it happens to be holding, in a sentence that says how much the
 * student has.
 *
 * The dashboard printed exactly that. `{count} total` sat beside the "My packs"
 * heading with no condition on it at all, so it read "0 total" over the six
 * skeleton cards on every single visit, and then kept reading "0 total" beside
 * the panel that says the library could not be loaded — a student with forty
 * packs told, in one row, that the app had lost them and that they had none.
 * The banner over the top of it is not a defence: it is dismissible, it has its
 * own ✕, and the number outlives it.
 *
 * So the rule, and it is one rule for both halves:
 *
 *   A screen may print how many things are in a list only once it has read the
 *   list; and a *total* — a claim about all of them — only once that read
 *   landed in full. Until then there is no number, not a zero.
 *
 * The first test is the general half, across the tree: nothing prints a
 * translated count of a list it has not read. What counts as having read it is
 * deliberately generous — a pending flag that has been lowered, an early return
 * taken while it was raised, a piece of read-derived state that is no longer
 * `null`, or the screen having already branched on that list's own size — because
 * the shape this is looking for is the count with *no* evidence behind it, and a
 * scan that argues about which evidence is best stops catching the sites that
 * have none.
 *
 * The rest is the stronger half, where the claim is a total. `packs.length` is
 * the answer this screen must not give: it is the size of the array in hand,
 * and the whole failure above is that the array in hand and the library are
 * different things whenever the read did not finish. The number has to come
 * from state that starts out unknown, be filled only from a read reporting both
 * `complete` and no `error`, be put back to unknown by whatever restarts that
 * read, and be drawn only while it is known.
 *
 * The name of that state is read out of the render rather than written here, so
 * the rest of the file follows it: renaming it moves the whole test, which is
 * what it should do, and replacing it with a list's length fails the first
 * assertion rather than quietly retargeting the others at nothing.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src, sources, guardsAt, closeParen } from "./source-scan";
import { withoutComments } from "./strip-comments";

const DASH_PATH = "app/dashboard/page.tsx";
const DASH = withoutComments(src(DASH_PATH));

/** List state: an array that is empty until an effect fills it. */
const LIST_STATE = /const \[(\w+),\s*set\w+\]\s*=\s*useState<[^=]*\[\]>\(\[\]\)/g;

/** A flag whose value before anything has happened is "we don't know yet". */
const PENDING = /const \[(\w+),\s*set\w+\](?:\s*:[^=]+?)?\s*=\s*useState(?:<[^>]*>)?\(true\)/g;

/** State that says "nobody has read this" by being null. */
const UNKNOWN = /const \[(\w+),\s*set\w+\](?:\s*:[^=]+?)?\s*=\s*useState<[^>]*\|\s*null>\(null\)/g;

/** `loading` → `setLoading`, which is how every one of these is named. */
const setterFor = (name: string) => `set${name[0].toUpperCase()}${name.slice(1)}`;

/**
 * A number printed into a sentence a reader sees: the `count` a translated
 * string is pluralised on, or a bare number run through `formatNumber`. Both
 * are "this is how many you have" said out loud; an internal `.length` in a
 * comparison is not, and is not what this is about.
 */
const printedCount = (lists: string[]) =>
  new RegExp(String.raw`(?:count:\s*|formatNumber\(\s*locale\s*,\s*)(${lists.join("|")})\.length\b`, "g");

/** Every `setX(...)` call in `code`, as the text between its parentheses. */
function callsTo(code: string, setter: string): string[] {
  const out: string[] = [];
  for (const m of code.matchAll(new RegExp(String.raw`\b${setter}\s*\(`, "g"))) {
    const open = m.index + m[0].length - 1;
    out.push(code.slice(open + 1, closeParen(code, open) - 1).trim());
  }
  return out;
}

test("nothing prints how many things are in a list before it has read the list", () => {
  let sites = 0;
  const unread: string[] = [];

  for (const [rel, raw] of sources()) {
    const code = withoutComments(raw);
    const lists = [...code.matchAll(LIST_STATE)].map((m) => m[1]);
    if (lists.length === 0) continue;
    const pending = [...code.matchAll(PENDING)].map((m) => m[1]);
    const unknown = [...code.matchAll(UNKNOWN)].map((m) => m[1]);

    for (const m of code.matchAll(printedCount(lists))) {
      sites++;
      const list = m[1];
      const guards = guardsAt(code, m.index);
      const before = code.slice(0, m.index);

      const settled = pending.some(
        (f) =>
          guards.some((g) => new RegExp(String.raw`!\s*${f}\b`).test(g)) ||
          new RegExp(String.raw`\bif\s*\(\s*${f}\s*\)\s*\{?\s*return\b`).test(before),
      );
      const known = unknown.some((f) =>
        guards.some((g) => new RegExp(String.raw`\b${f}\s*(?:!==\s*null|&&)`).test(g)),
      );
      // The screen has already asked this list how big it is, so whatever it
      // prints here is on a branch that only an answered read can reach.
      //
      // Through one level of alias, because /try now names the read instead of
      // repeating it: `const hasPack = !streaming && cards.length > 0` is a
      // read of the list, and the panel guarded by `hasPack` has therefore
      // read it. One level and no further — an alias of an alias is a chain
      // this scan would be guessing at, and the thing it exists to catch is a
      // count printed with no read behind it at all, which still fails.
      const aliases = [
        ...code.matchAll(new RegExp(String.raw`\bconst\s+(\w+)\s*=[^;\n]*\b${list}\.length\b`, "g")),
      ].map((a) => a[1]);
      const reads = [String.raw`\b${list}\.length\b`, ...aliases.map((a) => String.raw`\b${a}\b`)];
      const counted = guards.some((g) => reads.some((r) => new RegExp(r).test(g)));

      if (!settled && !known && !counted) {
        unread.push(`${rel}: ${m[0]} with nothing behind it`);
      }
    }
  }

  // A screen that stops printing counts leaves this scan, and a scan that has
  // quietly stopped finding anything passes for the wrong reason.
  assert.ok(sites >= 10, `only ${sites} printed counts of a list — the scan is not scanning`);
  assert.deepEqual(unread, [], "a list counted on screen before the screen had read it");
});

/** The identifier the library total is printed from, read out of the render. */
function totalPrinted(): { name: string; at: number } {
  const m = /t\("dashboard\.totalPacks",\s*\{\s*count:\s*([^}]+?)\s*\}\s*\)/.exec(DASH);
  assert.ok(m, `${DASH_PATH} no longer prints dashboard.totalPacks — the scan has lost the header`);
  const name = m[1].trim();
  // The whole defect in one assertion. `packs.length` is the size of the array
  // this screen is holding, which is zero before the read and zero after a
  // failed one; the header speaks for the library, not for the array.
  assert.doesNotMatch(name, /\.length\b/,
    "the library total is printed from the size of the list in hand, which is 0 before the read and 0 after a failed one");
  assert.match(name, /^\w+$/, `the total is printed from ${name}, which this test cannot follow`);
  return { name, at: m.index };
}

test("the library total is a number nobody has until the library has been counted", () => {
  const { name } = totalPrinted();
  assert.match(
    DASH,
    new RegExp(String.raw`const \[${name},\s*${setterFor(name)}\]\s*=\s*useState<[^>]*\|\s*null>\(null\)`),
    `${name} does not start out unknown, so the header has a number before anything has been read`,
  );
});

test("the total is drawn only while it is known", () => {
  const { name, at } = totalPrinted();
  const guards = guardsAt(DASH, at);
  assert.ok(
    guards.some((g) => new RegExp(String.raw`\b${name}\s*!==\s*null`).test(g)),
    `the header prints ${name} without first checking that it is known: ${JSON.stringify(guards.map((g) => g.replace(/\s+/g, " ").slice(0, 80)))}`,
  );
});

test("the total becomes a number only for a read that landed in full", () => {
  const { name } = totalPrinted();
  const args = callsTo(DASH, setterFor(name));
  assert.ok(args.length >= 2, `only ${args.length} writes to ${name} — the scan has lost the loader`);

  // Exactly one of them counts the library, and it is conditioned on the read
  // both finishing and not failing. `complete` is false for a page that stopped
  // short and `error` is set for a read that never landed; either leaves the
  // rows in hand a prefix, and a prefix counted is a smaller library reported
  // as the student's whole one.
  const counting = args.filter((a) => /\.length\b/.test(a));
  assert.equal(counting.length, 1, `${counting.length} writes to ${name} count a list: ${JSON.stringify(counting)}`);
  const [arg] = counting;
  assert.match(arg, /\.complete\s*&&\s*!\s*\w+\.error/,
    `${name} is counted without checking that the read finished and did not fail: ${arg}`);
  // And the two branches are the right way round: the count on the side where
  // the read landed, nothing on the side where it didn't.
  assert.match(arg, /\?\s*\w+\.length\s*:\s*null\s*$/,
    `${name} is counted on the wrong branch: ${arg}`);
});

test("restarting the read puts the total back to not knowing", () => {
  const { name } = totalPrinted();
  const setter = setterFor(name);

  // What restarts the read is a write to the loader effect's dependency. A
  // total left over from the attempt that failed is the screen answering the
  // second read with the first one's conclusion — and the flag cannot be put
  // back inside the effect, so it has to be put back at every button that
  // starts one.
  // `router` rides along (the loader can send an unfinished signup to
  // /onboarding) and never changes, so the retry is still what reruns it.
  const deps = /,\s*\[reloadKey(?:, router)?\]\s*\)/;
  assert.match(DASH, deps, `${DASH_PATH}'s loader no longer reruns on reloadKey — the scan has lost the retry`);

  // The morning re-read keeps last night's total up on purpose while last
  // night's library is on screen: only the schedule is a day old, and the
  // loader replaces the total when the read lands. When last night's pack read
  // failed there is no library up and the total is unknown, and that case
  // has to go to Retry, which resets it (Retry's own restart is checked
  // below). tests/new-day-reload pins the rest of that callback.
  //
  // The same-day return, the call's second callback, keeps the total up as
  // well, and may because the bump is all it is: it clears no error, so a
  // library that never arrived stays behind its LoadFailed panel and the
  // stale total is drawn nowhere it was not already drawn. Exactly the bump
  // is what is exempt; a second statement in there puts this test back to
  // asking for the reset.
  const newDay = [...DASH.matchAll(
    /useNewDay\(\(\) => \{\s*if \(loadError === "loadFailed" && packs\.length === 0 && sharedPacks\.length === 0\) \{\s*retry\(\);\s*return;\s*\}(?:(?!\n  \}, \(\) => \{)[\s\S])*?\n  \}(?:, \(\) => \{\s*setReloadKey\(\(k\) => k \+ 1\);\s*\})?\);/g,
  )].map((n) => [n.index, n.index + n[0].length]);
  assert.equal(newDay.length, 1, `${DASH_PATH} no longer calls useNewDay in the shape this exemption was written for`);
  let restarts = 0;
  for (const m of DASH.matchAll(/\bsetReloadKey\s*\(/g)) {
    restarts++;
    if (newDay.some(([a, b]) => m.index > a && m.index < b)) continue;
    // The handler the restart is written in, and everything it does alongside.
    const start = DASH.lastIndexOf("{", m.index);
    const stop = DASH.indexOf("}", m.index);
    const handler = DASH.slice(Math.max(0, start), stop < 0 ? DASH.length : stop);
    assert.match(handler, new RegExp(String.raw`\b${setter}\s*\(\s*null\s*\)`),
      `a retry restarts the library read with ${name} still holding the last attempt's total`);
  }
  assert.ok(restarts >= 1, "no retry found — the scan is not scanning");
});
