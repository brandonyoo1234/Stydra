"use client";

import { useEffect, useRef } from "react";
import { localDateKey } from "@/lib/dates";

/**
 * Re-read a screen when the student's day changes under it.
 *
 * Home, the dashboard and /review read once, when they mount (and again on a
 * Retry). A tab or an installed app left open overnight was never unmounted,
 * so the morning resumed on last night's reads: "Nothing is due", "You're all
 * caught up", yesterday's date in the greeting and "+ New pack" as the bright
 * button — over twelve cards a reload would have shown as ready. The due push
 * makes it the usual case rather than a rare one: its URL carries no date, so
 * the service worker finds yesterday's tab already on it and focuses it
 * without a reload (public/sw.js), and the student who tapped "cards are due"
 * is told none are.
 *
 * So the day a screen was read on is kept, and every way a page comes back to
 * the front — the tab shown again, a back/forward-cache restore (which fires no
 * visibilitychange) and the window focused — asks whether it is still today.
 * A different day calls `onNewDay`.
 *
 * The same day has a second trigger of its own and a different callback. A
 * queue cleared on the phone left the laptop's tab on "14 cards ready for
 * review" and /review on card 1 of 14 through any number of returns to it,
 * and rating those fourteen again overwrote the spacing earned minutes
 * before. So when the page went away is kept too, and a page that comes back
 * the same day after `AWAY_MS` or more calls `onReturn`. A glance at another
 * tab is under that and does nothing. What a return may do is the screen's to
 * say: /review re-deals only a session in which no card has been rated.
 */

/** Whether the day a screen was read on is no longer today. */
export function isNewDay(loadedKey: string, nowKey: string): boolean {
  // Not `>`: a clock put back across midnight (a travel day, a corrected
  // clock) is just as much a different day's queue.
  return loadedKey !== nowKey;
}

/**
 * The check the hook runs on each event, without React or the DOM, so it can
 * be driven with a fake clock. Returns whether it called `onNewDay`; after a
 * call the new day is the one compared against, so one morning re-reads once.
 */
export function newDayCheck(today: () => string, onNewDay: () => void): () => boolean {
  let loaded = today();
  return () => {
    const now = today();
    if (!isNewDay(loaded, now)) return false;
    loaded = now;
    onNewDay();
    return true;
  };
}

/** How long a page has to have been away before coming back re-reads it. */
export const AWAY_MS = 30_000;

/**
 * The same-day trigger, without React or the DOM: `left` when the page goes
 * away, `back` when it returns, and `forget` when the return was a new day's,
 * which `onNewDay` has already answered. `back` says whether it called
 * `onReturn`.
 */
export function returnCheck(now: () => number, online: () => boolean, onReturn: () => void) {
  let leftAt: number | null = null;
  return {
    left(): void {
      // The first of the two ways out is the one timed: a window blurred at
      // noon whose tab was hidden at one has been away since noon.
      if (leftAt === null) leftAt = now();
    },
    forget(): void {
      leftAt = null;
    },
    back(): boolean {
      if (leftAt === null) return false;
      // Offline, a re-read fails and puts "couldn't load" over a screen that
      // was working. The leaving is kept, so the next return, online, reads.
      if (!online()) return false;
      const away = now() - leftAt;
      leftAt = null;
      if (away < AWAY_MS) return false;
      onReturn();
      return true;
    },
  };
}

type DocLike = EventTarget & { visibilityState: string };

/** The second trigger's clock, its connection and its callback. */
export type SameDayReturn = { now: () => number; online: () => boolean; onReturn: () => void };

/**
 * Binds the checks to the ways a page leaves and comes back to the front and
 * returns the unbinding. Takes the document and window it listens on, so a
 * test can hand it bare EventTargets and a fake clock. Without `sameDay` only
 * the day is watched.
 */
export function watchNewDay(
  doc: DocLike,
  win: EventTarget,
  today: () => string,
  onNewDay: () => void,
  sameDay?: SameDayReturn,
): () => void {
  const check = newDayCheck(today, onNewDay);
  const away = sameDay ? returnCheck(sameDay.now, sameDay.online, sameDay.onReturn) : null;
  // A new day is answered by `onNewDay` alone, once: the time away is dropped
  // with it, so the other events of the same resume do not also call
  // `onReturn` for a read that has just been started.
  const back = () => {
    if (check()) away?.forget();
    else away?.back();
  };
  // Hidden is the tab going away, not coming back.
  const onVisible = () => {
    if (doc.visibilityState === "visible") back();
    else away?.left();
  };
  // A tab restored from the back/forward cache fires no visibilitychange, and
  // a desktop window brought forward over a visible tab fires only focus.
  const onShow = () => { back(); };
  // The other half of that focus: a window left for another one stays
  // visible, so blur is the only word that it went.
  const onBlur = () => { away?.left(); };
  doc.addEventListener("visibilitychange", onVisible);
  win.addEventListener("pageshow", onShow);
  win.addEventListener("focus", onShow);
  win.addEventListener("blur", onBlur);
  return () => {
    doc.removeEventListener("visibilitychange", onVisible);
    win.removeEventListener("pageshow", onShow);
    win.removeEventListener("focus", onShow);
    win.removeEventListener("blur", onBlur);
  };
}

/**
 * `onReturn` is the new day's own re-read unless the screen passes another:
 * the dashboard's morning callback is also what its same-day return wants.
 */
export function useNewDay(onNewDay: () => void, onReturn: () => void = onNewDay): void {
  // The latest callbacks, so the listeners are bound once per mount and not
  // once per render (every caller passes a fresh closure).
  const latest = useRef(onNewDay);
  const latestReturn = useRef(onReturn);
  useEffect(() => {
    latest.current = onNewDay;
    latestReturn.current = onReturn;
  });

  useEffect(
    () => watchNewDay(document, window, () => localDateKey(), () => latest.current(), {
      now: () => Date.now(),
      // Only a browser that says it is offline is believed.
      online: () => navigator.onLine !== false,
      onReturn: () => latestReturn.current(),
    }),
    [],
  );
}
