/**
 * The last problem the photo solver worked through, kept where it was left.
 *
 * A solve is a metered model call — app/api/solve/route.ts counts it against
 * the student's month before it spends anything — and its answer lived in
 * `useState` and nowhere else. The screen's own design is what makes that
 * expensive: it hands back a hint, tells the student to try it themselves
 * ("solve.thinkFirst"), and puts the full solution behind a button. Trying it
 * themselves means putting the phone down, and a phone that has been put down
 * evicts the tab. What they came back to was the camera zone, and the only way
 * back to the hint is to photograph the problem again and pay for it again.
 *
 * The photo is deliberately not part of this. A downscaled camera shot is
 * hundreds of kilobytes of base64, and localStorage quota is per-origin: the
 * room it would take belongs to the lecture autosave in lib/notes-draft.ts,
 * fifty minutes of audio that cannot be recorded again. So a restored answer
 * has no thumbnail, and app/solve/page.tsx draws that panel without one.
 *
 * One slot per account (lib/user-scope.ts). A student photographs one problem
 * at a time, and two of them on a school computer must not read each other's
 * homework.
 */
import { scopedKey } from "@/lib/user-scope";
import { objectFields } from "@/lib/model-json";

const SOLVE_KEY = "stydra-last-solve";

/**
 * How long a worked problem is still worth showing, in milliseconds.
 *
 * The same week the other stores give their work, and for a smaller reason:
 * the restored answer sits *below* the camera zone rather than in place of it,
 * so a stale one is never in the way of the next problem. A week is simply the
 * point past which nobody is still coming back to this question.
 */
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * The most this may take of the shared store.
 *
 * A hint and a solution are a few hundred words each — `outputTokens` bounds
 * them at the model. This is the backstop, and the room it is protecting is
 * the same room lib/study-plan-store.ts names.
 */
const MAX_SOLVE_CHARS = 20_000;

/** A worked problem as it is written down. */
export type StoredSolve = {
  /** What the model called the subject, or nothing if it didn't say. */
  subject: string | null;
  /** Its one-line restatement of the question. */
  problem: string | null;
  /** The nudge the student gets first. */
  hint: string;
  /** The worked answer, which the model may decline to give. */
  solution: string | null;
  /** The model stopped at its ceiling, so the text ends part-way through. */
  hintTruncated: boolean;
  solutionTruncated: boolean;
  /** Whether the student had already asked to see the solution. */
  showSolution: boolean;
  /** When the answer came back, as `Date.now()`. */
  at: number;
};

/** A stored string field, or nothing — `""` and a number both mean nothing. */
function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value : null;
}

/**
 * A stored value, read back as the thing it claims to be — or nothing.
 *
 * The hint is what makes this a solve: the panel is drawn on it being there,
 * and every other field is decoration on it. A stored object without one is
 * not a partial answer to restore, it is a shape this file didn't write.
 */
function coerceSolve(raw: string | null): StoredSolve | null {
  let value: unknown;
  try {
    value = raw === null ? null : JSON.parse(raw);
  } catch {
    return null;
  }
  const o = objectFields(value);
  if (!o) return null;

  const hint = text(o.hint);
  if (!hint) return null;

  const at = o.at;
  if (typeof at !== "number" || !Number.isFinite(at)) return null;

  return {
    subject: text(o.subject),
    problem: text(o.problem),
    hint,
    solution: text(o.solution),
    // `=== true` rather than `Boolean`: a truncation flag decides whether the
    // student is told the answer is incomplete, and "1" is not somebody saying
    // it was. See components/PartialAnswer.tsx.
    hintTruncated: o.hintTruncated === true,
    solutionTruncated: o.solutionTruncated === true,
    showSolution: o.showSolution === true,
    at,
  };
}

/**
 * The last problem this account worked through, if it is still worth showing.
 *
 * Removes what it rejects, for the same reason the other stores do: this is
 * the only sweep the key will ever get.
 *
 * @param now Injected so a test can be on a different day.
 */
export function readSolve(
  userId: string | null | undefined,
  now: number = Date.now(),
): StoredSolve | null {
  const key = scopedKey(SOLVE_KEY, userId);
  if (!key) return null;
  try {
    const last = coerceSolve(localStorage.getItem(key));
    // `Math.abs` so a clock that went backwards — a device correcting its time
    // — reads as old rather than as fresh forever.
    if (last && Math.abs(now - last.at) <= MAX_AGE_MS) return last;
    localStorage.removeItem(key);
  } catch {
    // Storage off, full, or holding something this can't read. Nothing to show,
    // which is what this screen showed on every visit before.
  }
  return null;
}

/**
 * Write the answer down.
 *
 * Silent on failure: the answer is on screen either way, and a student staring
 * at a maths problem is the last person to interrupt about a disk.
 */
export function saveSolve(userId: string | null | undefined, last: StoredSolve): void {
  if (!last.hint.trim()) return;
  const key = scopedKey(SOLVE_KEY, userId);
  if (!key) return;
  const { subject, problem, hint, solution, hintTruncated, solutionTruncated, showSolution, at } = last;
  try {
    // Field by field rather than the object as handed over. The caller is a
    // component that also holds the photo as base64, and the day somebody
    // passes this the wrong object a camera shot goes into the shared store —
    // which is the one thing this module says it will never store.
    const json = JSON.stringify({
      subject, problem, hint, solution, hintTruncated, solutionTruncated, showSolution, at,
    });
    if (json.length > MAX_SOLVE_CHARS) return;
    localStorage.setItem(key, json);
  } catch {
    // Private mode, or a full quota — see MAX_SOLVE_CHARS for whose room this is.
  }
}

/**
 * Forget it.
 *
 * For every moment the answer on screen stops being the answer: a new photo, a
 * new analysis, and the Clear button. Left behind, it would come back under
 * the next problem the student photographs.
 */
export function clearSolve(userId: string | null | undefined): void {
  const key = scopedKey(SOLVE_KEY, userId);
  if (!key) return;
  try {
    localStorage.removeItem(key);
  } catch {
    // Nothing to do and nothing to say: the copy on screen is already gone.
  }
}
