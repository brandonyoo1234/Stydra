/**
 * The whiteboard read aloud, one step at a time (w67, SPEC67 section 6).
 *
 * One step is one `speak(step.say)`. The board is driven from here: it shows
 * the step being said and stretches that step's drawing to the time the
 * sentence takes. The student's previous, play/pause, next and replay land
 * here too, so there is never a second voice running under the first.
 *
 * Pure on purpose: `speak`, `stopSpeaking` and the clock come in through
 * `deps`, so the order, the fallback and the watchdog are unit-tested without a
 * browser (tests/tutor-board.test.ts). lib/use-board-speech.ts is the React side.
 */
import type { BoardDrive } from "@/lib/whiteboard/types";

/** What lib/speech.ts `speak` resolves to; repeated so this file imports no browser code. */
export type SpeakOutcome = "ok" | "unsupported" | "empty" | "no-voice" | "superseded";

export type StepSpeakOptions = {
  onProgress: (fraction: number) => void;
  onEnd: () => void;
  onError: () => void;
  /** The step's sentence has started coming out of the speaker. */
  onStart: () => void;
};

export type BoardSpeechDeps = {
  speak: (text: string, opts: StepSpeakOptions) => Promise<SpeakOutcome>;
  stopSpeaking: () => void;
  /**
   * The board's new drive: shown step, its time, how far the voice has got.
   * `run` counts the sentences started, so a step said again (play, replay)
   * can be drawn again from its start.
   */
  onDrive: (drive: BoardDrive, run: number) => void;
  /** Step `n`'s sentence began coming out of the speaker. */
  onStepStart?: (n: number) => void;
  /** The last step's sentence ended: the whole reply has been said. */
  onDone: () => void;
  /**
   * The very first sentence could not be said (no speech engine, no voice for
   * the language, ...). Nothing more is spoken from here: the screen speaks
   * the reply its old way and lets the board play on its own clock.
   */
  onFallback: (outcome: SpeakOutcome) => void;
  /** A newer reply has taken the speaker; this board stops. */
  onSuperseded?: () => void;
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (handle: unknown) => void;
};

export type BoardControl = "previous" | "next" | "replay" | "play" | "pause";

export type BoardSequence = {
  /** The student pressed one of the board's buttons. */
  control: (c: BoardControl) => void;
  /** Stop for good: the screen is going, or a new turn has begun. */
  abort: () => void;
  /** The step shown now, 1-based. */
  readonly step: number;
  readonly playing: boolean;
};

/** Milliseconds a step's sentence is expected to take (SPEC67 6). */
export const MS_PER_CHAR = 65;
export const stepDurationMs = (say: string): number => say.length * MS_PER_CHAR;
/** No `onEnd` by this long after the sentence started: treat it as ended. */
export const watchdogMs = (say: string): number => stepDurationMs(say) * 2.5 + 3000;

/**
 * Start saying `steps` (each one's `say`) from step 1. Returns the handle the
 * board's buttons and the screen's teardown talk to.
 */
export function speakBoard(steps: readonly { say: string }[], deps: BoardSpeechDeps): BoardSequence {
  const total = steps.length;
  let index = 0;
  let playing = false;
  let stopped = false;
  /** Bumped by every new sentence and every stop: a callback from an older one is ignored. */
  let token = 0;
  /** Whether any sentence of this board has been said yet: only the first can fall back. */
  let started = false;
  let watchdog: unknown = null;
  let run = 0;

  const clearWatchdog = () => {
    if (watchdog !== null) deps.clearTimeout(watchdog);
    watchdog = null;
  };
  const drive = (fraction: number) => {
    deps.onDrive({ step: index + 1, durationMs: stepDurationMs(steps[index]?.say ?? ""), fraction, playing }, run);
  };

  const ended = (mine: number) => {
    if (mine !== token || stopped) return;
    clearWatchdog();
    if (index >= total - 1) {
      playing = false;
      token++;
      drive(1);
      deps.onDone();
      return;
    }
    index++;
    say();
  };

  function say() {
    if (stopped || total === 0) return;
    clearWatchdog();
    const mine = ++token;
    const first = !started;
    started = true;
    playing = true;
    run++;
    drive(0);
    const text = steps[index]?.say ?? "";
    watchdog = deps.setTimeout(() => { watchdog = null; ended(mine); }, watchdogMs(text));
    void deps
      .speak(text, {
        onStart: () => { if (mine === token && !stopped) deps.onStepStart?.(index + 1); },
        onProgress: (f) => { if (mine === token && !stopped) drive(Math.max(0, Math.min(1, f))); },
        onEnd: () => ended(mine),
        onError: () => ended(mine),
      })
      .then((outcome) => {
        if (mine !== token || stopped) return;
        if (outcome === "ok") return;
        if (outcome === "superseded") {
          finish();
          deps.onSuperseded?.();
          return;
        }
        if (first) {
          finish();
          deps.onFallback(outcome);
          return;
        }
        // A later sentence that could not be said: move on rather than stall.
        ended(mine);
      });
  }

  function finish() {
    stopped = true;
    playing = false;
    token++;
    clearWatchdog();
  }

  const hold = () => {
    token++;
    clearWatchdog();
    deps.stopSpeaking();
    playing = false;
    drive(0);
  };

  say();

  return {
    get step() { return index + 1; },
    get playing() { return playing; },
    control(c) {
      if (stopped || total === 0) return;
      if (c === "pause") { hold(); return; }
      token++;
      clearWatchdog();
      deps.stopSpeaking();
      if (c === "next") index = Math.min(total - 1, index + 1);
      else if (c === "previous") index = Math.max(0, index - 1);
      else if (c === "replay") index = 0;
      say();
    },
    abort() {
      if (stopped) return;
      const wasPlaying = playing;
      finish();
      if (wasPlaying) deps.stopSpeaking();
    },
  };
}

/** What a screen hands the board it is reading aloud (components/TutorBoard.tsx). */
export type BoardSpeech = {
  drive: BoardDrive;
  /** Sentences started so far: a change draws the shown step again from its start. */
  run: number;
  control: (c: BoardControl) => void;
};
