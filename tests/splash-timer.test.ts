/**
 * The rule: the in-app splash shows the logo for at least 750 ms from the
 * moment the student asked for the page, and not for 750 ms after React has
 * finished hydrating it.
 *
 * The splash is in the server's HTML, so it has been on screen for the whole
 * download and hydrate before the wrapper's mount effect runs. That effect used
 * to start a fresh 750 ms there. Every signed-in hard load — the home-screen
 * icon, a reminder link, a reload — waited out its own load and then the full
 * splash again, with the page drawn underneath at opacity 0.
 *
 * And a second rule, which the first one broke when it landed alone: the
 * splash does not let go of a page whose words have not arrived. The server's
 * HTML is English; a Korean or Sinhala student's dictionary is a chunk fetched
 * after hydration. The 750 ms from hydration used to cover that fetch on a good
 * connection. Counted from navigation the wait was already spent, the page came
 * up at once, in English, and was relabelled under the student's eyes — 4 cold
 * loads in 6 in Korean on Fast 4G, 3 in 3 in Sinhala, 0 before.
 *
 * There is no DOM in this suite, so the rules are held in three places: the
 * arithmetic, on the helper; the wiring, by reading the wrapper; and the two
 * effects that take the splash down, lifted out of the wrapper as written and
 * run over a clock that only moves when the test moves it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { block, src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import {
  SPLASH_FADE_MS,
  SPLASH_MIN_MS,
  SPLASH_WORDS_WAIT_MS,
  sinceNavigation,
  splashTimers,
} from "../lib/splash-timer";

const WRAPPER = withoutComments(src("app/loading-wrapper.tsx"));

test("a load that hydrates at once still shows the logo for the full 750 ms", () => {
  assert.deepEqual(splashTimers(0), { exitIn: 750, doneIn: 1200 });
});

test("time already spent loading comes off the wait, not on top of it", () => {
  assert.deepEqual(splashTimers(500), { exitIn: 250, doneIn: 700 });
  assert.deepEqual(splashTimers(749), { exitIn: 1, doneIn: 451 });
});

test("a load that took longer than the splash starts the fade at once", () => {
  assert.deepEqual(splashTimers(750), { exitIn: 0, doneIn: 450 });
  assert.deepEqual(splashTimers(3000), { exitIn: 0, doneIn: 450 });
  assert.deepEqual(splashTimers(Number.MAX_SAFE_INTEGER), { exitIn: 0, doneIn: 450 });
});

test("the logo is never taken down before 750 ms from navigation", () => {
  for (let now = 0; now <= 2000; now += 7) {
    const { exitIn } = splashTimers(now);
    assert.ok(exitIn >= 0, `a negative wait at ${now} ms`);
    assert.ok(now + exitIn >= SPLASH_MIN_MS, `the fade would start ${now + exitIn} ms after navigation`);
    // …and not a millisecond later than it has to be.
    assert.equal(now + exitIn, Math.max(now, SPLASH_MIN_MS));
  }
});

test("the crossfade always runs in full, however late the page hydrated", () => {
  for (const now of [0, 1, 400, 749, 750, 751, 1200, 9000]) {
    const { exitIn, doneIn } = splashTimers(now);
    assert.equal(doneIn - exitIn, SPLASH_FADE_MS);
  }
  assert.equal(SPLASH_FADE_MS, 450);
  assert.equal(SPLASH_MIN_MS, 750);
});

test("a clock that says nothing useful gets the old, full wait", () => {
  for (const bad of [Number.NaN, -1, -5000, Number.NEGATIVE_INFINITY]) {
    assert.deepEqual(splashTimers(bad), { exitIn: 750, doneIn: 1200 }, `for ${bad}`);
  }
});

test("the time since navigation is the browser's own clock, and 0 without one", () => {
  const real = Object.getOwnPropertyDescriptor(globalThis, "performance");
  try {
    Object.defineProperty(globalThis, "performance", { configurable: true, value: { now: () => 1234.5 } });
    assert.equal(sinceNavigation(), 1234.5);
    Object.defineProperty(globalThis, "performance", { configurable: true, value: {} });
    assert.equal(sinceNavigation(), 0);
    Object.defineProperty(globalThis, "performance", { configurable: true, value: undefined });
    assert.equal(sinceNavigation(), 0);
  } finally {
    if (real) Object.defineProperty(globalThis, "performance", real);
  }
});

test("the wrapper's splash timers are the helper's, read off the navigation clock", () => {
  assert.match(
    WRAPPER,
    /const\s*\{\s*exitIn\s*,\s*doneIn\s*\}\s*=\s*splashTimers\(\s*sinceNavigation\(\)\s*\)/,
    "app/loading-wrapper.tsx no longer asks splashTimers(sinceNavigation()) how long to wait",
  );
  const exit = /setTimeout\(\s*\(\)\s*=>\s*setSplash\("exit"\)\s*,\s*([^)]+)\)/.exec(WRAPPER);
  const done = /setTimeout\(\s*\(\)\s*=>\s*setSplash\("done"\)\s*,\s*([^)]+)\)/.exec(WRAPPER);
  assert.notEqual(exit, null, 'no timer moves the splash to "exit"');
  assert.notEqual(done, null, 'no timer moves the splash to "done"');
  assert.equal(exit![1].trim(), "exitIn", "the fade starts on a wait that is not the helper's");
  assert.equal(done![1].trim(), "doneIn", "the splash unmounts on a wait that is not the helper's");
});

test("nothing else in the wrapper moves the splash on a clock of its own", () => {
  // Every setSplash call is one of the two timers above. A third, with its own
  // number, would be the hydration clock coming back.
  const calls = [...WRAPPER.matchAll(/setSplash\(\s*"(\w+)"\s*\)/g)].map((m) => m[1]);
  assert.deepEqual(calls.sort(), ["done", "exit"]);
  assert.equal(WRAPPER.match(/setSplash\(/g)?.length, 2);
});

// ── The two effects, run ───────────────────────────────────────────────────

/** `useEffect(() => {body}, [deps])` around `marker`: the body and the dependency list, as written. */
function effect(marker: string) {
  const at = WRAPPER.indexOf(marker);
  assert.ok(at > 0, `the wrapper no longer has ${JSON.stringify(marker)}`);
  const open = WRAPPER.lastIndexOf("useEffect(() => {", at);
  assert.ok(open > 0, `no effect around ${JSON.stringify(marker)}`);
  const body = block(WRAPPER, WRAPPER.indexOf("{", open));
  const deps = /^\s*,\s*\[([^\]]*)\]\s*\)/.exec(WRAPPER.slice(WRAPPER.indexOf("{", open) + body.length));
  assert.notEqual(deps, null, `the effect around ${JSON.stringify(marker)} has no dependency list`);
  return { body, deps: deps![1].split(",").map((d) => d.trim()).filter(Boolean) };
}

const LATE = effect("setWordsLate(true)");
const EXIT = effect('setSplash("exit")');

const NAMES = [
  "startedBehindSplash", "ready", "wordsSettled", "setTimeout", "clearTimeout", "setSplash", "setWordsLate",
  "splashTimers", "sinceNavigation", "SPLASH_WORDS_WAIT_MS",
];
const run = (() => {
  const js = ts.transpileModule(
    `exports.run = { late: (${NAMES.join(", ")}) => ${LATE.body}, exit: (${NAMES.join(", ")}) => ${EXIT.body} };`,
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } },
  ).outputText;
  const exported: { run?: Record<"late" | "exit", (...v: unknown[]) => void | (() => void)> } = {};
  new Function("exports", js)(exported);
  return exported.run!;
})();

/**
 * The wrapper's splash, with React played by hand: three state cells, the two
 * effects re-run when a dependency they name moved (cleanup first, as React
 * does), and a clock that stands still between `at()` calls. `hydratedAt` is
 * what `performance.now()` reads when the effects first run.
 */
function shell({ hydratedAt, path = "/dashboard" }: { hydratedAt: number; path?: string }) {
  let now = hydratedAt;
  let seq = 0;
  const timers = new Map<number, { due: number; fn: () => void }>();
  const state = { ready: false, wordsLate: false, splash: needsSplash(path) ? "show" : "done" };
  const startedBehindSplash = needsSplash(path);
  const seen: [number, string][] = [];
  const scope = (): Record<string, unknown> => ({
    startedBehindSplash,
    ready: state.ready,
    // As the wrapper derives it, read from the wrapper below.
    wordsSettled: state.ready || state.wordsLate,
    setTimeout: (fn: () => void, ms: number) => { timers.set(++seq, { due: now + ms, fn }); return seq; },
    clearTimeout: (id: number) => { timers.delete(id); },
    setSplash: (v: string) => { state.splash = v; seen.push([now, v]); },
    setWordsLate: (v: boolean) => { state.wordsLate = v; },
    splashTimers,
    sinceNavigation: () => now,
    SPLASH_WORDS_WAIT_MS,
  });
  const live = { late: { deps: null as unknown[] | null, undo: undefined as void | (() => void) }, exit: { deps: null as unknown[] | null, undo: undefined as void | (() => void) } };
  const commit = () => {
    for (const [key, eff] of [["late", LATE], ["exit", EXIT]] as const) {
      const s = scope();
      const deps = eff.deps.map((d) => s[d]);
      const cell = live[key];
      if (cell.deps && deps.every((v, k) => Object.is(v, cell.deps![k]))) continue;
      if (cell.undo) cell.undo();
      cell.deps = deps;
      cell.undo = run[key](...NAMES.map((n) => s[n]));
    }
  };
  commit();
  return {
    state,
    seen,
    /** Move the clock to `t` ms since navigation, firing what falls due on the way, each followed by a commit. */
    at(t: number) {
      for (;;) {
        const next = [...timers.entries()].filter(([, v]) => v.due <= t).sort((a, b) => a[1].due - b[1].due || a[0] - b[0])[0];
        if (!next) break;
        timers.delete(next[0]);
        now = Math.max(now, next[1].due);
        next[1].fn();
        commit();
      }
      now = t;
    },
    /** The provider's dictionary settled: the render that carries the words. */
    wordsArrive() { state.ready = true; commit(); },
    pending: () => timers.size,
  };
}
// The wrapper's own rule for which paths start behind the splash is
// tests/public-entry-pages.test.ts's; here two paths are enough.
const needsSplash = (path: string) => path !== "/";

test("the effects are the two this file runs, and depend on what it feeds them", () => {
  assert.deepEqual(LATE.deps, ["startedBehindSplash", "ready"]);
  assert.deepEqual(EXIT.deps, ["startedBehindSplash", "wordsSettled"]);
  assert.match(WRAPPER, /const \{ locale, t, ready \} = useI18n\(\);/, "the wrapper no longer asks the provider whether the words are in");
  assert.match(WRAPPER, /const wordsSettled = ready \|\| wordsLate;/);
  assert.match(WRAPPER, /const \[startedBehindSplash\] = useState\(!skipSplash\);/);
});

test("a page whose words have not arrived stays behind the logo, however long ago it was asked for", () => {
  // The reviewer's cold load: hydrated 5.5 s after navigation, Korean chunk
  // 0.8 s behind it. The 750 ms is long spent, and that alone must not let go.
  const s = shell({ hydratedAt: 5518 });
  s.at(5518 + 799);
  assert.deepEqual(s.seen, [], "the splash let go of an English page before the reader's dictionary landed");
  assert.equal(s.state.splash, "show");
  s.at(5518 + 800);
  s.wordsArrive();
  s.at(5518 + 800);
  assert.deepEqual(s.seen, [[6318, "exit"]], "the words were in and the splash still held");
  s.at(6318 + 449);
  assert.equal(s.state.splash, "exit");
  s.at(6318 + 450);
  assert.deepEqual(s.seen, [[6318, "exit"], [6768, "done"]]);
  assert.equal(s.pending(), 0, "a timer outlived the splash");
});

test("words that are in at once cost nothing: the exit is still 750 ms from navigation and no later", () => {
  // English, and a dictionary already in memory, settle in the provider's own
  // mount effect — the commit after the wrapper's.
  const fast = shell({ hydratedAt: 300 });
  fast.wordsArrive();
  fast.at(749);
  assert.deepEqual(fast.seen, []);
  fast.at(5000);
  assert.deepEqual(fast.seen, [[750, "exit"], [1200, "done"]]);

  const slow = shell({ hydratedAt: 1100 });
  slow.wordsArrive();
  slow.at(5000);
  assert.deepEqual(slow.seen, [[1100, "exit"], [1550, "done"]]);
  assert.equal(slow.pending(), 0, "the give-up timer was left armed after the words came");
});

test("words that land inside the 750 ms do not move the exit off it", () => {
  const s = shell({ hydratedAt: 200 });
  s.at(500);
  s.wordsArrive();
  s.at(5000);
  assert.deepEqual(s.seen, [[750, "exit"], [1200, "done"]]);
});

test("a dictionary that never answers is not a logo that never leaves", () => {
  const s = shell({ hydratedAt: 2000 });
  s.at(2000 + SPLASH_WORDS_WAIT_MS - 1);
  assert.deepEqual(s.seen, []);
  s.at(60_000);
  assert.deepEqual(s.seen, [[2000 + SPLASH_WORDS_WAIT_MS, "exit"], [2000 + SPLASH_WORDS_WAIT_MS + SPLASH_FADE_MS, "done"]]);
  // And when the chunk does turn up afterwards, the splash is not shown again.
  s.wordsArrive();
  s.at(120_000);
  assert.equal(s.seen.length, 2, "late words re-ran the exit");
  assert.equal(s.state.splash, "done");
  assert.equal(s.pending(), 0);
});

test("the wait for the words is never shorter than the 750 ms from hydration it replaced", () => {
  assert.ok(SPLASH_WORDS_WAIT_MS >= SPLASH_MIN_MS, "a slow connection would see English sooner than it did");
  assert.equal(SPLASH_WORDS_WAIT_MS, 3000);
});

test("a page with no splash starts no timer, words or no words", () => {
  const s = shell({ hydratedAt: 400, path: "/" });
  assert.equal(s.pending(), 0, "a public page armed the give-up");
  s.wordsArrive();
  assert.equal(s.pending(), 0, "a public page armed the splash exit");
  s.at(60_000);
  assert.deepEqual(s.seen, []);
  assert.equal(s.state.splash, "done");
});

test("what decides is how the document started, not the path it is on when the words land", () => {
  // A signed-out student's /dashboard is replaced onto /auth while the logo is
  // up; `skipSplash` is true from then on. Neither effect may read it.
  for (const eff of [LATE, EXIT]) {
    assert.doesNotMatch(eff.body, /skipSplash|pathname/, "the splash's exit asks about the path as it is now");
  }
});
