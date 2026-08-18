/**
 * Which query a search panel's answer is about.
 *
 * A search box holds two different strings and only ever remembered one. The
 * text in the box is whatever the student has typed since; the answer below it
 * — the rows, "No one found with that username.", "Couldn't run that search."
 * — was raised for the string that was in the box when Search was pressed.
 * app/friends/page.tsx kept the answer in three pieces (`searchResults`,
 * `searched`, `searchFailed`) and never kept the query any of them came from,
 * so every one of them went on describing a box that had moved on.
 *
 * The sentence is the plain harm. A student searches `sam`, is told nobody has
 * that username, realises they meant `samuel`, types it — and the screen, which
 * has been asked nothing about `samuel`, still says nobody has that username.
 * They stop, because it looks like an answer. So does the red line: a search
 * that failed keeps saying so under a name that was never sent anywhere, which
 * reads as that name being the problem.
 *
 * The rows are the same defect wearing a control. Each one carries Add friend,
 * Accept, or a status pill — claims about a specific pair of people — and after
 * an edit they are claims about people the student is no longer looking for,
 * sitting under a box that names somebody else. An in-flight search lands the
 * same way: the reply to `sam` arrives after the box already says `samuel`.
 *
 * So the answer travels with the query it answers, and the panel draws it only
 * while the box still holds that query. Otherwise there is nothing to say, and
 * saying nothing is the whole of what a screen that has not been asked knows.
 *
 * Trimmed on both sides, because the search itself runs on `searchQuery.trim()`
 * — a trailing space is not a different question, and blanking a real answer
 * for one would be this rule doing the same kind of harm in the other
 * direction. Case is not folded: `ilike` finds the same people either way, but
 * the ranking that decides which ten of them are shown is not case-blind, so
 * `Sam` and `sam` are two questions with two different answers.
 *
 * Pure, and separate from the page, so the rules can be checked without a
 * browser: see tests/search-answers-the-query.test.ts.
 */

/** An answer that has been raised, and the query it was raised for. */
export type SearchAnswer<T> = {
  /** The text that was searched for. */
  query: string;
  /** The read failed, so this says nothing about who exists. */
  failed: boolean;
  /** What came back. Empty on a failure, and empty on a search that found nobody — `failed` is what tells those two apart. */
  rows: T[];
};

/** What the panel under the box may say. */
export type SearchOutcome<T> =
  /** Nothing has been asked about the text in the box. Draw nothing at all. */
  | { kind: "idle" }
  /** The search for this text failed. */
  | { kind: "failed" }
  /** This text was searched and found nobody. */
  | { kind: "none" }
  /** These are the people this text found. */
  | { kind: "results"; rows: T[] };

/**
 * The query a box's text stands for — the same trim the search itself does, so
 * the string an answer is filed under and the string it is checked against are
 * arrived at the same way.
 */
export function searchTerm(text: string): string {
  return text.trim();
}

/**
 * What the panel may say about the text currently in the box.
 *
 * @param answer  the answer last raised, or null if none has been
 * @param typed   the text in the box now, exactly as the student left it
 */
export function answerFor<T>(answer: SearchAnswer<T> | null, typed: string): SearchOutcome<T> {
  // Nobody has searched. The box is not a question until it is asked.
  if (!answer) return { kind: "idle" };

  // An empty box is not a question. The search returns before it runs on one,
  // so nothing files an answer under an empty query — but a panel that would
  // say "no one found with that username" over a box with no username in it is
  // the same defect as the one below, and it is one line to rule out.
  const term = searchTerm(typed);
  if (!term) return { kind: "idle" };

  // Asked about something else since. Whatever was found for the old query is
  // not an answer to the one on screen, and the panel has not been asked that.
  if (term !== searchTerm(answer.query)) return { kind: "idle" };

  // Before the count, always. A read that failed came back with no rows too,
  // and "no rows" spelled as "no one found with that username" is a statement
  // about the person searched made by the thing that failed to look.
  if (answer.failed) return { kind: "failed" };

  if (answer.rows.length === 0) return { kind: "none" };

  return { kind: "results", rows: answer.rows };
}
