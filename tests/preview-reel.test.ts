/**
 * The hero panel that wouldn't hold still.
 *
 * The landing page's product demo restarts itself every nine seconds. The
 * marketing page wraps it in `MotionConfig reducedMotion="user"`, and that
 * looks like the accessibility answer until you notice what it covers: Framer
 * animates values, and the reel is not a value, it is a `setTimeout` rewriting
 * React state. So the setting a visitor turns on to make moving content stop
 * left the first thing on the first screen of the site moving anyway, with no
 * pause control anywhere on the page — WCAG 2.2 SC 2.2.2, on the hero.
 *
 * That is what the first group below is for. The rest is the reason the
 * schedule was pulled out of the component to be checked at all: a timeline
 * whose only witness is a browser is a timeline nobody reads. Driven here by a
 * fake clock, so a nine-second cycle costs nothing and a hundred of them are
 * affordable enough to ask what the reel is still holding on to after them.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { prefersReducedMotion } from "../lib/reduced-motion";
import {
  playReel,
  REEL_BEATS,
  REEL_CARDS,
  REEL_CYCLE_MS,
  REEL_END,
  REEL_LEAD_MS,
  REEL_STEPS,
  type Clock,
  type ReelFrame,
} from "../lib/preview-reel";
import { sources, src } from "./source-scan";
import { withoutComments, withoutCssComments } from "./strip-comments";

/**
 * A clock that keeps its own time, and remembers what it was asked to cancel.
 *
 * `cleared` is the interesting one. The version of this reel that lived inside
 * the component pushed every timer id it ever made into an array and removed
 * none of them, so what unmount cancelled grew for as long as the tab was
 * open. Counting the cancellations is how that shows up from outside without
 * the reel having to expose what it is holding.
 */
function fakeClock() {
  let now = 0;
  let nextId = 1;
  const live = new Map<number, { at: number; fn: () => void }>();
  const cleared: number[] = [];

  const clock: Clock = {
    setTimer(fn, ms) {
      const id = nextId++;
      live.set(id, { at: now + ms, fn });
      return id;
    },
    clearTimer(id) {
      cleared.push(id);
      live.delete(id);
    },
  };

  return {
    clock,
    cleared,
    /** Timers scheduled, not yet fired, not yet cancelled. */
    get live() { return live.size; },
    get now() { return now; },
    /** Run time forward, firing what falls due in the order it falls due. */
    advance(ms: number) {
      const end = now + ms;
      for (;;) {
        let due: [number, { at: number; fn: () => void }] | null = null;
        for (const entry of live) {
          if (entry[1].at <= end && (due === null || entry[1].at < due[1].at)) due = entry;
        }
        if (!due) break;
        live.delete(due[0]);
        now = due[1].at;
        due[1].fn();
      }
      now = end;
    },
  };
}

/**
 * Plays the reel on a fake clock and collects every frame it asks for.
 *
 * Forwarded field by field rather than spread: `live` is a getter, and
 * spreading it would read it once here and hand every assertion below the same
 * stale number.
 */
function run(reduced: boolean) {
  const shown: ReelFrame[] = [];
  const c = fakeClock();
  const stop = playReel({ show: (frame) => shown.push(frame), reduced, clock: c.clock });
  return {
    shown,
    stop,
    cleared: c.cleared,
    get live() { return c.live; },
    advance: (ms: number) => c.advance(ms),
  };
}

/**
 * Runs `fn` with a `window` that answers the reduced-motion query with `answer`.
 *
 * There is no DOM in this suite, which is the reason the media query is asked
 * behind a function at all — a `window.matchMedia` written inline in the reel
 * would be a branch nothing here could reach.
 */
function withMediaQuery<T>(answer: boolean, fn: () => T): T {
  const globals = globalThis as { window?: unknown };
  const had = "window" in globals;
  const before = globals.window;
  const asked: string[] = [];
  globals.window = {
    matchMedia: (query: string) => {
      asked.push(query);
      return { matches: answer };
    },
  };
  try {
    const out = fn();
    assert.deepEqual(asked, ["(prefers-reduced-motion: reduce)"],
      "the reel asked the wrong question, or didn't ask");
    return out;
  } finally {
    if (had) globals.window = before;
    else delete globals.window;
  }
}

// ── the setting that was being ignored ──────────────────────────────────────

test("the reel asks the device itself, and is not told by its caller", () => {
  // The component passes a `show` and nothing else. A reduced-motion flag
  // threaded in from the call site is a flag a second call site can forget,
  // and forgetting it is the bug — the panel was already wrapped in a
  // MotionConfig that reads as though it had been handled.
  const shown: ReelFrame[] = [];
  const c = fakeClock();
  withMediaQuery(true, () => playReel({ show: (f) => shown.push(f), clock: c.clock }));
  c.advance(REEL_CYCLE_MS * 20);
  assert.deepEqual(shown, [REEL_END]);
});

test("a device that hasn't asked for less motion still gets the reel", () => {
  const shown: ReelFrame[] = [];
  const c = fakeClock();
  withMediaQuery(false, () => playReel({ show: (f) => shown.push(f), clock: c.clock }));
  c.advance(REEL_LEAD_MS + REEL_CYCLE_MS - 1);
  assert.deepEqual(shown, REEL_BEATS.map((b) => b.frame));
});

test("no window is no answer, and no answer is not a preference", () => {
  // Server-side. Every caller is an effect, so this is unreachable in the app;
  // it is here so that becoming reachable is not a crash on a render.
  assert.equal(prefersReducedMotion(), false);
  assert.equal(withMediaQuery(true, prefersReducedMotion), true);
  assert.equal(withMediaQuery(false, prefersReducedMotion), false);
});

test("reduced motion is shown the finished pack, once", () => {
  const r = run(true);
  r.advance(REEL_CYCLE_MS * 20);
  assert.deepEqual(r.shown, [REEL_END],
    "a visitor who asked for reduced motion watched the hero restart every nine seconds");
});

test("reduced motion leaves nothing running", () => {
  const r = run(true);
  r.advance(REEL_CYCLE_MS * 20);
  // Not a tidiness point: anything still scheduled is content that is going to
  // move again, and there is no control on that page to stop it with.
  assert.equal(r.live, 0);
});

test("the still image is the reel's own ending, not a second copy of it", () => {
  // If these ever disagree, reduced motion shows something the reel never
  // arrives at — a half-dealt pack presented as the finished one.
  assert.deepEqual(REEL_END, REEL_BEATS[REEL_BEATS.length - 1].frame);
  assert.deepEqual(REEL_END, { phase: 3, stepCount: 0, cardCount: REEL_CARDS });
});

test("nothing is shown before the lead-in", () => {
  // The page is server-rendered and the server can't read a media query, so the
  // first frame has to arrive after mount. Showing it sooner is a hydration
  // mismatch for exactly the visitors this is for.
  for (const reduced of [true, false]) {
    const r = run(reduced);
    r.advance(REEL_LEAD_MS - 1);
    assert.deepEqual(r.shown, [], `reduced=${reduced}`);
    r.advance(1);
    assert.equal(r.shown.length, 1);
  }
});

// ── the schedule itself ─────────────────────────────────────────────────────

test("one pass plays every beat, in order", () => {
  const r = run(false);
  r.advance(REEL_LEAD_MS + REEL_CYCLE_MS - 1);
  assert.deepEqual(r.shown, REEL_BEATS.map((b) => b.frame));
});

test("the story is told forwards", () => {
  const frames = REEL_BEATS.map((b) => b.frame);
  for (let i = 1; i < frames.length; i++) {
    assert.ok(frames[i].phase >= frames[i - 1].phase,
      `beat ${i} goes back to phase ${frames[i].phase}`);
  }
  // Counts only ever climb within the phase that owns them, and never past what
  // the component has content for — it slices its arrays by these.
  assert.deepEqual(frames.filter((f) => f.phase === 2).map((f) => f.stepCount), [0, 1, 2, 3]);
  assert.deepEqual(frames.filter((f) => f.phase === 3).map((f) => f.cardCount), [0, 1, 2, 3, 4]);
  assert.equal(REEL_STEPS, 3);
  for (const f of frames) {
    assert.ok(f.stepCount <= REEL_STEPS && f.cardCount <= REEL_CARDS);
  }
});

test("the beats are ordered and all land inside one cycle", () => {
  let last = -1;
  for (const beat of REEL_BEATS) {
    assert.ok(beat.at > last || beat.at === 0, `beat at ${beat.at} is out of order`);
    assert.ok(beat.at < REEL_CYCLE_MS, `beat at ${beat.at} falls after the cycle restarts`);
    last = beat.at;
  }
  assert.equal(REEL_BEATS[0].at, 0);
});

test("it starts over, and starts over the same way", () => {
  const r = run(false);
  r.advance(REEL_LEAD_MS + REEL_CYCLE_MS * 3 - 1);
  const once = REEL_BEATS.map((b) => b.frame);
  assert.deepEqual(r.shown, [...once, ...once, ...once]);
});

// ── what it holds on to ─────────────────────────────────────────────────────

test("a reel left running holds a fixed number of timers, not a growing one", () => {
  const r = run(false);
  let peak = 0;
  for (let i = 0; i < 100; i++) {
    r.advance(REEL_CYCLE_MS);
    peak = Math.max(peak, r.live);
  }
  // One per beat after the first, plus the one that restarts it. The array this
  // replaces would be at 500 by here.
  assert.ok(peak <= REEL_BEATS.length, `${peak} timers outstanding after a hundred cycles`);
});

test("stopping it cancels what is pending and nothing else", () => {
  const r = run(false);
  for (let i = 0; i < 100; i++) r.advance(REEL_CYCLE_MS);
  const seen = r.shown.length;
  r.stop();

  assert.equal(r.live, 0);
  assert.ok(r.cleared.length <= REEL_BEATS.length,
    `unmount cancelled ${r.cleared.length} timers — spent ids are being kept`);
  r.advance(REEL_CYCLE_MS * 5);
  assert.equal(r.shown.length, seen, "a stopped reel went on setting state");
});

test("stopping it twice is not an error, and stopping it before it starts works too", () => {
  const early = run(false);
  early.stop();
  early.advance(REEL_CYCLE_MS * 5);
  assert.deepEqual(early.shown, []);

  const r = run(true);
  r.advance(REEL_CYCLE_MS);
  r.stop();
  r.stop();
  assert.equal(r.live, 0);
});

// ── and that it stays out of the component ──────────────────────────────────

test("the landing page has no reel timing of its own left", () => {
  const page = withoutComments(src("app/landing-page.tsx"));
  // A second copy of the schedule is how the reduced-motion question came to be
  // asked in one place and not the other in the first place.
  assert.doesNotMatch(page, /setInterval\s*\(/,
    "the hero reel is scheduled in lib/preview-reel.ts, where the reduced-motion branch is");
  assert.match(page, /playReel\s*\(/);
  // Anti-vacuity: the assertions above all pass against an empty file.
  assert.ok(page.length > 10_000, "the scan is reading the wrong file");
});

test("the reduced-motion question has one spelling", () => {
  // Two spellings of it is how a third came to be missing. The reel sat inside
  // a `MotionConfig reducedMotion="user"` and the confetti had its own
  // matchMedia call, and between them the panel looked answered for.
  const asking = sources()
    .filter(([, code]) => /prefers-reduced-motion/.test(withoutComments(code)))
    .map(([rel]) => rel);
  assert.deepEqual(asking, ["lib/reduced-motion.ts"]);

  // And the one spelling is the narrow query. `(prefers-reduced-motion)` on its
  // own matches any value of the feature, `no-preference` included, which is
  // every visitor — it would turn the app's motion off for all of them.
  const only = withoutComments(src("lib/reduced-motion.ts"));
  assert.match(only, /\(prefers-reduced-motion:\s*reduce\)/);
  assert.doesNotMatch(only, /\(prefers-reduced-motion\)/);
});

test("everything that moves on its own without Framer asks it", () => {
  // Three things in the app animate outside `MotionConfig`'s reach: the
  // confetti burst paints a canvas from a rAF loop, the hero reel drives React
  // state off timers, and /try's sample reveal paces the canned pack's title
  // and cards off timers the way a real stream arrives — every pause collapsing
  // to nothing under reduced motion. Those are the three, and all three have
  // to be here. A fourth one arriving is meant to fail this — it is the review,
  // not a nuisance.
  //
  // The fourth, reviewed: components/still-motion.tsx asks too, and it is not
  // a fourth thing moving. It is the hero reel's kit deciding whether to fetch
  // `motion` at all, because the reel's own question used to be put only after
  // that download — so a reader who had asked for less motion got an empty
  // hero until a library they would never see move had arrived.
  //
  // The fifth, reviewed (w66): components/whiteboard/WhiteboardView.tsx is a
  // real fourth thing moving. The tutor's whiteboard draws its strokes off a
  // rAF clock of its own, and asks once on mount; under reduced motion each
  // step is shown whole and nothing animates (tests/whiteboard-render.test.ts).
  const declaredIn = "lib/reduced-motion.ts";
  const asking = sources()
    .filter(([rel]) => rel !== declaredIn)
    .filter(([, code]) => /prefersReducedMotion\s*\(\s*\)/.test(withoutComments(code)))
    .map(([rel]) => rel)
    .sort();
  assert.deepEqual(asking, [
    "app/try/page.tsx",
    "components/Confetti.tsx",
    "components/still-motion.tsx",
    "components/whiteboard/WhiteboardView.tsx",
    "lib/preview-reel.ts",
  ]);
});

test("the CSS keyframes stop for the same setting, in the same words", () => {
  // The third place the question is put, and the one that made the reel's
  // omission so easy to miss: the app has around thirty `infinite` keyframe
  // animations — the aurora behind the hero, the logo marquee, the splash
  // rings, the voice tutor's orbit, every skeleton shimmer and spinner — and
  // this block already stopped all of them. Between it and MotionConfig the
  // landing page looked entirely covered, and the one moving thing that was
  // neither a keyframe nor a Framer value went on moving. Nothing else in the
  // suite reads this file, so without this the block is a comment nobody would
  // miss until a visitor did.
  // Through the stripper, not raw: a block commented out is a block that isn't
  // there, and a guard that reads its own subject's comments passes on the one
  // change it exists to catch.
  const css = withoutCssComments(src("app/globals.css"));
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  // The bare feature query would match `no-preference` too, i.e. everyone —
  // the same mistake lib/reduced-motion.ts is guarded against above, in the
  // language where it would silently flatten the whole app instead.
  assert.doesNotMatch(css, /@media\s*\(prefers-reduced-motion\)/);

  // Duration alone leaves an `infinite` animation restarting forever, just
  // faster. Both, or the block does nothing for the thirty that repeat.
  const block = /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[\s\S]*?\n\}/.exec(css)?.[0] ?? "";
  assert.match(block, /animation-duration:\s*[^;]*!important/);
  assert.match(block, /animation-iteration-count:\s*1\s*!important/);
});
