"use client";

import { useEffect, useRef } from "react";
import { track } from "./pixel-boot";
import type { FunnelEvent, FunnelPayload } from "./funnel";

/**
 * Report one funnel event the first time a screen means it, and never again.
 *
 * Every "this was shown" event in this app is a denominator — the number a
 * conversion rate is divided by — and a denominator that counts twice is worse
 * than no denominator at all, because it looks like an answer. Three separate
 * things would double one of these without this guard: React's StrictMode
 * mounts every component twice in development, a re-render with a changed
 * dependency re-runs an effect, and a screen that reveals a wall after a state
 * change renders it many times over.
 *
 * So the latch is a ref rather than a dependency array. `when` is what the
 * screen already computed to decide whether to draw the thing — the wall's own
 * condition, the nudge's own `nudgeShows` — so the event fires on the render
 * that shows it, not on the mount that might.
 *
 * Nothing here can fail at the caller: `track` logs first-party and returns,
 * and its pixel half is already wrapped. A component that reports an event is
 * not a component that can break because of one.
 */
export function useFunnelOnce(
  event: FunnelEvent,
  when: boolean = true,
  extra: Omit<FunnelPayload, "event"> = {},
): void {
  const fired = useRef(false);
  useEffect(() => {
    if (!when || fired.current) return;
    fired.current = true;
    track(event, extra);
    // `extra` is a fresh object on every render, so this effect re-runs on
    // every render and returns on the first line of it. That is deliberate:
    // the alternative is a caller who has to memoise a payload in order to be
    // counted correctly, and a caller who forgets is a double-counted
    // denominator that reads like an answer. The latch is the guard; the
    // dependency list is just honest about what the effect reads.
  }, [event, when, extra]);
}
