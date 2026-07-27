/** PostgREST caps a select at 1000 rows and says nothing about the rest. */
export const PAGE_SIZE = 1000;

/** Roughly 200k rows. Past this something is wrong, and a browser tab that
 *  keeps paging forever is worse than an incomplete answer. */
const MAX_PAGES = 200;

/**
 * Read every row a query matches, not the first thousand.
 *
 * The silent cap is what makes this necessary. `select("*")` against a table
 * with more than 1000 matching rows returns a truncated list and no error at
 * all, so the caller can't tell a complete answer from a partial one — it just
 * quietly computes on less data than it asked for. A student with more than
 * about seventeen full packs had their card progress cut off mid-way, and
 * every readiness bar on the dashboard read low as a result.
 *
 * `complete` is the thing worth checking. It's false when a page failed, which
 * means the rows returned are a prefix rather than the whole set — usually a
 * reason to show an error rather than render a smaller number as if it were
 * the truth.
 */
export async function fetchAllRows<T>(
  build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>
): Promise<{ rows: T[]; complete: boolean; error: unknown }> {
  const rows: T[] = [];

  for (let page = 0; page < MAX_PAGES; page++) {
    const { data, error } = await build(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1);
    if (error) return { rows, complete: false, error };
    if (!data) return { rows, complete: false, error: null };
    rows.push(...data);
    // A short page is the last page. A full one might not be, so ask again —
    // an exact multiple costs one extra empty request and nothing else.
    if (data.length < PAGE_SIZE) return { rows, complete: true, error: null };
  }

  return { rows, complete: false, error: null };
}
