/**
 * The quota wall on /solve: when it is drawn, where, and what takes it down.
 *
 * Seen before this, on a free account back on /solve with its five solves
 * spent: a meter reading "5/5" over the drop zone and the camera button, both
 * live. The student photographed the problem, the phone uploaded it, and the
 * answer was a refusal: the amber box and the buy button arrived only with the
 * 403. The count that draws the meter is the same count the server refuses
 * on, so the screen already knew. /notes walls on arrival for the same reason
 * (app/notes/page.tsx, `wallAtTop`).
 *
 * And nothing on the screen listened for the purchase. A student who bought
 * from that box in the tab it opened came back to the box, still selling Pro,
 * with a live buy button under it.
 */
import { PLAN_SOLVE_QUOTA, quotaFor } from "@/lib/plan";
import { isPaid } from "@/lib/paid-return";
import type { Allowance } from "@/lib/usage-month";

/** Which offer the wall makes: Pro to a free account, Max to a Pro one. */
export type SolveWallKind = "free" | "plan";

/**
 * The wall this month's count raises by itself, before any request.
 *
 * Null when there is no count to go on. `readAllowance` answers null for a
 * plan it could not read, for an unlimited plan (Max) and for a count that did
 * not come back, and none of those is a spent month. A plan that is not known
 * raises nothing either: the sentence names the plan.
 */
export function solveWallOnArrival(usage: Allowance | null, plan: string | null): SolveWallKind | null {
  if (!usage || plan === null) return null;
  if (usage.used < usage.quota) return null;
  return plan === "free" ? "free" : "plan";
}

/**
 * The one wall on the screen, or none.
 *
 * `refused` is the server's answer to a request (a 403 with a quota code) and
 * `arrival` is the count's. Both can be true at once: a refusal, then Clear.
 * One answer comes back so the box is drawn once, and the server's kind wins
 * because its sentence is the one on screen.
 *
 * `replacesPicker`: with the month spent and no photo picked, the drop zone
 * and the camera button are doors to a refusal, and the wall stands where they
 * stood. A photo already picked keeps its preview: the wall the count raises
 * waits for that, and only for that.
 *
 * It used to wait for an answer too. An answer put back from the last visit
 * (lib/solve-store.ts) kept the whole screen it was left on, picker included,
 * and a solve that works always leaves one for seven days. So the account
 * this wall was built for, back within the week of its last free solve, got
 * the live picker again: photograph, upload, a 403, and the answer it had
 * been keeping wiped by the new photo on the way.
 *
 * `overAnswer`: that answer is still drawn, under the wall and untouched. The
 * wall takes the picker's place and nothing else, and the screen is told an
 * answer follows it so it can leave room between the two.
 */
export function solveWall(screen: {
  refused: SolveWallKind | null;
  arrival: SolveWallKind | null;
  photo: boolean;
  answer: boolean;
}): { kind: SolveWallKind; replacesPicker: boolean; overAnswer: boolean } | null {
  const atArrival = screen.arrival !== null && !screen.photo;
  const kind = screen.refused ?? (atArrival ? screen.arrival : null);
  if (kind === null) return null;
  return { kind, replacesPicker: atArrival, overAnswer: atArrival && screen.answer };
}

/**
 * Whether "Try another problem" is offered under an answer.
 *
 * Not once the month is spent. The button clears the kept answer
 * (lib/solve-store.ts) to make room for the next photo, and with no solve left
 * there is no next photo this month: a free student at 5/5 who pressed it lost
 * the answer for good and was left with the wall alone, on that visit and on
 * every reload after it. With a solve left, or no count at all, it clears and
 * the picker comes back, as it always did.
 *
 * It asks the count and the refusal, not the wall. The wall waits while a
 * photo is on screen, and the fifth solve's own answer is read with its photo
 * still held: no wall there, the month spent all the same, and the button
 * asked of the wall was drawn. One press took the photo and the answer, and
 * the wall then stood where the picker had been.
 */
export function canTryAnother(month: { refused: SolveWallKind | null; arrival: SolveWallKind | null }): boolean {
  return month.arrival === null && month.refused === null;
}

/**
 * A sentence and what fills it. The first name is quoted because
 * tests/i18n-vars.test.ts reads every braced `key` with a `vars` beside it as
 * a sentence being named, and this is the shape of one, not one.
 */
export type SolveWallSentence = { "key": "errors.quotaSolveFree" | "errors.quotaSolvePlan"; vars: Record<string, number> };

/**
 * What a wall the count raised says: the key and the vars the 403 would have
 * carried for the same account (`enforceSolveQuota` in lib/rate-limit.ts), so
 * the box reads the same whether a request raised it or the count did. The
 * free sentence names what Pro gives; the Pro one has only its own ceiling.
 *
 * Here rather than in the page so that which kind gets which sentence can be
 * run: a free student read the Pro sentence with every test green while this
 * was a ternary inside the component.
 *
 */
export function solveWallSentence(kind: SolveWallKind, quota: number): SolveWallSentence {
  return kind === "free"
    ? { key: "errors.quotaSolveFree", vars: { quota, pro: PLAN_SOLVE_QUOTA.pro } }
    : { key: "errors.quotaSolvePlan", vars: { quota } };
}

/**
 * Whether a plan read takes the wall down.
 *
 * The free wall sells Pro, so any paid plan answers it. The Pro wall sells
 * Max, and only a plan with no ceiling on solves answers that one: a second
 * read of "pro" is the plan the student already had.
 */
export function liftsSolveWall(kind: SolveWallKind, plan: string): boolean {
  return kind === "free" ? isPaid(plan) : !isFinite(quotaFor(PLAN_SOLVE_QUOTA, plan));
}
