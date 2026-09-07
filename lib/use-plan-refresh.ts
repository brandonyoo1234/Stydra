"use client";

import { useEffect, useRef } from "react";

import { loadSupabase } from "@/lib/supabase-lazy";
import { readPlan } from "@/lib/profile";
import {
  clearUpgradeStarted,
  isBillingHref,
  isStale,
  markUpgradeStarted,
  scheduleReads,
  shouldStartSchedule,
  type MarkMemory,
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
  onPlan: (plan: string) => void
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
    // Cancels the post-checkout schedule, if one is running. Starting a second
    // one cancels the first rather than running both: two schedules over one
    // purchase is two reads per delay, and the second would outlive the answer.
    let stopSchedule: (() => void) | undefined;
    // The screen read the plan itself to get here, so the first tab switch back
    // is only worth a read once that read has aged out.
    let lastReadAt = Date.now();
    /**
     * This instance's memory of the mark, and this instance's alone.
     *
     * The mark used to be consumed by whoever looked first, and twelve screens
     * mount this hook — the root layout's wrapper always among them, always
     * ahead, because it resolves its user from a local session read while the
     * money screens resolve theirs over the network. The wrapper took the mark
     * and the screen holding the buy button never polled. Each instance now
     * keeps its own count of what it has answered and the mark stays put; see
     * `shouldStartSchedule`.
     *
     * Declared inside the effect rather than in a ref, so a sign-in that
     * changes `userId` starts a memory as empty as the screen it belongs to.
     */
    const memory: MarkMemory = { handled: null };

    function logFailure(e: unknown): void {
      console.error("[plan-refresh] couldn't re-read the plan:", e);
    }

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
      // The purchase landed, and this is the only moment anything in the
      // browser knows it did. That is what ends the mark — not the schedule
      // running out, which used to end it by consuming it before the first
      // read. A webhook slower than the half-minute the schedule waits leaves
      // the mark standing, and the next mount or tab return picks the wait up
      // rather than leaving a student who has paid in front of a live buy
      // button. In Instagram's webview, coming back from checkout *is* a fresh
      // mount, so that is the ordinary case and not the edge one.
      clearUpgradeStarted();
      onPlanRef.current(next);
      return true;
    }

    function onVisible(): void {
      if (document.visibilityState !== "visible") return;
      // Once per mark, per instance — and every instance gets its turn.
      if (shouldStartSchedule(memory)) {
        stopSchedule?.();
        stopSchedule = scheduleReads(read, { onError: logFailure });
      } else if (isStale(lastReadAt)) {
        read().catch(logFailure);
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
      stopSchedule?.();
      document.removeEventListener("visibilitychange", onVisible);
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("pageshow", onVisible);
    };
  }, [userId]);
}
