"use client";

import { useEffect, useState } from "react";

/**
 * The phone's Back button, inside a study or recall session.
 *
 * Both session overlays are React state on the pack page, not routes — opening
 * one pushes nothing onto the history stack. So the platform's own Back (the
 * Android button or gesture, the iOS edge swipe, the back arrow of an in-app
 * browser) went straight past the overlay to whatever came before the pack.
 * Exit had learnt to stop on a paused summary and say when the cards are next
 * due; Back skipped it, and skipped the notification ask under it, for the
 * most common way a phone leaves a screen.
 *
 * The fix is one history entry, owned by the session. It is pushed on the
 * first card the student rates — before that there is nothing to summarise and
 * Back may leave as it always did — and popping it is read as Exit: the same
 * `exit` the button calls, so the first Back pauses and the second one leaves.
 * Nothing is pushed a second time. A session that went back to the guard and
 * pushed it again would be a page the Back button can't leave.
 *
 * Why each part is shaped the way it is:
 *
 * - **No URL.** The entry repeats the pack's address. Next's app router patches
 *   `pushState`; with no URL it copies its own state across and dispatches
 *   nothing, so the pack does not re-render as a navigation, and popping the
 *   entry is a same-address traverse that leaves the page mounted.
 * - **Inside the click.** Chrome's Back button skips an entry whose page
 *   pushed another one without the user having touched it — here that is the
 *   pack itself, under the guard. So the push lives in the rating's own
 *   handler, never in an effect, which runs when React gets to it rather than
 *   when the student did something — and in development, twice.
 * - **A fresh id, not a flag.** The paused panel's Done is a link to `/` and
 *   leaves the guard where it is (see `release`), so a later session on the
 *   same pack can be sitting on an old guard when it pushes its own. Popping
 *   the new one lands on the old one's state, and a marker that only said "a
 *   guard" would read that as still standing on it.
 * - **Taken down by the button that closed it.** A session that ends by Done,
 *   by Study again or by the second Exit steps back off its own entry in that
 *   click, or the next Back would land on the same page and look broken. Never
 *   from an unmount cleanup: that runs on every way off the page, including a
 *   link that is already navigating, and a `back()` racing a `push()` is a
 *   coin toss over where the student ends up.
 */

/** The key the guard's id sits under in `history.state`. */
export const GUARD_KEY = "stydraSession";

/** A pushed guard: its id, and whether the student is standing on it. */
export type Held = { id: number; onTop: boolean };

/** The three members of `window.history` this uses, so a test can hand in its own. */
export type HistoryLike = {
  readonly state: unknown;
  pushState(data: unknown, unused: string): void;
  back(): void;
};

let lastId = 0;

/**
 * An id no earlier guard on this page has had: the clock, so a guard left in
 * history by a page load before this one can't match either, and nudged past
 * the last one so two guards in the same millisecond still differ.
 */
function nextId(): number {
  lastId = Math.max(Date.now(), lastId + 1);
  return lastId;
}

function markOf(state: unknown): unknown {
  return state !== null && typeof state === "object"
    ? (state as Record<string, unknown>)[GUARD_KEY]
    : undefined;
}

/**
 * What a `popstate` means to a session holding `held`, given the state it
 * landed on.
 *
 * - `dismiss`: the student was on the guard and has left it — the platform
 *   Back. Anything but this guard's own id is "left it", including another
 *   session's stale marker.
 * - `rearm`: they were off it and have come back onto it — Forward, after a
 *   Back that paused.
 * - `ignore`: everything else, most importantly the second Back, which leaves
 *   the pack and is none of this session's business.
 */
export function guardPop(held: Held | null, state: unknown): "dismiss" | "rearm" | "ignore" {
  if (!held) return "ignore";
  const here = markOf(state) === held.id;
  if (held.onTop && !here) return "dismiss";
  if (!held.onTop && here) return "rearm";
  return "ignore";
}

/** One session's guard. */
export type BackGuard = {
  /**
   * Push the guard, unless one already stands. Call it from the click that
   * rated the first card — see the header for why it must be the click.
   */
  arm(): void;
  /**
   * The session is ending by a button: step off the guard if the student is
   * standing on it. After a Back that paused they already aren't, and a
   * `back()` then would take them off the pack.
   */
  release(): void;
  /** One `popstate`: true when it was the platform Back leaving the guard. */
  popped(state: unknown): boolean;
};

/**
 * A session's guard, with no React in sight.
 *
 * Split out from the hook the way `departures` is, so what gets pushed and
 * popped can be tested against a stand-in history without a browser. `history`
 * is looked up when it is used rather than when this is built, so building one
 * during a server render touches nothing.
 */
export function backGuard(history?: HistoryLike): BackGuard {
  let held: Held | null = null;
  const h = (): HistoryLike => history ?? window.history;

  return {
    arm() {
      if (held) return;
      const id = nextId();
      const state = h().state;
      const prior = state !== null && typeof state === "object" ? state : {};
      // Everything already in the state rides along — Next keeps its router tree
      // in there, and an entry without Next's `__NA` is one Next restores by
      // reloading the page.
      h().pushState({ ...prior, [GUARD_KEY]: id }, "");
      held = { id, onTop: true };
    },
    release() {
      const was = held;
      held = null;
      // Only when the entry under the student is provably this guard. If
      // anything rewrote the state underneath it, one extra Back on the same
      // page is the safe failure; a `back()` off the wrong entry is not.
      if (was?.onTop && markOf(h().state) === was.id) h().back();
    },
    popped(state) {
      const verdict = guardPop(held, state);
      if (!held || verdict === "ignore") return false;
      // Settled before the caller acts on it, not after: acting on it is the
      // session's `exit`, which releases the guard when it leaves — and that
      // must already see the student off it, or it steps back a second time
      // and takes them off the pack.
      held = { ...held, onTop: verdict === "rearm" };
      return verdict === "dismiss";
    },
  };
}

/** `backGuard` for a component: the same one for as long as it is mounted. */
export function useBackGuard(): BackGuard {
  const [guard] = useState(() => backGuard());
  return guard;
}

/**
 * Call `onBack` when the platform Back leaves `guard`. Only listens — the push
 * belongs to the rating's click, and this never makes one.
 */
export function useBackGuardPop(guard: BackGuard, onBack: () => void): void {
  useEffect(() => {
    function onPop(e: PopStateEvent) {
      if (guard.popped(e.state)) onBack();
    }
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [guard, onBack]);
}
