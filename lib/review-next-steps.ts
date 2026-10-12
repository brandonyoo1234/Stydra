/**
 * What the daily review's finish offers besides the way out.
 *
 * The finish is where a student has just spent three minutes on their cards
 * and is most willing to spend three more, and it ended on one button, "Back
 * to dashboard". The caught-up screen of the same route already offered a quiz
 * and the weak spots; the finish offers them too, and the two questions that
 * decide them are here so they can be tested without a browser: which pack the
 * quiz is on, and whether a card was left on Forgot.
 */

/** The part of a dealt card the choice reads. */
type Dealt = { packId: number };

/**
 * The pack "Take a quiz" opens after a session over `cards`.
 *
 * The daily review draws from every pack at once, and a quiz is on one. The
 * one with the nearest exam still to come, when any pack in the session has
 * one: that is the pack the day's new cards were dealt from, and the one a
 * quiz is most worth. With no exam ahead, the pack most of the session's cards
 * came from. A tie goes to the pack dealt first, so the answer does not move
 * between two renders of the same session.
 *
 * `examDates` holds day keys (`YYYY-MM-DD`, lib/exam-dates.ts), which sort as
 * text. An exam before `today` is over and decides nothing. `null` for a
 * session with no cards: there is nothing to quiz on.
 */
export function quizPackFor(
  cards: readonly Dealt[],
  examDates: ReadonlyMap<number, string> | undefined,
  today: string,
): number | null {
  // In the order the packs were first dealt; a Map keeps insertion order.
  const dealt = new Map<number, number>();
  for (const card of cards) dealt.set(card.packId, (dealt.get(card.packId) ?? 0) + 1);

  let pick: { packId: number; exam: string | null; count: number } | null = null;
  for (const [packId, count] of dealt) {
    const day = examDates?.get(packId);
    const exam = day && day >= today ? day : null;
    const better = pick === null
      || (exam !== null && (pick.exam === null || exam < pick.exam))
      || (exam === pick.exam && count > pick.count);
    if (better) pick = { packId, exam, count };
  }
  return pick ? pick.packId : null;
}

/**
 * Did any card end this session on Forgot?
 *
 * `again` is the queue positions rated Forgot on the first pass (the cards the
 * second-look lap deals once more) and `rescued` the ones answered with
 * anything but Forgot on that second look. A card got right the second time is
 * not what "Weak spots" is offered for; one left on Forgot, or one whose
 * second look never came, is.
 */
export function leftOnForgot(again: readonly number[], rescued: readonly number[]): boolean {
  return again.some((at) => !rescued.includes(at));
}

/**
 * Leave for `href`, the way `by` says (`leaveBy`, lib/review-session.ts).
 *
 * The dashboard link's wait ends in the dashboard by name. A link to anywhere
 * else that borrowed it would wait for the ratings in flight and then open the
 * dashboard, so the next steps leave through this: the address is the link's
 * own.
 */
export function exitTo(
  href: string,
  by: "replace" | "assign",
  location: { assign(url: string): void; replace(url: string): void },
): () => void {
  return by === "replace" ? () => location.replace(href) : () => location.assign(href);
}
