"use client";

import { useCallback, useRef } from "react";

/**
 * The answer to a question the student has already taken back.
 *
 * lib/single-flight.ts stops a second run from starting while one is going, and
 * tests/stale-effect.test.ts stops an effect whose deps changed from writing
 * over the run that replaced it. Between them sits the case neither covers: one
 * run, started by a click, and a *different* control that ends the question it
 * was asked about.
 *
 * /solve is where that shape lives. Photographing a problem and pressing
 * Analyze is two model calls and the better part of a minute, and beside the
 * spinner the whole time is Clear — enabled, because a student who photographed
 * the wrong page should not have to sit through the answer to it. Clear emptied
 * every piece of state the screen draws from and stopped there. The request was
 * still out. When it landed it put the subject, the problem, the hint and the
 * solution back — under the upload zone, with no photo above them, because the
 * photo really had gone — wrote them to storage, where they came back the next
 * time the student opened the page, and on the failing side raised an error
 * banner about a request nobody was waiting for.
 *
 * The remedy is the one tests/stale-effect.test.ts already names, moved out of
 * the effect: a flag that says whether this run still owns the screen,
 * consulted after every await before anything is written. An effect gets its
 * flag cleared by React's teardown. A click has no teardown, so the controls
 * that end the question have to clear it themselves — which is the honest
 * version anyway, because they are the ones that know.
 *
 * What it deliberately does not do is stop the request. The row is already
 * written and the model is already running; a screen that has stopped asking is
 * a reason to drop the answer, not a reason to pretend the month's quota was
 * never spent.
 */

/** One screen's newest run, and whether the run asking is still it. */
export type Runs = {
  /**
   * Take the screen, displacing whatever held it. Returns this run's own answer
   * to "am I still the one the screen is waiting for?" — false from the moment
   * anything else starts or the question is withdrawn, and false for good.
   */
  start(): () => boolean;
  /** The question is gone. Nothing still in flight for it is wanted. */
  abandon(): void;
};

/**
 * A screen's runs, with no React in sight.
 *
 * Split out from the hook the way `singleFlight` and `departures` are, so the
 * part worth testing — which runs own the screen after which events — can be
 * tested without a renderer.
 */
export function latestRun(): Runs {
  let newest = 0;

  return {
    start() {
      const mine = ++newest;
      return () => mine === newest;
    },
    abandon() {
      // Forwards, never back to a number a run already holds. Clearing this to
      // zero would look identical for as long as nothing else ran, and then
      // hand the screen back to a long-abandoned run the moment the next
      // `start` counted its way up to the number that run was given.
      newest++;
    },
  };
}

/**
 * `latestRun` for a component: one per mount, and callbacks stable across
 * renders so a handler defined at any render ends the run started at any other.
 */
export function useLatestRun(): Runs {
  const at = useRef(latestRun());
  // Through callbacks rather than by handing back `at.current` itself: a render
  // may not read a ref, the React compiler enforces that, and both of these are
  // only ever called from a click or from inside the run.
  const start = useCallback(() => at.current.start(), []);
  const abandon = useCallback(() => at.current.abandon(), []);
  return { start, abandon };
}
