"use client";

import { usePlanRefresh } from "@/lib/use-plan-refresh";

/**
 * `usePlanRefresh` for a screen that sells the upgrade: /upgrade itself and the
 * dashboard's nudge.
 *
 * The hook counts any answer that differs from the plan it is handed as the
 * purchase landing, clears the checkout mark and stops polling. These screens
 * hold `null` until their own profile read answers, and the hook starts its
 * post-checkout schedule the moment `userId` arrives — which both of them set
 * before that read. So a student coming back from the checkout, on a fresh
 * page, had the hook's first read race the page's: when the hook won with
 * "free" (the webhook is routinely slower than a page load), `null → "free"`
 * was taken for the purchase, the mark was cleared, and the Pro that landed a
 * few seconds later was never read. The buy button stayed up for someone who
 * had just paid.
 *
 * Handed "free" while the plan is unread, only a paid answer is a move — which
 * is the one this is waiting for. A failed read of the screen's own leaves
 * `plan` null; the hook then still reports a paid plan and stays quiet on Free,
 * so neither screen draws anything it would not have drawn from `null`.
 *
 * Home does the same inline, gated on its `?from=checkout` arrival.
 */
export function useCheckoutPlanRefresh(
  userId: string | null | undefined,
  plan: string | null,
  onPlan: (plan: string) => void
): void {
  usePlanRefresh(userId, plan ?? "free", onPlan);
}
