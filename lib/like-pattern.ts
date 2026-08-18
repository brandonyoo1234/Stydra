/**
 * Turning what someone typed into a LIKE pattern that means it literally.
 *
 * The friend search built its pattern as `%${query}%` and handed it straight
 * to PostgREST. Three characters in that string aren't text:
 *
 *   `_`  matches any single character, and it is the most common punctuation
 *        in a username — searching for `jane_doe` also found `janeXdoe`, and
 *        the person you wanted could be pushed out of the ten results by the
 *        people you didn't.
 *   `%`  matches anything at all, so a search for `100%` returned strangers
 *        and a search for `%` returned ten arbitrary members.
 *   `*`  is PostgREST's own spelling of `%`, rewritten before Postgres ever
 *        sees the pattern.
 *
 * Postgres LIKE escapes the first two with a backslash. The third can't be
 * escaped — the rewrite happens above Postgres, on a character it doesn't
 * know is quoted — so it becomes `_`, a single-character wildcard, which
 * still matches the asterisk it stands for. That over-matches by one
 * character in a name almost nobody has, and the alternative is failing to
 * find a real person who does.
 */

/**
 * A `%…%` pattern matching `query` as text.
 *
 * Backslash first, and in one pass, so an escape can't be escaped again: two
 * passes would turn `\` into `\\` and then into `\\\\`, matching two literal
 * backslashes instead of one.
 */
export function containsPattern(query: string): string {
  const escaped = query.replace(/[\\%_*]/g, (c) => (c === "*" ? "_" : `\\${c}`));
  return `%${escaped}%`;
}

/**
 * How well a name answers the search: 0 is exact, 1 starts with it, 2 contains it.
 *
 * The database is asked for more matches than the screen shows, because a
 * `limit` takes whichever rows the query plan reaches first — so the exact
 * match could sit outside the window while ten partial ones filled it. That is
 * the whole failure this ordering exists to prevent: searching a username you
 * know, and not being shown the person who has it.
 */
export function matchRank(name: string, query: string): number {
  const n = name.trim().toLowerCase();
  const q = query.trim().toLowerCase();
  if (n === q) return 0;
  if (q && n.startsWith(q)) return 1;
  return 2;
}

/**
 * Best matches first, then alphabetical, then by what is in the rows — so the
 * same search twice looks the same.
 *
 * The last of those three is not decoration. Two people can hold one username:
 * nothing in the schema stops it, and `isUsernameTaken` is a check-then-insert,
 * which is exactly how `profiles` grew duplicate rows. Two equal names left a
 * sort answering "neither", and a comparator that answers neither leaves the
 * pair in the order it was handed them — which for a read with no ORDER BY is
 * no order at all. This list is then cut to ten, so that non-answer decided
 * which of the two students was shown and which was not shown at all, and it
 * decided it again differently on the next search of the same name.
 */
export function rankByMatch<T>(rows: readonly T[], query: string, nameOf: (row: T) => string): T[] {
  return [...rows].sort((a, b) => {
    const byRank = matchRank(nameOf(a), query) - matchRank(nameOf(b), query);
    if (byRank !== 0) return byRank;
    const byName = nameOf(a).localeCompare(nameOf(b));
    if (byName !== 0) return byName;
    const [left, right] = [JSON.stringify(a), JSON.stringify(b)];
    return left < right ? -1 : left > right ? 1 : 0;
  });
}
