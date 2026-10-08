/**
 * Which line the home's Momentum rail prints under the streak.
 *
 * The count of cards reviewed today lives in localStorage (lib/daily.ts says
 * why), so it is a fact about this browser. The study day lives in
 * `study_sessions`, so it is a fact about the student. The rail asked only the
 * first: Chrome right after the one-press handoff out of Instagram's browser,
 * or a laptop after a queue cleared on the phone, drew "Nothing reviewed yet
 * today" directly under a hero saying "Today already counts, so your 1-day
 * streak is safe". Both came from the same visit.
 *
 * When the server holds today and this browser counted nothing, the line says
 * the day happened and claims no number, because this browser never saw one.
 */
export type MomentumLineKey = "home.cardsReviewedToday" | "home.studiedToday" | "home.nothingReviewed";

/**
 * @param reviewedToday Cards this browser counted today.
 * @param studiedToday The server's answer for today, or `null` when the study
 *   days could not be read. Unknown keeps the old line: a failed read is not
 *   evidence that anybody studied.
 */
export function momentumLineKey(reviewedToday: number, studiedToday: boolean | null): MomentumLineKey {
  if (reviewedToday > 0) return "home.cardsReviewedToday";
  return studiedToday === true ? "home.studiedToday" : "home.nothingReviewed";
}
