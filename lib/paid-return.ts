/**
 * What /upload does for a student who paid from its own wall.
 *
 * Seen in a browser before this, on both ways back from the checkout:
 *
 * - Back to the same page (the tab kept it, or the in-app browser's back
 *   button restored it): the plan read had already flipped to Pro, and the
 *   screen still said they had used all their free packs, in the amber box
 *   with a buy button under it, beside a meter reading "Free packs 3/3". The
 *   student had just paid to make that box go away.
 * - Back to a fresh page (Instagram's browser opens the checkout in the same
 *   tab, and the page is not always kept): the notes or topic they had typed
 *   were gone. The box was empty on the one visit where they had just paid to
 *   build a pack out of what was in it.
 *
 * So the wall comes down the moment the plan read says paid, with one line
 * saying what to do now; and a checkout link pressed on this screen puts what
 * the student typed where a fresh page can find it again, under their own
 * account and in this tab only (lib/checkout-draft.ts).
 */
import { isPlan, planRank, type Plan } from "@/lib/plan";
import { isBillingHref } from "@/lib/plan-refresh";
import type { CheckoutDraft } from "@/lib/checkout-draft";

/** Anything a plan read can answer that is above the free plan. */
export function isPaid(plan: string | null | undefined): boolean {
  return planRank(plan) > planRank("free");
}

/**
 * Whether a free-quota wall may be drawn for this plan: for anything that is
 * not known to be paid.
 *
 * Not `plan === "free"`. null is a plan read that failed or has not answered,
 * and the screens send that press to the server rather than guess; when the
 * server then refuses with quota_packs_free, it has said the account is free,
 * and a wall that waits for the client to agree is a refusal with nothing on
 * the screen. Only a plan that reads paid takes the wall down.
 */
export function showsFreeWall(plan: string | null | undefined): boolean {
  return !isPaid(plan);
}

/**
 * The plan went from free to paid while this screen was open.
 *
 * `before` is the plan the screen was showing. Only a known "free" counts as
 * the other side: null is "nobody has answered yet", and the first answer to a
 * page that has just mounted is not a purchase — it is every subscriber
 * opening the page.
 */
export function justPaid(before: string | null, after: string): boolean {
  return before === "free" && isPaid(after);
}

/**
 * The plan to name in "You're on {plan}", or null when there is no name this
 * app can honestly print for it. A plan string it has never seen is still paid
 * (see `planRank`), and the wall still comes down for it — the line just
 * doesn't guess a name.
 */
export function paidPlanName(plan: string | null | undefined): Exclude<Plan, "free"> | null {
  return isPlan(plan) && plan !== "free" ? plan : null;
}

/** The part of the form a checkout link carries. */
export type DraftForm = { topicOpen: boolean; topic: string; notes: string };

/**
 * What to keep when a link is pressed on /upload: the box the student is
 * typing in and what is in it, if the link goes to the checkout, and null for
 * every other link. A blank box is kept too. It still says the student left
 * for the checkout from here (see lib/checkout-draft.ts).
 */
export function checkoutStash(href: string | null | undefined, form: DraftForm): CheckoutDraft | null {
  if (!isBillingHref(href)) return null;
  return form.topicOpen ? { box: "topic", text: form.topic } : { box: "notes", text: form.notes };
}

/**
 * What the mount's own plan read may still put on screen when it answers.
 *
 * The mount reads the plan and this month's count together, and the count can
 * take seconds (postgrest-js retries a 503 after 1, 2 and 4 s). The plan
 * refresh can answer in that time. On a tab back from the checkout it will,
 * once the webhook lands. Its answer is the later one, and it is only given
 * once: the refresh reports a plan when it changes, not again. Before this,
 * the mount's older "free" was written over the refresh's "pro". The free meter
 * came back, and so did the wall with its buy button. Nothing re-read the plan
 * until the tab went stale.
 *
 * So when the refresh has spoken (`heard`), its plan stands. The count stands
 * only if it was read against that same plan. A count read under the free plan
 * says nothing about Pro's allowance.
 */
export function afterMountRead<A>(
  read: { plan: string | null; allowance: A | null },
  heard: string | null,
): { plan: string | null; allowance: A | null } {
  if (heard === null || heard === read.plan) return read;
  return { plan: heard, allowance: null };
}
