"use client";

import { useEffect, useRef } from "react";

import { loadSupabase } from "@/lib/supabase-lazy";
import { readPlan } from "@/lib/profile";
import type { Plan } from "@/lib/plan";
import {
  RETRY_DELAYS,
  isBillingHref,
  isStale,
  markUpgradeStarted,
  takeUpgradeStarted,
} from "@/lib/plan-refresh";

/**
 * Keep a screen's `plan` honest across tab switches, and especially across a
 * purchase. See lib/plan-refresh.ts for why this is needed at all.
 *
 * One line per screen:
 *
 *   usePlanRefresh(userId, plan, setPlan);
 *
 * `onPlan` is only called when the read succeeded and the answer is different,
 * so a screen that already knows its plan never re-renders for nothing. A failed
 * read calls nothing at all: `readPlan` answers null for "the query failed", and
 * dropping someone to Free because their connection dropped is the one mistake
 * that costs more than the bug this fixes.
 */
export function usePlanRefresh(
  userId: string | null | undefined,
  plan: string | null | undefined,
  onPlan: (plan: Plan) => void
): void {
  // Refs, so a plan change doesn't tear down the listeners and restart a
  // half-finished retry schedule — which is exactly when the plan changes.
  const planRef = useRef(plan);
  const onPlanRef = useRef(onPlan);
  // In an effect rather than during render: a ref written while rendering is
  // read by a concurrent render that never commits. No dependency array, so
  // this is simply "after every render, these are current".
  useEffect(() => {
    planRef.current = plan;
    onPlanRef.current = onPlan;
  });

  useEffect(() => {
    if (!userId) return;
    const id = userId;

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Bumped whenever a new schedule starts. A read already in flight resolves
    // against the old number and stops, instead of queueing a second schedule
    // alongside the one that just replaced it.
    let generation = 0;
    // The screen read the plan itself to get here, so the first tab switch back
    // is only worth a read once that read has aged out.
    let lastReadAt = Date.now();

    /** Reads, reports a change, and says whether the plan moved. */
    async function read(): Promise<boolean> {
      // Lazily, because app/loading-wrapper.tsx uses this hook and sits in the
      // root layout — a static import of the auth SDK there puts 60 KB in front
      // of first paint on the marketing pages. Screens that import the client
      // directly already have it in their bundle and pay nothing for this.
      const next = await readPlan(await loadSupabase(), id);
      if (cancelled || next === null) return false;
      lastReadAt = Date.now();
      if (next === planRef.current) return false;
      onPlanRef.current(next);
      return true;
    }

    /** The post-checkout schedule: stop as soon as the plan actually moves. */
    function poll(step: number, mine: number): void {
      if (cancelled || mine !== generation || step >= RETRY_DELAYS.length) return;
      timer = setTimeout(() => {
        // The read reaches the network twice — the auth chunk, then the row —
        // and either can throw. Unhandled, the schedule simply stopped here,
        // which is the one thing this hook exists to keep doing.
        read().then((changed) => {
          if (!changed) poll(step + 1, mine);
        }).catch((e) => {
          console.error("[plan-refresh] couldn't re-read the plan:", e);
        });
      }, RETRY_DELAYS[step]);
    }

    function onVisible(): void {
      if (document.visibilityState !== "visible") return;
      // The mark is consumed here rather than on a later switch, so one
      // purchase attempt gets one schedule.
      if (takeUpgradeStarted()) {
        clearTimeout(timer);
        generation++;
        poll(0, generation);
      } else if (isStale(lastReadAt)) {
        read().catch((e) => {
          console.error("[plan-refresh] couldn't re-read the plan:", e);
        });
      }
    }

    // Capture phase, on the document: the alternative is an onClick on all ten
    // upgrade anchors plus the four billing-portal links, and the failure mode
    // of that is a fifteenth button added later without one. A middle-click or
    // ⌘-click opens the same link in the same new tab and deserves the same
    // treatment, so this doesn't filter on button or modifiers.
    function onClick(e: MouseEvent): void {
      const target = e.target;
      if (!(target instanceof Element)) return;
      if (isBillingHref(target.closest("a")?.getAttribute("href"))) markUpgradeStarted();
    }

    document.addEventListener("visibilitychange", onVisible);
    document.addEventListener("click", onClick, true);
    // A tab restored from the back/forward cache fires neither of the above.
    window.addEventListener("pageshow", onVisible);

    // The click that opened checkout may have happened on a screen that has
    // since unmounted — the wall on /podcast, then a navigation. The mark is
    // tab-scoped and outlives that, so check for one on mount too.
    onVisible();

    return () => {
      cancelled = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("pageshow", onVisible);
    };
  }, [userId]);
}
