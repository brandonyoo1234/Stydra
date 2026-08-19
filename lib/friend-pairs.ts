/**
 * One pair of people, one answer — out of every row the pair owns.
 *
 * The `friends` table stores a relationship as a row, and nothing stops a pair
 * having more than one. Two people who press Add on each other in the same
 * minute each get a pending row, because the read that plans the press and the
 * insert that follows it are two round trips with no unique key underneath
 * them; lib/friend-request.ts exists because that has already happened, and
 * calls accepting the inbound row "the repair". Repaired or not, the rows stay,
 * and every screen that describes the pair has to describe it from all of them.
 *
 * The three tabs of app/friends/page.tsx do: each one filters the whole list,
 * so a pair holding two rows is drawn on two of them. `planSearchRow` did not.
 * It took `friends.find((f) => f.id === userId)`, and `readFriendships` pages on
 * `id`, so the list arrives oldest row first — which makes the row it picked the
 * oldest one about that pair, every load, for good. The oldest row is the one
 * that says least about where the pair actually got to.
 *
 * So: Bob presses Add on Alice while she is pressing Add on him. Row 10 is his,
 * pending; row 11 is hers, pending. He answers her from the Requests tab, row 11
 * turns accepted, and row 10 stays pending because nothing ever looks at it
 * again. Alice is now on Bob's Friends tab — and searching her name puts a grey
 * "Pending" pill beside her, drawn off row 10, which reads as "you asked, sit
 * tight": the one thing it isn't, and the exact sentence `planSearchRow`'s own
 * docblock says it was written to stop saying. Two tabs of one screen then
 * contradict each other about one pair, and the contradiction does not clear.
 * Before he answers her it is worse the other way: the pill stands where the
 * Accept that answers her belongs, on the tab he went looking for her on.
 *
 * So the rows about a pair are ranked by how much each settles:
 *
 *   accepted  >  their request, waiting  >  your request, waiting  >  anything else
 *
 * `accepted` first because if any row says accepted then these two are friends,
 * and the Friends tab is already saying so. Their request above yours because it
 * is the half of the pair with something to do, and because it is what pressing
 * Add would do — see `planFriendRequest`, which reaches for the same row. A
 * status this build has not heard of last: it is the one the screen can say
 * least about, and the render has only two words to draw.
 *
 * Ties broken by the lowest `friend_row_id`, which is `planFriendRequest`'s
 * tie-break too — so when the control says Accept it names the row the button
 * will actually accept, rather than a second row that happens to say the same
 * thing.
 *
 * Pure, so the answer can be checked against every ordering of the same rows:
 * see tests/one-pair-one-answer.test.ts.
 */

/** One line of the friends list, as app/friends/page.tsx keeps it. */
export type PairRow = {
  /** The other person's user id. */
  id: string;
  status: string;
  direction: "sent" | "received";
  friend_row_id: number;
};

/**
 * How much a row settles about the pair. Higher wins.
 *
 * Exported because the rule is a ranking, and a ranking that only exists inside
 * a `sort` callback is a rule with nowhere to check it.
 */
export function pairStrength(row: PairRow): number {
  if (row.status === "accepted") return 3;
  if (row.status === "pending") return row.direction === "received" ? 2 : 1;
  return 0;
}

/**
 * The row that decides what a screen may say about this pair, or null if no row
 * is about them.
 *
 * @param rows    every row the friends list holds — about everybody, filtered
 *                here rather than trusted
 * @param userId  the other person
 */
export function strongestPairRow(rows: PairRow[], userId: string): PairRow | null {
  let best: PairRow | null = null;
  for (const row of rows) {
    if (row.id !== userId) continue;
    if (
      best === null ||
      pairStrength(row) > pairStrength(best) ||
      // Same meaning, so the row with the lower id is the one that has been
      // waiting longer — and the one planFriendRequest would act on.
      (pairStrength(row) === pairStrength(best) && row.friend_row_id < best.friend_row_id)
    ) {
      best = row;
    }
  }
  return best;
}
