/**
 * The signed-in home's Retry button, and the answer it gave itself.
 *
 * The home reads four tables on mount. supabase-js reports a dropped read in
 * `error` rather than by throwing, so a failed read arrives as zero packs, zero
 * cards and an empty session history — and the hero, whose own comment says so,
 * refuses to speak from them. It draws "we couldn't load this" and a Retry
 * button instead, the ring beside it stands down, and the rail prints "—" where
 * the streak and the two library totals would be.
 *
 * The handler behind that button was:
 *
 *     const retry = () => { setLoadFailed(false); setReloadKey((k) => k + 1); };
 *
 * The first line is a claim; the second is the work that might one day justify
 * it. In that order the screen answers a read it has not performed. The banner
 * vanishes on mousedown and the live hero comes back — over the failed read's
 * leftovers, because nothing else was reset. `dueCount` is still 0, so the
 * heading is not the due-cards one; `packsCount` is still `null`, so it is not
 * the first-pack one either; what is left is "You're all clear!" with "you're
 * ahead" under it and a progress ring filled to 100%, because a goal of
 * "clear what's due" is met by definition when the read that would have said
 * what was due is the one that failed. Beside it the rail is still showing
 * dashes for the streak and the packs built — one panel answering the same
 * dropped read two different ways — and the Retry button is gone, so a student
 * whose second attempt is still in flight has no evidence anything is running
 * and no way to ask again.
 *
 * All of that for the length of one round trip on a connection that has just
 * failed, which is not a short one, and until the read settles it is what the
 * screen says. The two sentences it says are the exact two the hero exists to
 * avoid: "all clear" sends a student away for the day and breaks the streak
 * they came back for.
 *
 * The rule, in one line: **a screen that could not read the student's data goes
 * on saying so until a later read answers.** Pressing Retry starts a read; it
 * does not answer one. Three consequences, and this file checks each:
 *
 *  1. Only a settled read may change what the screen claims to know. A click
 *     may not, and neither may anything about the history before it —
 *     `readSettled` therefore takes the outcome and no previous state.
 *  2. A click establishes exactly one thing: a read is running. That is worth
 *     recording only because it is what stops the screen offering to start a
 *     second one, and the control standing down is the student's only signal
 *     that the click landed, on a screen that is otherwise holding still.
 *  3. Every claim the flag gates stays gated for the whole round trip — the
 *     heading, the sub, the ring — because the flag never went down.
 *
 * Checked two ways. The machine in lib/reload-state.ts is run against a seeded
 * corpus of click-and-settle sequences, generated from an independently written
 * model of the rule above and scored to prove the sequences actually reach the
 * window the defect lived in; each step is also run through a reconstruction of
 * the old handler, and the count of steps on which the two disagree is asserted
 * from below, so the corpus is known to be exercising the bug and not merely
 * agreeing with itself. The screen is checked by shape: that its failure flag
 * is derived from the machine rather than stored, that the click handler
 * touches nothing but the machine's own click event, and that the banner and
 * the ring are still on opposite sides of it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  BEFORE_FIRST_READ,
  readSettled,
  pressedRetry,
  saysItCouldNotRead,
  offersRetry,
  type ReloadState,
} from "../lib/reload-state";
import { src, guardsAt } from "./source-scan";
import { withoutComments } from "./strip-comments";

const HOME = withoutComments(src("app/signed-in-home.tsx"));

// ── The rule ───────────────────────────────────────────────────────────────

/**
 * Seeded so a failing sequence is reproducible from its index alone.
 *
 * Warmed by twelve discarded draws: a bare LCG's first output is very nearly
 * linear in its seed, so seeding 0…N and reading one value hands back N numbers
 * from one narrow band and every generated session takes the same branch.
 */
function lcg(seed: number): () => number {
  let s = (seed ^ 0x5e3d17b9) >>> 0;
  const next = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
  for (let i = 0; i < 12; i++) next();
  return next;
}

/**
 * One thing that can happen to this screen.
 *
 * `press` is the student clicking a Retry button that is on screen. `ghost` is
 * a click that reaches the handler anyway with a read already running — the
 * second tap of a double-tap, a keyboard repeat, a pointer event queued behind
 * the re-render that took the button away. `idle` is a step in which nothing
 * happens, which is most of a bad evening. All three have to be safe, and only
 * one of them may do anything.
 */
type Event = { kind: "press" } | { kind: "ghost" } | { kind: "idle" } | { kind: "settle"; failed: boolean };

/**
 * The rule, written out again as a plain description of the world, so the
 * machine under test has something to be checked against that was not derived
 * from it.
 *
 * Two facts, and neither is a copy of the implementation's fields: `lastAnswer`
 * is the outcome of the most recently *settled* read — the only thing anybody
 * has actually learned about this student's data — and `inFlight` is whether a
 * read has been dispatched and not yet come back.
 */
type World = { lastAnswer: "unread" | "ok" | "failed"; inFlight: boolean };

function step(w: World, e: Event): World {
  switch (e.kind) {
    // A read finished. Whatever it says is now the whole of what is known.
    case "settle":
      return { lastAnswer: e.failed ? "failed" : "ok", inFlight: false };
    // A click on a button that is being offered: one read is dispatched, and
    // nothing is learned by clicking.
    case "press":
      return w.inFlight ? w : { lastAnswer: w.lastAnswer, inFlight: true };
    // A tap that landed while a read was running, and time passing. By
    // construction neither is news.
    case "ghost":
    case "idle":
      return w;
  }
}

/** What the screen is entitled to say, from the world alone. */
const worldSaysItCouldNotRead = (w: World) => w.lastAnswer === "failed";
const worldOffersRetry = (w: World) => w.lastAnswer === "failed" && !w.inFlight;

/**
 * The handler as it was, reconstructed so the corpus can be scored against it.
 *
 * Same shape as `pressedRetry`, one line different, and that line is the whole
 * defect: it puts the failure down at the moment of the click.
 */
function pressedRetry_asItWas(): ReloadState {
  return { failed: false, reading: true };
}

type Session = { events: Event[] };

/**
 * Sessions generated against the world, not against the machine, so an event
 * is only produced when it is one the student could actually cause: a `press`
 * is only emitted while a button is genuinely on screen, and a `settle` only
 * while a read is genuinely running.
 *
 * The shape of the draw matters as much as the length. `settle` is made
 * reluctant — a read that comes back instantly never leaves the screen in the
 * state the defect lived in — and a settled read is biased towards failing
 * again, because the student most likely to press Retry twice is the one whose
 * connection is still down, and that student is who this rule is for.
 */
const SESSIONS: Session[] = Array.from({ length: 320 }, (_, i) => {
  const rnd = lcg(i);
  const events: Event[] = [];
  const len = 4 + Math.floor(rnd() * 12);
  let w: World = { lastAnswer: "unread", inFlight: true };
  // How stubborn this student's connection is, drawn once per session, so some
  // sessions are a single failure and a fix and others are a long bad evening.
  const failAgain = 0.25 + rnd() * 0.65;
  for (let n = 0; n < len; n++) {
    let e: Event;
    const r = rnd();
    if (w.inFlight) e = r < 0.62 ? { kind: "settle", failed: rnd() < failAgain } : { kind: "ghost" };
    else if (worldOffersRetry(w)) e = r < 0.82 ? { kind: "press" } : { kind: "idle" };
    else e = { kind: "idle" };
    events.push(e);
    w = step(w, e);
  }
  return { events };
});

test("a click starts a read; only the read answers it", () => {
  // Every session, replayed a step at a time, with the machine and the
  // independent model of the rule required to agree at every point.
  let sessionsWithAPress = 0;
  let pressesWhileFailed = 0;
  let retriesThatFailedAgain = 0;
  let retriesThatRecovered = 0;
  let ghostsWhileReading = 0;
  let stepsBlindAfterAFailure = 0;
  let endedMidRead = 0;
  let threeRetriesDeep = 0;
  let wouldHaveLied = 0;

  SESSIONS.forEach(({ events }, i) => {
    let state = BEFORE_FIRST_READ;
    let w: World = { lastAnswer: "unread", inFlight: true };
    // The same replay through the old handler, so the corpus can be shown to
    // reach the states the two disagree about.
    let asItWas = BEFORE_FIRST_READ;
    let presses = 0;

    events.forEach((e, n) => {
      const where = `session ${i} step ${n} (${e.kind})`;
      const before = w;

      // `idle` is time passing, so nothing is dispatched for it. A `ghost` is
      // a real click that reached the handler, so it runs through the handler
      // exactly as a press does — which is the point: the two are the same call
      // and the machine is what makes one of them harmless.
      state = e.kind === "settle" ? readSettled(e.failed)
        : e.kind === "idle" ? state
        : pressedRetry(state);
      asItWas = e.kind === "settle" ? readSettled(e.failed)
        : e.kind === "idle" ? asItWas
        : pressedRetry_asItWas();
      w = step(w, e);

      // 1. The machine tracks the rule, both facts, every step.
      assert.equal(saysItCouldNotRead(state), worldSaysItCouldNotRead(w),
        `${where}: the screen and the rule disagree about whether the read failed`);
      assert.equal(state.reading, w.inFlight,
        `${where}: the screen and the rule disagree about whether a read is running`);

      // 2. A click never changes what the screen claims to know. Stated
      //    against the step before it rather than against the model, so it
      //    holds even if both were wrong together.
      if (e.kind !== "settle") {
        assert.equal(saysItCouldNotRead(state), worldSaysItCouldNotRead(before),
          `${where}: a click changed what the screen claims about the student's data`);
      }

      // 3. The control is offered exactly when there is a failure to retry and
      //    nothing already retrying — never over a read in flight, and never
      //    on a screen that is not admitting anything went wrong.
      assert.equal(offersRetry(state), worldOffersRetry(w), `${where}: the Retry button is in the wrong place`);
      if (offersRetry(state)) {
        assert.equal(saysItCouldNotRead(state), true, `${where}: Retry offered on a screen claiming nothing failed`);
        assert.equal(state.reading, false, `${where}: Retry offered over a read already running`);
      }

      // 4. A double-tap is one read.
      assert.deepEqual(pressedRetry(pressedRetry(state)), pressedRetry(state),
        `${where}: a second tap does something the first did not`);

      // Scoring.
      if (e.kind === "press") {
        presses++;
        pressesWhileFailed++;
        if (presses === 3) threeRetriesDeep++;
      }
      if (e.kind === "ghost" && before.inFlight) ghostsWhileReading++;
      if (e.kind === "settle" && before.lastAnswer === "failed" && e.failed) retriesThatFailedAgain++;
      if (e.kind === "settle" && before.lastAnswer === "failed" && !e.failed) retriesThatRecovered++;
      // The window the defect lived in: the read has failed, another is in
      // flight, and nothing new is known. This is the whole of what the old
      // handler got wrong, and the count is what proves the corpus goes there.
      if (w.lastAnswer === "failed" && w.inFlight) {
        stepsBlindAfterAFailure++;
        if (!saysItCouldNotRead(asItWas)) wouldHaveLied++;
      }
    });

    if (events.some((e) => e.kind === "press")) sessionsWithAPress++;
    if (w.inFlight) endedMidRead++;
  });

  // Discrimination: the corpus is only worth anything if it reaches these.
  // Measured, in the order asserted: 182, 391, 230, 97, 406, 64, 55, 594, 594.
  // Every floor is set below what the corpus actually produces, so a generator
  // that drifts away from the shapes this rule is about fails here rather than
  // quietly passing a suite that no longer presses the button.
  assert.ok(sessionsWithAPress >= 150, `only ${sessionsWithAPress} sessions contain a Retry press`);
  assert.ok(pressesWhileFailed >= 250, `only ${pressesWhileFailed} presses in the whole corpus`);
  assert.ok(retriesThatFailedAgain >= 100, `only ${retriesThatFailedAgain} retries failed a second time`);
  assert.ok(retriesThatRecovered >= 60, `only ${retriesThatRecovered} retries came back with the data`);
  assert.ok(ghostsWhileReading >= 100, `only ${ghostsWhileReading} clicks landed while a read was running`);
  assert.ok(endedMidRead >= 25, `only ${endedMidRead} sessions end with a read still in flight`);
  assert.ok(threeRetriesDeep >= 20, `only ${threeRetriesDeep} sessions reach a third Retry`);
  // And the corpus is known to exercise the defect rather than agree with
  // itself: this many steps sit in the window where the old handler had the
  // screen claiming it knew the student's day and the rule says it did not.
  assert.ok(stepsBlindAfterAFailure >= 250, `only ${stepsBlindAfterAFailure} steps sit after a failure with a read in flight`);
  assert.ok(wouldHaveLied >= 250, `the old handler would only have lied on ${wouldHaveLied} steps`);
});

test("a read that has not come back is not an answer, however long it takes", () => {
  // The scenario in the header, spelled out: a student with a library behind
  // them, a dropped read, a press, and a second read that hangs.
  const failed = readSettled(true);
  assert.equal(saysItCouldNotRead(failed), true);
  assert.equal(offersRetry(failed), true, "the button is there to be pressed");

  const pressed = pressedRetry(failed);
  assert.equal(saysItCouldNotRead(pressed), true,
    "pressing Retry put the failure down before the read that would justify it came back");
  assert.equal(offersRetry(pressed), false, "a second read is not offered over the first");

  // However many times it is tapped, and however long it hangs.
  let hung = pressed;
  for (let i = 0; i < 20; i++) hung = pressedRetry(hung);
  assert.deepEqual(hung, pressed, "twenty taps are still one read");
  assert.equal(saysItCouldNotRead(hung), true);

  // Only the read answers, and it answers completely: a screen that failed
  // this morning is not still failing this afternoon.
  assert.deepEqual(readSettled(false), { failed: false, reading: false });
  assert.equal(saysItCouldNotRead(readSettled(false)), false, "a successful read is not overridden by an old failure");
  assert.equal(offersRetry(readSettled(false)), false, "nothing to retry once the read landed");
});

// ── The screen ─────────────────────────────────────────────────────────────

test("the home's failure flag is derived from the machine, not stored beside it", () => {
  assert.match(HOME, /const \[load, setLoad\] = useState<ReloadState>\(BEFORE_FIRST_READ\);/,
    "the home holds the machine's state");
  assert.match(HOME, /const loadFailed = saysItCouldNotRead\(load\);/,
    "and reads its one sentence off it rather than keeping a second copy");
  // The second copy is the thing that made the defect writable: a `useState`
  // boolean has a setter, and a setter beside a click handler gets called from
  // one. There is nothing left in this file that can put the failure down.
  assert.doesNotMatch(HOME, /setLoadFailed/, "nothing may set the failure flag directly");
});

test("the click handler starts a read and claims nothing", () => {
  const at = HOME.indexOf("const retry = () => {");
  assert.notEqual(at, -1, "the home still has a retry handler");
  const body = HOME.slice(at, HOME.indexOf("};", at));

  assert.match(body, /setLoad\(pressedRetry\);/, "the click is dispatched as the machine's click event");
  assert.match(body, /setReloadKey\(\(k\) => k \+ 1\);/, "and it starts the read");

  // Everything the handler is not allowed to do. `pressedRetry` is the only
  // state the click may write, and it is the only one of the machine's two
  // events that cannot lower the failure — so a handler holding a `readSettled`
  // call is a click answering its own read by another spelling.
  assert.equal([...body.matchAll(/setLoad\(/g)].length, 1, "the click writes the machine's state exactly once");
  assert.doesNotMatch(body, /readSettled/, "a click is not a settled read");
  assert.doesNotMatch(body, /false/, "nothing in this handler is set to false");
  // And a read only ever settles from inside the effect that performed one.
  const settles = [...HOME.matchAll(/setLoad\(readSettled\(/g)].map((m) => m.index ?? 0);
  assert.equal(settles.length, 2, "the success path and the catch, and nowhere else");
  for (const s of settles) assert.ok(s < at, "a read settles inside the effect, above the handler");
});

test("every claim the flag gates is still on the far side of it", () => {
  // The banner and the ring cannot both be on screen: one says the numbers are
  // unknown and the other draws them. Asked through the guards actually
  // enclosing each, so a gate moved or loosened is caught rather than a string
  // matched somewhere else in the file.
  const banner = guardsAt(HOME, HOME.indexOf("<LoadFailed"));
  assert.ok(banner.some((g) => /\bloadFailed\b/.test(g)), `the banner is not gated on the read: ${banner[0]}`);

  const ring = guardsAt(HOME, HOME.indexOf("<ProgressRing"));
  assert.ok(ring.some((g) => /!loadFailed/.test(g)), `the ring is not gated on the read: ${ring[0]}`);

  // The heading and its sub are the two sentences the defect printed. Both sit
  // under the same guard as the banner, on the other branch of it.
  // The sub is chosen in lib/home-hero-sub.ts since w49, so the claim on this
  // screen is the one place that draws its answer.
  for (const claim of ["home.allClearHeading", "t(heroSub.key, heroSub.vars)", "home.dueHeading"]) {
    assert.ok(HOME.includes(claim), `${claim} is gone from the home; this guard would be reading the top of the file`);
    const guards = guardsAt(HOME, HOME.indexOf(claim));
    assert.ok(guards.some((g) => /\bloadFailed\b/.test(g)), `${claim} is stated without asking whether the read worked`);
  }
});

test("the Retry button stands down while the read it started is running", () => {
  assert.match(HOME, /<LoadFailed onRetry=\{offersRetry\(load\) \? retry : undefined\} \/>/,
    "the button is offered through the machine, not unconditionally");
  // `LoadFailed` draws no button at all when `onRetry` is absent, which is what
  // makes this the whole of the change: the message stays, the button goes.
  const banner = withoutComments(src("components/LoadFailed.tsx"));
  assert.match(banner, /onRetry\?: \(\) => void/, "the banner's retry is optional");
  assert.match(banner, /\{onRetry && \(/, "and it draws nothing when it is not given one");
});
