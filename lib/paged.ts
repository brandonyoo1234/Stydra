/** PostgREST caps a select at 1000 rows and says nothing about the rest. */
export const PAGE_SIZE = 1000;

/** Roughly 200k rows. Past this something is wrong, and a browser tab that
 *  keeps paging forever is worse than an incomplete answer. */
export const MAX_PAGES = 200;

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

/**
 * The same read, for an API that counts pages instead of rows.
 *
 * Supabase's auth admin takes `{ page, perPage }` and is 1-based, so it can't
 * go through `fetchAllRows` — and the one place that reads every account had
 * therefore hand-rolled the loop and dropped the error on the floor. That is
 * the failure this whole file exists to prevent, in the read a daily job is
 * built on: a first page that fails leaves the caller holding an empty list,
 * which looks exactly like an empty table.
 *
 * `complete` carries the same meaning as above, and the same warning: an
 * incomplete read hands back a *prefix*, and a prefix of a user list is a
 * subset of people it is easy to serve forever without noticing.
 */
export async function fetchAllPages<T>(
  build: (page: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
  pageSize: number = PAGE_SIZE,
  maxPages: number = MAX_PAGES
): Promise<{ rows: T[]; complete: boolean; error: unknown }> {
  const rows: T[] = [];

  for (let page = 1; page <= maxPages; page++) {
    const { data, error } = await build(page);
    if (error) return { rows, complete: false, error };
    if (!data) return { rows, complete: false, error: null };
    rows.push(...data);
    // Short page means last page — including a page of zero, which is how a
    // table whose length is an exact multiple of `pageSize` ends.
    if (data.length < pageSize) return { rows, complete: true, error: null };
  }

  return { rows, complete: false, error: null };
}
