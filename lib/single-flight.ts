"use client";

import { useCallback, useEffect, useRef } from "react";

/**
 * One run at a time, for the actions that cost money.
 *
 * Every screen that calls Anthropic already guards its button: set a `loading`
 * flag, and the button reads that flag as `disabled`. What that misses is that
 * the flag is React state, and state lands a render later than the click. The
 * gap is at minimum one frame — enough for the double-tap a phone produces
 * from one impatient thumb — and on /upload it is far worse: the quota check
 * there awaits a session read, a plan read and a count query before the flag
 * is ever set, leaving the button live for hundreds of milliseconds while
 * nothing on screen has changed.
 *
 * A second click in that window doesn't queue. It starts a whole second
 * generation: two calls on the longest prompt this app sends, two rows against
 * a monthly cap, and on the free plan two of the three packs a student gets
 * for the month — all for one click they didn't mean to make twice. The
 * refunding this needs is manual and the tokens are gone either way.
 *
 * A ref settles it, because a ref is current the moment it's written rather
 * than at the next render. The dropped call is deliberately silent: the first
 * one is already running and about to change the screen, so an error about
 * clicking twice would be noise on top of the thing they actually wanted.
 */

/** Anything with a mutable `current` — a `useRef`, or a plain object in a test. */
export type Flag = { current: boolean };

/**
 * Wraps an async action so a call made while one is in flight does nothing.
 *
 * Split out from the hook so the behaviour can be tested without React, and so
 * a non-component caller can hold its own flag.
 */
export function singleFlight<A extends unknown[]>(
  running: Flag,
  action: (...args: A) => Promise<unknown>,
): (...args: A) => Promise<void> {
  return async (...args: A) => {
    if (running.current) return;
    running.current = true;
    try {
      await action(...args);
    } finally {
      // In a finally so a throw can't wedge the button shut for good. Every
      // one of these actions already catches its own failures and shows them,
      // but "the screen is broken until you reload" is not a failure mode to
      // leave one stray throw away.
      running.current = false;
    }
  };
}

/**
 * `singleFlight` for a component: a stable callback that ignores overlapping
 * calls and always runs the newest version of `action`.
 *
 * The action is read through a ref rather than captured, because it's redefined
 * on every render and closes over that render's state — a wrapper that captured
 * the first one would keep calling it with the notes the student had typed at
 * mount.
 */
export function useSingleFlight<A extends unknown[]>(
  action: (...args: A) => Promise<unknown>,
): (...args: A) => Promise<void> {
  const latest = useRef(action);
  useEffect(() => {
    latest.current = action;
  });

  const running = useRef(false);
  // Stable for the component's lifetime: `running` and `latest` are refs, so
  // there is nothing here to go stale. The wrapper is built inside the callback
  // rather than in a useMemo because a render may not hand a ref to a function —
  // the React compiler enforces that, and it is right to. One closure per click
  // costs nothing, and the flag they share is the ref either way.
  return useCallback(
    (...args: A) => singleFlight(running, (...rest: A) => latest.current(...rest))(...args),
    [],
  );
}
