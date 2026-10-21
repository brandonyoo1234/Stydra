/**
 * The whiteboard's clock maths (w66), with no React in it.
 *
 * A step is drawn one stroke after another: each stroke takes `strokeMs`, a
 * gap of `TIMING.strokeGapMs` sits between two strokes of one piece and
 * `TIMING.pieceGapMs` between two pieces. Those numbers live in
 * lib/whiteboard/types.ts because w67's speech sync has to agree with them, so
 * this file adds none of its own timing: a step's timeline ends exactly at
 * `stepMs(step)`.
 *
 * Time is kept in two units. `elapsed` is wall-clock milliseconds since the
 * step began drawing; `drawn` is milliseconds on the step's own timeline. They
 * are the same on the board's own clock. A driven board (w67) stretches the
 * timeline to the length of the spoken sentence, within 0.6x to 2.5x, and is
 * never allowed to draw less than the speech has said (`fraction`).
 */
import { stepMs, strokeMs, TIMING, type LaidStep } from "@/lib/whiteboard/types";

/** When one stroke starts and how long it takes, on its step's timeline. */
export type Slot = { start: number; ms: number };

/** Per piece, per stroke, in drawing order; `total` is `stepMs(step)`. */
export type StepTimeline = { pieces: Slot[][]; total: number };

export function stepTimeline(step: LaidStep): StepTimeline {
  let at = 0;
  const pieces = step.pieces.map((piece, i) => {
    if (i > 0) at += TIMING.pieceGapMs;
    return piece.strokes.map((stroke, j) => {
      if (j > 0) at += TIMING.strokeGapMs;
      const slot = { start: at, ms: strokeMs(stroke) };
      at += slot.ms;
      return slot;
    });
  });
  return { pieces, total: stepMs(step) };
}

/** How far a driven step may be stretched or squeezed to fit its speech. */
export const DRIVE_SCALE = { min: 0.6, max: 2.5 } as const;

/** Under reduced motion a playing board still holds each step this long at least. */
export const REDUCED_STEP_MS = 1500;

/**
 * The stretch a driven step is drawn at: `durationMs / stepMs`, clamped. 1 when
 * there is nothing to fit (no duration, or a step with no drawing time).
 */
export function driveScale(baseMs: number, durationMs?: number): number {
  if (durationMs === undefined || !Number.isFinite(durationMs) || durationMs <= 0) return 1;
  if (!(baseMs > 0)) return 1;
  return Math.min(DRIVE_SCALE.max, Math.max(DRIVE_SCALE.min, durationMs / baseMs));
}

/**
 * How far along its own timeline a step is drawn: the clock's share, or the
 * speech's, whichever is further, and never past the end.
 */
export function drawnMs(baseMs: number, elapsedMs: number, scale: number, fraction?: number): number {
  const byClock = scale > 0 ? elapsedMs / scale : baseMs;
  const said = fraction !== undefined && Number.isFinite(fraction) ? Math.min(1, Math.max(0, fraction)) : 0;
  return Math.min(baseMs, Math.max(0, byClock, said * baseMs));
}

/**
 * Wall-clock milliseconds until a step counts as finished. On its own clock
 * under reduced motion the step is shown whole for at least REDUCED_STEP_MS, so
 * play still advances at a pace a reader can follow.
 */
export function stepEndMs(baseMs: number, scale: number, ownClockReduced: boolean): number {
  return ownClockReduced ? Math.max(baseMs, REDUCED_STEP_MS) : baseMs * scale;
}

/** 0 before a stroke starts, 1 once it is done, linear in between. */
export function strokeProgress(slot: Slot, drawn: number): number {
  if (drawn >= slot.start + slot.ms) return 1;
  if (drawn <= slot.start || slot.ms <= 0) return 0;
  return (drawn - slot.start) / slot.ms;
}

/**
 * Every stroke's progress at `drawn` on the timeline. A step shown whole, and
 * every step under reduced motion, is 1 throughout.
 */
export function frameOf(tl: StepTimeline, drawn: number, opts: { whole?: boolean; reduced?: boolean } = {}): number[][] {
  const all = opts.whole || opts.reduced;
  return tl.pieces.map((slots) => slots.map((slot) => (all ? 1 : strokeProgress(slot, drawn))));
}

// -- The board's own clock -----------------------------------------------------

export type Control = "previous" | "next" | "replay" | "play" | "pause";

/**
 * `still`: the step is shown whole and has not been drawn (first view, or
 * reached by previous/next while paused); play draws it. `drawing`: on the
 * clock. `ended`: drawn to the end; play goes on to the next step.
 * `run` changes every time a drawing starts, so the clock restarts on it.
 */
export type Clock = { step: number; phase: "still" | "drawing" | "ended"; elapsed: number; run: number };

export function stillAt(step: number, total: number): Clock {
  return { step: clampStep(step, total), phase: "still", elapsed: 0, run: 0 };
}

export function clampStep(step: number, total: number): number {
  if (!Number.isFinite(step)) return 1;
  return Math.min(Math.max(1, Math.round(step)), Math.max(1, total));
}

const drawFrom = (clock: Clock, step: number): Clock => ({ step, phase: "drawing", elapsed: 0, run: clock.run + 1 });

/**
 * What a press does to a board on its own clock. A driven board's presses
 * change nothing here: they are reported to the screen, which answers by
 * changing `drive`.
 */
export function press(
  clock: Clock,
  playing: boolean,
  control: Control,
  total: number,
  driven: boolean,
): { clock: Clock; playing: boolean } {
  if (driven) return { clock, playing };
  const last = Math.max(1, total);
  switch (control) {
    case "pause":
      return { clock, playing: false };
    case "play":
      if (clock.phase === "drawing") return { clock, playing: true };
      if (clock.phase === "still") return { clock: drawFrom(clock, clock.step), playing: true };
      return { clock: drawFrom(clock, clock.step < last ? clock.step + 1 : 1), playing: true };
    case "replay":
      return { clock: drawFrom(clock, 1), playing: true };
    case "previous":
    case "next": {
      const to = clampStep(clock.step + (control === "next" ? 1 : -1), last);
      if (to === clock.step) return { clock, playing };
      return { clock: playing ? drawFrom(clock, to) : { ...clock, step: to, phase: "still", elapsed: 0 }, playing };
    }
  }
}
