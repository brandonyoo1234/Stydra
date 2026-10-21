/**
 * The whiteboard's clock maths (components/whiteboard/timeline.ts, w66).
 *
 * The board's timing is the contract's (lib/whiteboard/types.ts: strokeMs,
 * TIMING, stepMs), because w67 times speech by the same numbers: a step's
 * timeline must end exactly at stepMs. A driven step stretches within 0.6x to
 * 2.5x and never draws less than the speech has said; reduced motion draws
 * every stroke whole; and a driven board's presses change nothing on the
 * board itself.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { stepMs, TIMING } from "../lib/whiteboard/types";
import {
  DRIVE_SCALE,
  REDUCED_STEP_MS,
  drawnMs,
  driveScale,
  frameOf,
  press,
  stepEndMs,
  stepTimeline,
  stillAt,
  strokeProgress,
  type Clock,
} from "../components/whiteboard/timeline";
import { ALL, GRAPH } from "./whiteboard-laid-fixtures";

const steps = Object.values(ALL).flatMap((b) => b.steps);

test("a step's timeline ends exactly at stepMs, its strokes in order with the contract's gaps", () => {
  for (const step of steps) {
    const tl = stepTimeline(step);
    assert.equal(tl.total, stepMs(step));
    const slots = tl.pieces.flat();
    const last = slots[slots.length - 1];
    assert.equal(last.start + last.ms, stepMs(step), `step ${step.n}: the last stroke does not end the step`);
    for (let i = 1; i < slots.length; i++) assert.ok(slots[i].start >= slots[i - 1].start + slots[i - 1].ms);
  }
  const tl = stepTimeline(GRAPH.steps[1]);
  const [curve, dot] = tl.pieces[0];
  assert.equal(dot.start, curve.start + curve.ms + TIMING.strokeGapMs);
  const asymptote = tl.pieces[1][0];
  const lastDot = tl.pieces[0][2];
  assert.equal(asymptote.start, lastDot.start + lastDot.ms + TIMING.pieceGapMs);
  assert.equal(dot.ms, TIMING.dotMs);
});

test("a driven step is stretched to its speech, clamped at 0.6x and 2.5x", () => {
  assert.deepEqual(DRIVE_SCALE, { min: 0.6, max: 2.5 });
  assert.equal(driveScale(1000, 1500), 1.5);
  assert.equal(driveScale(1000, 100), 0.6);
  assert.equal(driveScale(1000, 600), 0.6);
  assert.equal(driveScale(1000, 599), 0.6);
  assert.equal(driveScale(1000, 2500), 2.5);
  assert.equal(driveScale(1000, 9000), 2.5);
  assert.equal(driveScale(1000, undefined), 1);
  assert.equal(driveScale(1000, Number.NaN), 1);
  assert.equal(driveScale(0, 3000), 1, "a step with no drawing time is not scaled");
  for (const step of steps) {
    const base = stepMs(step);
    for (const d of [1, base * 0.3, base, base * 4, 60_000]) {
      const s = driveScale(base, d);
      assert.ok(s >= 0.6 && s <= 2.5, `scale ${s} for ${d} over ${base}`);
    }
  }
});

test("the drawing never lags the speech: a fraction of 0.5 draws at least half the step", () => {
  for (const step of steps) {
    const base = stepMs(step);
    for (const scale of [0.6, 1, 2.5]) {
      for (const elapsed of [0, base * 0.1, base * 0.4]) {
        assert.ok(drawnMs(base, elapsed, scale, 0.5) >= base / 2, `scale ${scale}, elapsed ${elapsed}`);
      }
    }
    assert.equal(drawnMs(base, 0, 2.5, 1), base);
    assert.equal(drawnMs(base, base * 10, 1, 0), base, "the drawing overruns the step");
    assert.ok(Math.abs(drawnMs(base, base * 0.5, 2.5) - base * 0.2) < 1e-9, "the clock is not scaled");
    assert.equal(drawnMs(base, 0, 1, 7), base, "a fraction over 1 overruns");
    assert.equal(drawnMs(base, 0, 1, -1), 0);
  }
});

test("reduced motion draws every stroke whole, and holds a playing step at least 1.5 s", () => {
  for (const step of steps) {
    const tl = stepTimeline(step);
    for (const row of frameOf(tl, 0, { reduced: true })) for (const p of row) assert.equal(p, 1);
    for (const row of frameOf(tl, 0, { whole: true })) for (const p of row) assert.equal(p, 1);
    const base = stepMs(step);
    assert.equal(stepEndMs(base, 1, true), Math.max(base, REDUCED_STEP_MS));
    assert.equal(stepEndMs(base, 2, false), base * 2);
  }
  const tl = stepTimeline(GRAPH.steps[1]);
  const first = frameOf(tl, 0);
  assert.ok(first.flat().every((p) => p === 0), "a step starts drawn");
  assert.ok(frameOf(tl, tl.total).flat().every((p) => p === 1), "a step ends half drawn");
});

test("a stroke's progress is 0 before it, 1 after it and linear through it", () => {
  const slot = { start: 100, ms: 200 };
  assert.equal(strokeProgress(slot, 50), 0);
  assert.equal(strokeProgress(slot, 100), 0);
  assert.equal(strokeProgress(slot, 200), 0.5);
  assert.equal(strokeProgress(slot, 300), 1);
  assert.equal(strokeProgress(slot, 900), 1);
});

test("presses on the board's own clock; a driven board's presses change nothing", () => {
  const still = stillAt(1, 3);
  assert.deepEqual(still, { step: 1, phase: "still", elapsed: 0, run: 0 });
  // Play on a step shown whole draws that step from its start.
  let r = press(still, false, "play", 3, false);
  assert.equal(r.clock.step, 1);
  assert.equal(r.clock.phase, "drawing");
  assert.equal(r.playing, true);
  // Play after a step ended goes on, and from the last wraps to step 1.
  const ended: Clock = { step: 2, phase: "ended", elapsed: 900, run: 4 };
  assert.equal(press(ended, false, "play", 3, false).clock.step, 3);
  assert.equal(press({ ...ended, step: 3 }, false, "play", 3, false).clock.step, 1);
  // Pause freezes where it is.
  const drawing: Clock = { step: 2, phase: "drawing", elapsed: 400, run: 5 };
  r = press(drawing, true, "pause", 3, false);
  assert.deepEqual(r, { clock: drawing, playing: false });
  // Previous and next stop at the ends; paused they show the step whole.
  assert.equal(press(still, false, "previous", 3, false).clock, still);
  assert.equal(press({ ...still, step: 3 }, false, "next", 3, false).clock.step, 3);
  assert.deepEqual(press(drawing, false, "next", 3, false).clock, { step: 3, phase: "still", elapsed: 0, run: 5 });
  assert.equal(press(drawing, true, "previous", 3, false).clock.phase, "drawing");
  // Replay draws from step 1, playing.
  r = press(ended, false, "replay", 3, false);
  assert.deepEqual(r, { clock: { step: 1, phase: "drawing", elapsed: 0, run: 5 }, playing: true });
  for (const c of ["previous", "next", "replay", "play", "pause"] as const) {
    const d = press(drawing, true, c, 3, true);
    assert.equal(d.clock, drawing, `driven ${c} moved the board`);
    assert.equal(d.playing, true, `driven ${c} changed playing`);
  }
  assert.equal(stillAt(0, 3).step, 1);
  assert.equal(stillAt(12, 3).step, 3);
});
