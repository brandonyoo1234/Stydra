import type { QuizQuestion } from "@/lib/quiz-shape";
import type { QuizReasons } from "@/lib/quiz-reasons";

/**
 * What the quiz start screen offers after a start that failed, and the finished
 * run Retake holds on to until a new quiz has actually arrived.
 *
 * Retake clears the stored run so the start screen opens clean, and then asks
 * for new questions. When that request fails there is no new quiz and, until
 * this, no old one either: the score, the missed questions and the reason
 * bought for each were gone on the press, for a request that returned nothing.
 */

/** A finished run as the results screen draws it, held in memory across Retake. */
export type KeptRun = {
  questions: QuizQuestion[];
  answers: (number | null)[];
  explanations: QuizReasons;
  current: number;
  /** The run's own stamp. The stored score names it, so the two still match after a reload. */
  generatedAt: number;
  /** The score this run beat, as the results said it. Read, never recorded again. */
  lastScore: number | null;
};

/**
 * The run to hold on to, or null when there is nothing finished to go back to.
 * Only a finished run is kept: one still being taken is not cleared by anything
 * here, and a run with no stamp was never saved in the first place.
 */
export function keptRun(run: {
  finished: boolean;
  questions: QuizQuestion[];
  answers: (number | null)[];
  explanations: QuizReasons;
  current: number;
  generatedAt: number | null;
  lastScore: number | null;
}): KeptRun | null {
  if (!run.finished || run.generatedAt === null || run.questions.length === 0) return null;
  return {
    questions: run.questions,
    answers: run.answers,
    explanations: run.explanations,
    current: run.current,
    generatedAt: run.generatedAt,
    lastScore: run.lastScore,
  };
}

/** What the failed start screen draws under its alert. */
export type FailedStartOffers = {
  /** A press that asks again. Not drawn where asking again cannot work. */
  retry: boolean;
  /** A link to the plans, for the one refusal a plan changes. */
  plans: boolean;
};

/**
 * `rate_month` is the month's allowance spent (lib/rate-limit.ts). It resets on
 * the 1st, so Try again is a button that fails every time until then. A free
 * account is shown the plans instead; a paid one is not sent to a page whose
 * first offer is the plan it is already on. A plan nobody could read is not
 * taken as free.
 *
 * Every other failure keeps Try again: a burst clears in seconds, and an
 * outage or a timeout is worth one more press.
 */
export function failedStartOffers(code: string | null | undefined, plan: string | null | undefined): FailedStartOffers {
  if (code !== "rate_month") return { retry: true, plans: false };
  return { retry: false, plans: plan === "free" };
}
