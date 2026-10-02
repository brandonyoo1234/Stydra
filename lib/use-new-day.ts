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
 * Only a different day calls back; the same day does nothing, so a session in
 * progress is never touched by switching tabs.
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

type DocLike = EventTarget & { visibilityState: string };

/**
 * Binds the check to the three ways a page comes back to the front and
 * returns the unbinding. Takes the document and window it listens on, so a
 * test can hand it bare EventTargets and a fake clock.
 */
export function watchNewDay(
  doc: DocLike,
  win: EventTarget,
  today: () => string,
  onNewDay: () => void,
): () => void {
  const check = newDayCheck(today, onNewDay);
  // Hidden is the tab going away, not coming back.
  const onVisible = () => {
    if (doc.visibilityState === "visible") check();
  };
  // A tab restored from the back/forward cache fires no visibilitychange, and
  // a desktop window brought forward over a visible tab fires only focus.
  const onShow = () => { check(); };
  doc.addEventListener("visibilitychange", onVisible);
  win.addEventListener("pageshow", onShow);
  win.addEventListener("focus", onShow);
  return () => {
    doc.removeEventListener("visibilitychange", onVisible);
    win.removeEventListener("pageshow", onShow);
    win.removeEventListener("focus", onShow);
  };
}

export function useNewDay(onNewDay: () => void): void {
  // The latest callback, so the listeners are bound once per mount and not
  // once per render (every caller passes a fresh closure).
  const latest = useRef(onNewDay);
  useEffect(() => {
    latest.current = onNewDay;
  });

  useEffect(
    () => watchNewDay(document, window, () => localDateKey(), () => latest.current()),
    [],
  );
}
