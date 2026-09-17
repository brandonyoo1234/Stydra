/**
 * The exam date somebody gives during onboarding, held until there is a pack
 * to put it on.
 *
 * `exam_dates` is keyed (user_id, pack_id) — see `saveExamDate` in
 * lib/profile.ts — so a date has to belong to a pack, and onboarding happens
 * before there is one. The other two ways to ask the question were a new
 * column on `profiles`, which is a migration run by hand against the live
 * project, and not asking at all, which is what the screen did for a year: the
 * only exam-date entry point in the app sat under the study guide, the
 * concepts and the flashcards on the pack page, so the reminder cron had
 * nothing to send about and the countdown was a feature almost nobody found.
 *
 * So the answer waits in this browser and lands on the first pack the account
 * saves — app/upload/page.tsx writes it through the same `saveExamDate` the
 * pack page uses, then clears it. If they never build a pack, nothing was
 * written anywhere, which is the correct amount of state for a question that
 * was optional.
 *
 * Scoped to the account (lib/user-scope.ts). Onboarding is behind the sign-in
 * gate, so there is always a user to key it to, and on the school computer
 * this app keeps being written for the next student must not inherit somebody
 * else's exam — a date is the one piece of this that would silently rewrite
 * their study plan.
 */
import { scopedKey } from "@/lib/user-scope";
import { dayKey, localDateKey } from "@/lib/dates";

/** Exported for tests/exam-intent.test.ts, which asserts on the stored key. */
export const EXAM_INTENT_KEY = "stydra-exam-intent";

/**
 * Stash the date, and say whether it is actually stashed.
 *
 * Refuses anything that isn't a day key and anything already past. A date
 * behind today is not a deadline, and `studyPlanDays` works backwards from it
 * — see tests/plan-for-an-exam-already-sat.test.ts for what a plan written for
 * one looks like. The `<input type="date">` this comes from carries a `min`
 * that says the same thing; this is the half a keyboard can't get around.
 *
 * The return value is read the way `savePendingNotes`' is: onboarding only
 * tells the student the date is kept when the browser actually kept it.
 */
export function saveExamIntent(userId: string | null | undefined, date: string): boolean {
  const key = scopedKey(EXAM_INTENT_KEY, userId);
  const day = dayKey(date);
  if (!key || !day || day < localDateKey()) return false;
  try {
    localStorage.setItem(key, day);
    return localStorage.getItem(key) === day;
  } catch {
    // A private window, a webview with site data off, a full quota. The date
    // is optional and the screen after this one asks again, so a browser that
    // won't hold it costs one question rather than the signup.
    return false;
  }
}

/**
 * The date this browser is holding for this account, if it is still ahead.
 *
 * Checked again on the way out rather than trusted, because the wait between
 * the two screens has no upper bound: somebody can answer "the 3rd" at
 * onboarding, shut the tab, and come back in May. A date that has gone by is
 * dropped here rather than written onto their first pack, where it would
 * produce a countdown at zero and a study plan for an exam already sat.
 */
export function readExamIntent(userId: string | null | undefined): string | null {
  const key = scopedKey(EXAM_INTENT_KEY, userId);
  if (!key) return null;
  try {
    const day = dayKey(localStorage.getItem(key));
    if (!day) return null;
    if (day < localDateKey()) {
      clearExamIntent(userId);
      return null;
    }
    return day;
  } catch {
    return null;
  }
}

/** Forget it — on the write that consumes it, and on a date that has passed. */
export function clearExamIntent(userId: string | null | undefined): void {
  const key = scopedKey(EXAM_INTENT_KEY, userId);
  if (!key) return;
  try {
    localStorage.removeItem(key);
  } catch {}
}
