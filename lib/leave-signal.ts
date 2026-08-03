"use client";

import { useCallback, useEffect, useRef } from "react";

/**
 * A signal that fires when the student leaves the screen that asked.
 *
 * lib/ai-error.ts stops a generation the moment the connection to the browser
 * ends, and every route now forwards `request.signal` so it can. That catches
 * the closed tab and the phone in a tunnel. It does not catch the commonest way
 * a student walks away from a pack that is still being written: tapping
 * something else in the app. A client-side navigation replaces the screen and
 * leaves the socket exactly where it was, so the server sees a caller who is
 * still there, the tokens keep arriving, and the answer is delivered to a React
 * component that was unmounted forty seconds ago.
 *
 * Nothing is lost by stopping. Every one of these requests exists to produce a
 * response for the screen that asked — the client is what saves a pack, a
 * lecture, a quiz — so a reply nobody is mounted to receive was going to be
 * dropped on the floor either way. The four calls that *change* something on
 * the server deliberately do not use this; see tests/leave-signal.test.ts, which
 * names them and why.
 *
 * Unmount, not the pathname, is the event. The two are the same thing on a page
 * component, and they are not the same thing for the tutor in the shell: its
 * transcript is mounted above the router and survives every navigation, so the
 * student who moves from /dashboard to /review is still sitting in front of the
 * answer they asked for. What ends *that* conversation is the tutor coming off
 * the tree — signing out, or a subscription lapsing — which is exactly when this
 * fires there and never sooner. A pathname-keyed version would have cut off
 * every reply that outlived a tab press.
 */

/** One screen's requests, and whether that screen is still on the tree. */
export type Departures = {
  /** A signal for one request — already fired if the screen has gone. */
  signal(): AbortSignal;
  /** The screen went up, or came back. */
  arrive(): void;
  /** The screen came off: everything it asked for is cancelled. */
  leave(): void;
};

/**
 * A screen's departures, with no React in sight.
 *
 * Split out from the hook the way `singleFlight` is, so the behaviour can be
 * tested without a renderer — the part worth testing is which signals fire and
 * when, and none of that is about hooks.
 *
 * One controller per request rather than one per screen, because two requests
 * from the same screen can be in flight at once and aborting the newest must
 * not cancel the other; they are held together only so that leaving ends all of
 * them. The set grows by one per request for as long as the screen is up, which
 * is a few dozen objects for the busiest screen in the app and is dropped whole
 * when that screen goes.
 */
export function departures(): Departures {
  let live: Set<AbortController> | null = null;
  let gone = false;

  return {
    signal() {
      const controller = new AbortController();
      // Fail closed. A request started after the screen has gone is one nothing
      // will ever read, and the alternative is a signal that never fires: the
      // exact hole this exists to close, reopened for the one call that got away.
      if (gone) controller.abort();
      else (live ??= new Set()).add(controller);
      return controller.signal;
    },
    arrive() {
      // Not just the first time. React's development double-invoke runs the
      // cleanup on a component that is about to come straight back, and a screen
      // left permanently marked as gone would hand out dead signals for the rest
      // of its life.
      gone = false;
    },
    leave() {
      gone = true;
      for (const c of live ?? []) c.abort();
      live = null;
    },
  };
}

/** `departures` for a component: one call per request, all of them ending at unmount. */
export function useLeaveSignal(): () => AbortSignal {
  const at = useRef(departures());

  useEffect(() => {
    // Read once, into the closure both halves share. `at.current` is set at the
    // first render and never reassigned, so this is the same object either way —
    // but a cleanup that reaches through a ref is the shape that goes wrong when
    // one day it isn't, which is what the lint rule is about.
    const screen = at.current;
    screen.arrive();
    return () => screen.leave();
  }, []);

  // Stable for the component's lifetime — the only thing it reads is a ref.
  return useCallback(() => at.current.signal(), []);
}
