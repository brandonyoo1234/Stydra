/**
 * The study plan, kept where the student left it.
 *
 * A plan is the most expensive thing the pack screen produces: one model call,
 * counted against the student's fair-use allowance by app/api/study-plan
 * /route.ts and against our own bill either way. It lived in `useState` and
 * nowhere else, so it existed for exactly as long as the tab stayed on that
 * pack. Opening a card, going back, reloading — or simply coming back tomorrow,
 * which is the entire point of a day-by-day plan — put the Generate button back
 * on screen, and pressing it bought a second plan that says something slightly
 * different about the same exam.
 *
 * Browser-local rather than a `study_plans` table, for the same reason
 * lib/daily.ts counts locally: a column means a migration the owner has to run
 * by hand against the live project, and there is a queue of those already. The
 * cost of that choice is honest — a plan doesn't follow the student to their
 * phone — and it is the difference between losing it on every navigation and
 * losing it on a change of device.
 *
 * Keyed per account and per pack (see lib/user-scope.ts). Two students sharing
 * a school computer must not read each other's, and one student's chemistry
 * plan is not their history plan.
 */
import { scopedKey } from "@/lib/user-scope";
import { sweepScoped } from "@/lib/store-sweep";
import { getDaysUntilExam, studyPlanDays } from "@/lib/spaced-repetition";
import { plainPlan } from "@/lib/study-plan-text";

const PLAN_PREFIX = "stydra-study-plan-";

/**
 * The longest plan this will write down, in characters.
 *
 * Not a guess at what a plan weighs — `outputTokens` already bounds that at the
 * model, and the ten locales it is sized for span a factor of four. This is the
 * backstop, because localStorage quota is per-origin and shared with every
 * other key this app writes, and the key it would take room from is the lecture
 * autosave in lib/notes-draft.ts: fifty minutes of transcript that cannot be
 * recorded again, against a plan that can be regenerated for the price of one
 * request. An oversize plan is simply not stored, which is what happened to
 * every plan before this file existed.
 */
const MAX_PLAN_CHARS = 20_000;

/** A plan as it is written down: the text, and what it was written about. */
export type StoredPlan = {
  plan: string;
  /** The model stopped at its ceiling, so the plan ends part-way through. */
  truncated: boolean;
  /** The exam it was written for. A plan is about one date. */
  examDate: string;
  /** Whole days to that exam on the day it was written. */
  daysLeft: number;
};

/** A stored plan that still has a day left in it, and which day today is. */
export type RestoredPlan = StoredPlan & {
  /** 1 on the day it was generated. */
  day: number;
  /** Days the plan covers: `studyPlanDays` of the day it was written. */
  total: number;
};

/**
 * A stored value, read back as the thing it claims to be — or nothing.
 *
 * Everything in localStorage is user-writable text, and this one is JSON, so
 * "it parsed" is not the same as "it is a plan". A stored `plan` that came back
 * as a number would be handed to the renderer, and a `daysLeft` that came back
 * as a string would make every comparison below quietly false — which is the
 * shape of bug that shows a student day NaN of NaN.
 */
function coercePlan(raw: string | null): StoredPlan | null {
  let value: unknown;
  try {
    value = raw === null ? null : JSON.parse(raw);
  } catch {
    return null;
  }
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  // Cleaned on the way out, not on the way in. app/api/study-plan/route.ts has
  // run every reply through `plainPlan` since w45, but a plan is read here every
  // day until its exam, so the ones written before that are still on students'
  // devices as the model typed them: `## Day 1`, `- Review`, a backticked word,
  // `Day 3 — Review`. The screen has no renderer to hide any of it. Nothing is
  // written back — the copy in storage is as it was, and the next plan saved is
  // clean already — and a clean plan passes through `plainPlan` unchanged, so
  // this costs today's plans nothing. A plan that was only decoration comes out
  // empty, and is refused on the line below like any other blank.
  const plan = typeof v.plan === "string" ? plainPlan(v.plan) : "";
  const examDate = typeof v.examDate === "string" ? v.examDate : "";
  const daysLeft = typeof v.daysLeft === "number" && Number.isFinite(v.daysLeft) ? v.daysLeft : null;
  if (!plan.trim() || !examDate || daysLeft === null) return null;
  return { plan, examDate, daysLeft, truncated: v.truncated === true };
}

/**
 * Which day of the plan today is, or nothing if it has run out of them.
 *
 * Answered out of the plan itself — the exam it was written for is stored
 * alongside it — which is what lets the same question be asked about a pack
 * nobody is looking at. See the sweep below.
 */
function planDay(stored: StoredPlan, now: Date): RestoredPlan | null {
  // Day 1 is the day it was written: a plan written with six days to go, read
  // with four left, is on its third day. `studyPlanDays` on both sides of that
  // subtraction is what stops "day 3 of 7" appearing over a plan the route was
  // asked to write in one day — it is the same clamp app/api/study-plan
  // /route.ts sized the request with.
  const total = studyPlanDays(stored.daysLeft);
  const day = stored.daysLeft - getDaysUntilExam(stored.examDate, now) + 1;
  return day >= 1 && day <= total ? { ...stored, day, total } : null;
}

/**
 * The plan this account last generated for this pack, if it is still about
 * today.
 *
 * Three things make a stored plan unusable — it is for a different exam date,
 * it has run out of days, or it isn't a plan — and all three mean it will never
 * be usable again, so this removes what it rejects. It also takes the plans
 * this account left on every other pack that have run out of days, because this
 * screen is the only thing in the app that ever knows one of these keys exists.
 * Two of those three tests need nothing but the plan, and the third — the exam
 * date — is deliberately not applied to another pack, whose plan is about its
 * own exam. See lib/store-sweep.ts.
 *
 * Never called without a date, and it refuses to touch storage without one.
 * `examDate` is null for the moment between mount and the exam row arriving,
 * and a read that deletes on mismatch would therefore delete the plan every
 * single time this screen opened. Making the empty case a no-op puts that
 * ordering in the module rather than in the caller's effect, where the next
 * edit could get it wrong in silence.
 *
 * @param now Injected so a test can be on a different day. Real callers pass
 *   nothing; `getDaysUntilExam` normalises both sides to local midnight.
 */
export function readStudyPlan(
  userId: string | null | undefined,
  packId: number | null,
  examDate: string | null,
  now: Date = new Date(),
): RestoredPlan | null {
  if (!examDate || packId === null) return null;
  const key = scopedKey(PLAN_PREFIX + packId, userId);
  if (!key) return null;
  let restored: RestoredPlan | null = null;
  try {
    const stored = coercePlan(localStorage.getItem(key));
    if (stored && stored.examDate === examDate) restored = planDay(stored, now);
    if (!restored) localStorage.removeItem(key);
  } catch {
    // Storage blocked, or full, or holding something this can't read. Either
    // way there is no plan to restore, which is the answer this screen gave to
    // every visit before this file existed.
  }
  sweepScoped(PLAN_PREFIX, userId, (_key, raw) => {
    const stored = coercePlan(raw);
    return stored === null || planDay(stored, now) === null;
  });
  return restored;
}

/**
 * Write the plan down.
 *
 * Silent on failure, because what failed is remembering the plan rather than
 * producing it: the student is looking at it, and there is nothing they could
 * do about a full disk that would be worth interrupting them for.
 */
export function saveStudyPlan(
  userId: string | null | undefined,
  packId: number | null,
  entry: StoredPlan,
): void {
  if (packId === null || !entry.plan.trim() || entry.plan.length > MAX_PLAN_CHARS) return;
  const key = scopedKey(PLAN_PREFIX + packId, userId);
  if (!key) return;
  const { plan, truncated, examDate, daysLeft } = entry;
  try {
    // Field by field rather than stringifying `entry` whole. The caller is a
    // component, and the day somebody hands this the object it built the
    // request body from, a deck of flashcards goes into the shared store with
    // it — and stays there, because nothing reads it back.
    localStorage.setItem(key, JSON.stringify({ plan, truncated, examDate, daysLeft }));
  } catch {
    // Private mode, or a full quota — see MAX_PLAN_CHARS for whose room this
    // is competing for.
  }
}

/**
 * Forget the plan for this pack.
 *
 * For the change of exam date, which is the one thing a plan cannot survive:
 * every day in it is counted from a date that is no longer the date. The screen
 * drops it from state at the same moment, and `readStudyPlan` would reject the
 * stored copy on the next visit anyway — this is that same deletion, done while
 * the student is watching rather than a day later.
 */
export function clearStudyPlan(userId: string | null | undefined, packId: number | null): void {
  if (packId === null) return;
  const key = scopedKey(PLAN_PREFIX + packId, userId);
  if (!key) return;
  try {
    localStorage.removeItem(key);
  } catch {
    // Nothing to do and nothing to say: the copy on screen is already gone.
  }
}
