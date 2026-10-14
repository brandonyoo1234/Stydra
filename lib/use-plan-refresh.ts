"use client";

import { useEffect, useRef } from "react";

import { loadSupabase } from "@/lib/supabase-lazy";
import { readPlanAndPortal } from "@/lib/profile";
import { planRank } from "@/lib/plan";
import { writtenWithin } from "@/lib/dates";
import {
  MARK_TTL_MS,
  clearUpgradeStarted,
  isBillingHref,
  isStale,
  markUpgradeStarted,
  scheduleReads,
  shouldStartSchedule,
  upgradeStartedAt,
  type MarkMemory,
} from "@/lib/plan-refresh";

/**
 * The plan the student had when they left for checkout, stored beside the
 * mark as `"<written at> <plan>"`. Tab-scoped like the mark, for the same
 * reason: it describes this tab's trip to the checkout and no other.
 *
 * Why it exists: while the mark stands, a read only counts as the purchase
 * landing when it shows a plan above this one. It used to count when it merely
 * differed from the plan the screen was holding, and seven screens hold `null`
 * until their own read answers (pack, notes, deepdive, podcast, voice-tutor) or
 * a "free" that is only a starting value (settings, profile). Back from the
 * checkout on one of those, on a fresh page, the hook's first read raced the
 * webhook: its "free" was taken for the purchase, the mark was cleared, the
 * polling stopped, and the Pro that landed seconds later never reached the
 * screen. A Pro student buying Max lost it the same way on the first "pro".
 */
export const UPGRADE_FROM_KEY = "stydra-upgrade-from";

/**
 * How far before the mark a record can have been written and still belong to
 * it. The hook's capture listener writes the record and the mark together, and
 * the buy link's own press handler re-marks a few milliseconds later with a
 * newer time; a record from an earlier checkout is at least that checkout's
 * wait older than the mark, and is ignored.
 */
const RECORD_SLACK_MS = 60_000;

/** The recorded plan for the standing mark, or null when there is none. Never throws. */
function leftWith(now: number = Date.now()): string | null {
  const markAt = upgradeStartedAt(now);
  if (markAt === null) return null;
  let raw: string | null = null;
  try {
    raw = sessionStorage.getItem(UPGRADE_FROM_KEY);
  } catch {
    return null;
  }
  const [at, plan] = (raw ?? "").trim().split(" ");
  if (!plan || !writtenWithin(at, MARK_TTL_MS, now)) return null;
  if (Number(at) < markAt - RECORD_SLACK_MS) return null;
  return plan;
}

/** Record the plan the student is leaving with. Never throws. */
function recordLeftWith(plan: string, now: number = Date.now()): void {
  try {
    sessionStorage.setItem(UPGRADE_FROM_KEY, `${now} ${plan}`);
  } catch {
    /* Private mode. Without a record, a read is measured against Free. */
  }
}

/**
 * Mark a return from a finished checkout: Lemon Squeezy's confirmation button,
 * `/?upgraded=1`. Never throws.
 *
 * The arrival writes a fresh mark, so the hour it waits for the webhook starts
 * now rather than at a press that may be most of an hour old. What it must not
 * do is lose the plan that press recorded. In an in-app browser the buy link is
 * a same-tab anchor, so the press, the checkout and the arrival are one trip in
 * one tab, and the record belongs to it; but any checkout slower than
 * `RECORD_SLACK_MS` leaves that record older than the new mark allows, it is
 * dropped, and the mount check re-records whatever the screens start at — the
 * wrapper's "free", home's "free" on an arrival. A Pro student buying Max then
 * had their first "pro" taken for the purchase and never saw the Max.
 *
 * So the record standing for the mark this arrival ends is carried onto the
 * new one, re-stamped. With no standing mark (the checkout opened in a new
 * tab, whose storage starts empty) there is nothing to carry, and the mount
 * check records the open screen's plan as before.
 */
export function markArrivedFromCheckout(now: number = Date.now()): void {
  const plan = leftWith(now);
  markUpgradeStarted(now);
  if (plan !== null) recordLeftWith(plan, now);
}

/** Forget the record. Never throws. */
function clearLeftWith(): void {
  try {
    sessionStorage.removeItem(UPGRADE_FROM_KEY);
  } catch {
    /* Private mode, or no storage at all. There was nothing to forget. */
  }
}

/**
 * The presses whose record has already been written. The root layout's
 * wrapper mounts this hook beside the page's own, so one press reaches two or
 * more capture listeners, and the wrapper's plan is a starting "free" while
 * the page's is what it read. The first listener a press reaches writes the
 * record; every later one for the same press only raises it, so the record is
 * the highest plan any screen in the tab knew, whichever listened first.
 */
const recordedPresses = new WeakSet<object>();

/**
 * What a screen may ask of the hook beyond its plan. The three that shape the
 * post-checkout wait are app/signed-in-home.tsx's alone, and only on
 * `/?upgraded=1`; `onPortalUrl` is for any screen that draws a billing link.
 */
export type PlanRefreshOptions = {
  /**
   * The signed billing portal link a read found on the row.
   *
   * The webhook stores it in the statement that sets the plan, so the read
   * that turns a screen paid carries it, and so does every later one. A screen
   * that kept the link from its own first read went on sending a new payer's
   * "Manage billing" and "Switch to Max" to the order-lookup form, which mails
   * a sign-in link to the address typed there, until they reloaded.
   *
   * Called before `onPlan` on the same read, so the first paid render already
   * holds it. Never called for a failed read or a row with no link: neither
   * one says the link the screen holds has stopped working.
   */
  onPortalUrl?: (url: string) => void;
  /** The delays between reads after a checkout; the ordinary ones when absent. */
  delays?: readonly number[];
  /** The wait ran its whole length and no read showed the purchase. */
  onExhausted?: () => void;
  /**
   * Start the wait when this screen mounts, whether or not there is a mark.
   *
   * Every schedule is started from the mark, and the mark is a sessionStorage
   * write that private mode and some webviews refuse. On `/?upgraded=1` that
   * left a buyer with no mark, so no schedule, so no reads and no ending: the
   * home said "this can take a minute" for as long as the tab stayed open. The
   * receipt is the evidence there, not the mark. Once per mount, and never a
   * second schedule beside the one a standing mark has already started.
   */
  startWithoutMark?: boolean;
};

/**
 * A plan above free is known for `id`: the receipt's record has nothing left
 * to wait for, on whichever screen learned it (lib/paid-settle.ts).
 *
 * Fetched on that news and not imported: this hook is in the root layout's
 * loading wrapper, so a static import is in every page's first scripts, for a
 * record that stands for an hour of one account. A tab that cannot fetch it
 * leaves the buttons to the record's hour, as before.
 */
function paidKnown(id: string, plan: string | null | undefined): void {
  if (planRank(plan) <= planRank("free")) return;
  void import("./paid-settle").then((m) => m.settleOnPaidPlan(id, plan)).catch(() => {});
}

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
 * read calls nothing at all: `readPlanAndPortal` answers null for "the query
 * failed", and dropping someone to Free because their connection dropped is the
 * one mistake that costs more than the bug this fixes.
 */
export function usePlanRefresh(
  userId: string | null | undefined,
  plan: string | null | undefined,
  onPlan: (plan: string) => void,
  options?: PlanRefreshOptions
): void {
  // Refs, so a plan change doesn't tear down the listeners and restart a
  // half-finished retry schedule — which is exactly when the plan changes.
  const planRef = useRef(plan);
  const onPlanRef = useRef(onPlan);
  const optionsRef = useRef(options);
  // In an effect rather than during render: a ref written while rendering is
  // read by a concurrent render that never commits. No dependency array, so
  // this is simply "after every render, these are current".
  useEffect(() => {
    planRef.current = plan;
    onPlanRef.current = onPlan;
    optionsRef.current = options;
  });

  // The plan the screen was handed. Once per account and per side of free,
  // not per render; the ref above is current by the time this runs.
  const paid = planRank(plan) > planRank("free");
  useEffect(() => {
    if (userId && paid) paidKnown(userId, planRef.current);
  }, [userId, paid]);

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
    // The one schedule this mount is owed with no mark to start it from. Read
    // here, after the effect above has made the options current, and spent by
    // the first schedule to start, the mark's own included.
    let owed = optionsRef.current?.startWithoutMark === true;

    function logFailure(e: unknown): void {
      console.error("[plan-refresh] couldn't re-read the plan:", e);
    }

    /** Reads, reports a change, and says whether the plan moved. */
    async function read(): Promise<boolean> {
      // Lazily, because app/loading-wrapper.tsx uses this hook and sits in the
      // root layout — a static import of the auth SDK there puts 60 KB in front
      // of first paint on the marketing pages. Screens that import the client
      // directly already have it in their bundle and pay nothing for this.
      const row = await readPlanAndPortal(await loadSupabase(), id);
      if (cancelled || row === null) return false;
      const next = row.plan;
      lastReadAt = Date.now();
      // And the plan this read got, which a screen that keeps no plan of its
      // own is never handed.
      paidKnown(id, next);
      // Ahead of everything below, which returns from four places: the link
      // is the row's whether or not this read is the one that moves the plan.
      if (row.portalUrl) optionsRef.current?.onPortalUrl?.(row.portalUrl);
      if (upgradeStartedAt() !== null) {
        // Back from a checkout. Only a plan above the one the student left
        // with is the purchase. Anything else is the screen learning a plan
        // they already had: it is told, and the wait carries on.
        if (planRank(next) <= planRank(leftWith() ?? "free")) {
          if (next !== planRef.current) onPlanRef.current(next);
          return false;
        }
        clearUpgradeStarted();
        clearLeftWith();
        if (next !== planRef.current) onPlanRef.current(next);
        return true;
      }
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
      // A mark nobody recorded a plan for (/?upgraded=1 in a tab the checkout
      // opened, and the buy button that is not a link on its way out) gets
      // the plan this screen knows now, which is the best there is.
      if (upgradeStartedAt() !== null && leftWith() === null) recordLeftWith(planRef.current ?? "free");
      // Once per mark, per instance — and every instance gets its turn.
      // Asked first and always, so the mark is remembered as answered even
      // when the schedule is the owed one.
      const marked = shouldStartSchedule(memory);
      if (marked || owed) {
        owed = false;
        stopSchedule?.();
        // The options are read when the schedule starts, which is after the
        // effect above has made them current — it is declared first.
        stopSchedule = scheduleReads(read, {
          onError: logFailure,
          delays: optionsRef.current?.delays,
          onExhausted: () => {
            if (!cancelled) optionsRef.current?.onExhausted?.();
          },
        });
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
      if (!isBillingHref(target.closest("a")?.getAttribute("href"))) return;
      const now = Date.now();
      const known = planRef.current ?? "free";
      if (!recordedPresses.has(e)) {
        recordedPresses.add(e);
        recordLeftWith(known, now);
      } else if (planRank(known) > planRank(leftWith(now))) {
        recordLeftWith(known, now);
      }
      markUpgradeStarted(now);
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
