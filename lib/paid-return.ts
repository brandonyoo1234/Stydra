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
 * the student typed where a fresh page can find it again (lib/pending-notes.ts,
 * the store /try already carries a draft to this page through).
 */
import { isPlan, planRank, type Plan } from "@/lib/plan";
import { isBillingHref } from "@/lib/plan-refresh";
import { topicFits, tooLittleMaterial } from "@/lib/notes-limits";

/** Anything a plan read can answer that is above the free plan. */
export function isPaid(plan: string | null | undefined): boolean {
  return planRank(plan) > planRank("free");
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
 * typing in, if the link goes to the checkout, and null for every other link.
 * Blank is still an answer — `savePendingNotes` clears on it, so an old draft
 * isn't restored over a box the student had emptied.
 */
export function checkoutStash(href: string | null | undefined, form: DraftForm): string | null {
  if (!isBillingHref(href)) return null;
  return form.topicOpen ? form.topic : form.notes;
}

/**
 * Which box a draft kept at the checkout goes back into.
 *
 * The store holds text and nothing else, because it is shared with /try. So
 * the box is read off the text by the two rules that decide what either box
 * will build from: something that would be refused as notes for being too
 * short, and that the route would take as a topic, was a topic. Notes long
 * enough to generate from go back to the notes box, which is where every
 * draft /try hands over goes too.
 */
export function checkoutDraftBox(text: string): "topic" | "notes" {
  return topicFits(text) && tooLittleMaterial(text) ? "topic" : "notes";
}
