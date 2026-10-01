/**
 * The pack page's first reads, started together instead of one after another.
 *
 * /pack/<id> used to ask three questions in a row before it drew anything:
 * the pack, then `getUser()` for who is reading it, then — keyed on that
 * answer — the reader's ratings, exam date and plan. Three round trips on the
 * one screen the whole product is for, paid on every visit. On Slow 4G that was
 * about 2.5 seconds of the sample-press → first-card wait, and it was the same
 * again for a returning student tapping a pack on /dashboard.
 *
 * None of the three needed to wait. The pack comes off a select any reader can
 * make, so it never needed the session. The per-user reads need only the
 * reader's id, and `getSession()` has that locally: it reads storage, and only
 * goes to the network to refresh a token that has expired. So everything starts
 * at once, keyed on the stored id, and `getUser()` runs alongside as the
 * verification it always was.
 *
 * The per-user answers are provisional until `getUser()` confirms the same id.
 * `history(confirmedId)` hands back the reads already in flight when the ids
 * match, and otherwise starts them again for the id the auth server gave — the
 * exact reads the page used to make after it asked. A session outage never gets
 * that far: the page stops on the outage (see `isSessionOutage` in the load
 * effect) and the speculative answers are dropped unread. RLS still decides
 * what every one of those reads may see, so starting early changes when the
 * rows arrive, never which rows a reader can get.
 *
 * Every promise started here and possibly never awaited has a rejection
 * handler attached, so a stale run (Retry, a new pack id) or a discarded guess
 * can't surface as an unhandled rejection. The page still awaits the ones it
 * uses, so a throw it waits on still reaches its `.catch` and the Retry banner.
 */

/**
 * The slice of the Supabase auth client this needs. `UserAnswer` is whatever
 * `getUser()` resolves to, handed back untouched.
 */
export type PackLoadAuth<UserAnswer> = {
  auth: {
    getSession(): Promise<{ data: { session: { user: { id: string } } | null } }>;
    getUser(): Promise<UserAnswer>;
  };
};

/**
 * Starts `read` now for the id `sessionUserId` resolves to, and answers for an
 * id confirmed later: the reads already in flight when it is the same id, and
 * a fresh `read(confirmedId)` when it isn't (or when there was no stored id to
 * start with). A stored id that can't be read is treated as none.
 */
export function speculate<T>(
  sessionUserId: Promise<string | null>,
  read: (userId: string) => Promise<T>,
): (confirmedId: string) => Promise<T> {
  const started = sessionUserId.then(
    (id) => (id ? { id, result: read(id) } : null),
    () => null,
  );
  // A guess nobody asks for — the ids differed, or the load stopped on an
  // outage — must not reject into the void.
  started.then((guess) => guess?.result.catch(() => {}), () => {});
  return async (confirmedId) => {
    const guess = await started.catch(() => null);
    if (guess && guess.id === confirmedId) return guess.result;
    return read(confirmedId);
  };
}

/**
 * The id the stored session holds, read from storage (see the note at the
 * top). A rejection here is `speculate`'s to absorb: it reads as no stored id,
 * and the history is read after `getUser()` exactly as it used to be.
 *
 * Exported for /dashboard, which starts its own five reads on the same id for
 * the same reason and confirms them the same way.
 */
export async function storedUserId(client: PackLoadAuth<unknown>): Promise<string | null> {
  const { data } = await client.auth.getSession();
  return data.session?.user.id ?? null;
}

/**
 * Starts the pack read, the `getUser()` verification and the per-user reads in
 * the same tick. `pack` and `user` are the same answers the page used to await
 * one after the other; `history` is `speculate` over the stored session's id.
 */
export function startPackLoad<Pack, UserAnswer, History>(
  client: PackLoadAuth<UserAnswer>,
  readPack: () => PromiseLike<Pack>,
  readHistory: (userId: string) => Promise<History>,
) {
  const pack = Promise.resolve(readPack());
  const user = client.auth.getUser();
  const history = speculate(storedUserId(client), readHistory);
  pack.catch(() => {});
  user.catch(() => {});
  return { pack, user, history };
}
