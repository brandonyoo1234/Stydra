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

/** A set of the subjects currently in flight — a `useRef`, or a plain object. */
export type Keys = { current: Set<string> };

/**
 * The same guard, asked about one subject at a time.
 *
 * The silence above rests on a premise: "the first one is already running and
 * about to change the screen". That is true of a Generate button, which is one
 * control raising one action. It is false the moment the control is a row in a
 * list and the click names which row — the run in flight is about somebody
 * else, and dropping this one drops the only thing that was ever going to
 * happen to *this* row.
 *
 * /friends is where that shape lives: Add on each search result, Accept and
 * Decline on each request, Remove on each friend. Every one of those is a write
 * about one named person, none of them conflicts with any other, and the button
 * is a `HoverButton` — no disabled state, and the list is not replaced by a
 * spinner — so all of them stay pressable for the whole round trip. Accepting
 * Alice and then Bob is two rows apart and well inside a call that reads, then
 * writes, then reloads the list. Bob's accept was dropped, said nothing, and
 * the reload came back with Alice a friend and Bob still waiting, which reads
 * as a button that doesn't work rather than a click that was never made.
 *
 * So the flag becomes a set and the caller says what a call is about. A second
 * click on the same row is still dropped — that is the duplicate insert this
 * whole file exists to stop — and a click on a different row runs.
 */
export function keyedSingleFlight<A extends unknown[]>(
  running: Keys,
  key: (...args: A) => string,
  action: (...args: A) => Promise<unknown>,
): (...args: A) => Promise<void> {
  return async (...args: A) => {
    const subject = key(...args);
    if (running.current.has(subject)) return;
    running.current.add(subject);
    try {
      await action(...args);
    } finally {
      // Deleted rather than cleared: another subject's call may still be out,
      // and emptying the set here would reopen its row to a second click.
      running.current.delete(subject);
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

/**
 * `keyedSingleFlight` for a component: one guard per subject, not one per
 * screen.
 *
 * For the controls a list draws once per row. `key` says what the click is
 * about — the person's id, the request row's id — and it is read through a ref
 * for the same reason `action` is: both are redefined every render.
 *
 * The set lives in a ref, so it is current the moment it is written. A second
 * click on the same row still finds it there and stops; a click on another row
 * does not, and the write the student asked for happens.
 */
export function useKeyedSingleFlight<A extends unknown[]>(
  key: (...args: A) => string,
  action: (...args: A) => Promise<unknown>,
): (...args: A) => Promise<void> {
  const latest = useRef(action);
  const latestKey = useRef(key);
  useEffect(() => {
    latest.current = action;
    latestKey.current = key;
  });

  const running = useRef<Set<string>>(new Set());
  // Built inside the callback rather than in a useMemo, exactly as above: a
  // render may not hand a ref to a function, and one closure per click costs
  // nothing next to the round trip it guards.
  return useCallback(
    (...args: A) =>
      keyedSingleFlight<A>(
        running,
        (...rest: A) => latestKey.current(...rest),
        (...rest: A) => latest.current(...rest),
      )(...args),
    [],
  );
}
