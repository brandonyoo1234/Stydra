/**
 * The hero demo on the landing page, as a schedule instead of a state machine.
 *
 * `AppPreview` is the animated product tour in the top-right of the marketing
 * page: notes go in, a study guide builds itself a step at a time, four
 * flashcards deal out, and nine seconds later it wipes and starts over. It ran
 * off two nested `setInterval`s and four `setTimeout`s written inline in the
 * component, and that shape hid two things.
 *
 * The first is the reason this file exists. `MotionConfig reducedMotion="user"`
 * wraps that panel, and it does what it says — it neutralises the *values*
 * Framer animates. It has nothing to say about a JavaScript loop that rewrites
 * React state on a timer, because that isn't an animation as far as Framer is
 * concerned; it is the page changing its mind. So a visitor who has asked their
 * operating system for reduced motion — the setting people with vestibular
 * disorders, migraine and photosensitive epilepsy turn on precisely so that
 * moving content stops — got the panel restarting itself every nine seconds,
 * forever, on the first screen of the site, with no control anywhere on the
 * page to stop it. That is WCAG 2.2 SC 2.2.2 (Pause, Stop, Hide) as plainly as
 * it gets, and the fix is not a pause button: the reel is a dramatisation of a
 * finished pack, so somebody who doesn't want the drama should simply be handed
 * the pack. `REEL_END` is that frame, and it is the reel's own last beat rather
 * than a second copy of it — extend the reel and the still image follows.
 *
 * The second is that the inline version pushed five timer ids into an array per
 * cycle and never removed one, because the only thing that ever read the array
 * was the unmount cleanup. A tab left open on the landing page grew it for as
 * long as it was open. Here an id is dropped the moment it fires, so what is
 * outstanding is what is actually pending — eleven, whatever the visitor does.
 *
 * The clock is a parameter because a schedule whose only witness is a browser
 * is a schedule nobody can check. tests/preview-reel.test.ts drives it with a
 * fake one and reads both facts back off it directly.
 */
import { prefersReducedMotion } from "@/lib/reduced-motion";

/** What the panel is showing at one instant. */
export type ReelFrame = {
  /** 0 raw notes · 1 reading them · 2 the study guide · 3 the flashcards. */
  phase: 0 | 1 | 2 | 3;
  /** Study-guide rows revealed so far, of `REEL_STEPS`. */
  stepCount: number;
  /** Flashcards dealt so far, of `REEL_CARDS`. */
  cardCount: number;
};

/** A frame and the millisecond of the cycle it appears on. */
export type Beat = { at: number; frame: ReelFrame };

/** Rows in the study guide, and cards in the pack it turns into. */
export const REEL_STEPS = 3;
export const REEL_CARDS = 4;

const NOTES_MS = 900; // raw notes → being read
const GUIDE_MS = 2100; // → the study guide
const STEP_MS = 400; // one more row of it
const CARDS_MS = 4000; // → the flashcards
const CARD_MS = 350; // one more card

/** How long one pass takes, including the beat it rests on at the end. */
export const REEL_CYCLE_MS = 9000;

/**
 * The pause before the first frame.
 *
 * Also what keeps a reduced-motion visitor out of a hydration mismatch: this
 * component is server-rendered, the server has no media query to read, so the
 * still image has to arrive after mount rather than instead of the first
 * render.
 */
export const REEL_LEAD_MS = 300;

function buildBeats(): Beat[] {
  const beats: Beat[] = [
    { at: 0, frame: { phase: 0, stepCount: 0, cardCount: 0 } },
    { at: NOTES_MS, frame: { phase: 1, stepCount: 0, cardCount: 0 } },
  ];
  for (let s = 0; s <= REEL_STEPS; s++) {
    beats.push({ at: GUIDE_MS + s * STEP_MS, frame: { phase: 2, stepCount: s, cardCount: 0 } });
  }
  for (let c = 0; c <= REEL_CARDS; c++) {
    beats.push({ at: CARDS_MS + c * CARD_MS, frame: { phase: 3, stepCount: 0, cardCount: c } });
  }
  return beats;
}

/** Every frame of one pass, in order, starting at zero. */
export const REEL_BEATS: readonly Beat[] = buildBeats();

/**
 * Where the reel gets to: the pack, made.
 *
 * Taken off the end of the schedule rather than written out again, so the
 * still image a reduced-motion visitor is given is by construction the same
 * thing everyone else waits five seconds to see.
 */
export const REEL_END: ReelFrame = REEL_BEATS[REEL_BEATS.length - 1].frame;

/** Timers, so the schedule can be run without waiting for one. */
export type Clock = {
  setTimer: (fn: () => void, ms: number) => number;
  clearTimer: (id: number) => void;
};

const systemClock: Clock = {
  setTimer: (fn, ms) => setTimeout(fn, ms) as unknown as number,
  clearTimer: (id) => clearTimeout(id),
};

/**
 * Start the reel, and hand back the way to stop it.
 *
 * Reduced motion is the whole branch: it shows `REEL_END` once and schedules
 * nothing further, so there is no repeating content left to have to pause. It
 * is asked here rather than handed in by the component on purpose — a caller
 * that has to remember to pass the answer is a caller that can forget to, and
 * forgetting to is what this file was written for. Nothing outside can start
 * the reel without the question being put.
 *
 * `reduced` and `clock` are overrides for the test, not switches for the app —
 * the app calls this with a `show` and nothing else.
 */
export function playReel(opts: {
  show: (frame: ReelFrame) => void;
  reduced?: boolean;
  clock?: Clock;
}): () => void {
  const { show } = opts;
  const reduced = opts.reduced ?? prefersReducedMotion();
  const clock = opts.clock ?? systemClock;

  // What is genuinely still to come. A timer that has fired takes itself out,
  // which is the difference between this and the array it replaces.
  const pending = new Set<number>();

  function at(ms: number, fn: () => void): void {
    const id = clock.setTimer(() => {
      pending.delete(id);
      fn();
    }, ms);
    pending.add(id);
  }

  function cycle(): void {
    for (const beat of REEL_BEATS) {
      if (beat.at === 0) show(beat.frame);
      else at(beat.at, () => show(beat.frame));
    }
    at(REEL_CYCLE_MS, cycle);
  }

  at(REEL_LEAD_MS, reduced ? () => show(REEL_END) : cycle);

  return () => {
    for (const id of pending) clock.clearTimer(id);
    pending.clear();
  };
}
