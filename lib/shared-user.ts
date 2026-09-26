/**
 * One `getUser()` for the parts of a screen that ask it at the same moment.
 *
 * /pack/<id> asked the auth server who the reader was twice, two milliseconds
 * apart: once from the page's own load (lib/pack-load.ts) and once from the
 * tutor chrome, which app/loading-wrapper.tsx mounts on the same screen in the
 * same commit. Same client, same token, same answer — and a second round trip
 * on the wait for the sample's first card, the one screen the product is for.
 * Measured on Slow 4G, the press on "Study a ready-made pack" sent two
 * `GET /auth/v1/user` before the card was up, on every run.
 *
 * So both ask here. A call that finds one already in flight for the same
 * access token is handed that one. An answer that named a user is kept for
 * KEEP_MS after it lands, because on a hard load the chrome's chunk arrives a
 * couple of seconds after the page asked, and it is the same question with the
 * same token. Anything else — no user, an error, a rejection — is dropped the
 * moment it settles, so the next caller asks again: a session outage is
 * something to retry, never something to remember.
 *
 * Keyed on the token rather than on nothing, so that nothing here can outlive
 * the session it describes: a sign-out leaves no token, and a sign-in as
 * somebody else or a refresh leaves a different one, and either way the next
 * caller asks the server. With no token there is nothing to share and nothing
 * to key on, so the call goes straight through — that is `getUser()` answering
 * "nobody", and it is the client's own to answer.
 *
 * The token comes from `getSession()`, which reads storage: it goes to the
 * network only to refresh a token that has expired, and `getUser()` would have
 * waited on that refresh anyway.
 */

/** How long an answer that named a user is handed to the next caller asking with the same token. */
export const SHARED_USER_KEEP_MS = 10_000;

/** The shape of `getUser()`'s answer this needs to read: whether it named a user. */
type UserAnswer = { data: { user: unknown }; error: unknown };

/** The shape of `getSession()`'s answer this needs to read: the access token. */
type SessionAnswer = { data: { session: { access_token?: string | null } | null } };

/** The slice of a Supabase client this uses. */
export type SharedUserClient<Answer extends UserAnswer> = {
  auth: {
    getSession(): Promise<SessionAnswer>;
    getUser(): Promise<Answer>;
  };
};

type Held = { token: string; answer: Promise<unknown>; landedAt: number | null };

/** Per client, so two clients never answer for each other. */
const held = new WeakMap<object, Held>();

async function accessToken(client: SharedUserClient<UserAnswer>): Promise<string | null> {
  try {
    const { data } = await client.auth.getSession();
    return data.session?.access_token || null;
  } catch {
    return null;
  }
}

/**
 * `client.auth.getUser()`, shared with every other caller asking with the same
 * access token while it is in flight, and for SHARED_USER_KEEP_MS after it
 * named a user. Resolves and rejects exactly as `getUser()` does.
 */
export async function sharedGetUser<Answer extends UserAnswer>(
  client: SharedUserClient<Answer>,
  now: () => number = Date.now,
): Promise<Answer> {
  const token = await accessToken(client);
  if (!token) return client.auth.getUser();
  const last = held.get(client);
  if (last && last.token === token && (last.landedAt === null || now() - last.landedAt < SHARED_USER_KEEP_MS)) {
    return last.answer as Promise<Answer>;
  }
  const answer = client.auth.getUser();
  const entry: Held = { token, answer, landedAt: null };
  held.set(client, entry);
  answer.then(
    (a) => {
      if (held.get(client) !== entry) return;
      if (a.data.user && !a.error) entry.landedAt = now();
      else held.delete(client);
    },
    () => {
      if (held.get(client) === entry) held.delete(client);
    },
  );
  return answer;
}

/**
 * `client` with `getUser()` shared, for a reader that takes a client rather
 * than calling `sharedGetUser` itself — `startPackLoad` on the pack page.
 */
export function withSharedUser<Session extends SessionAnswer, Answer extends UserAnswer>(client: {
  auth: { getSession(): Promise<Session>; getUser(): Promise<Answer> };
}): { auth: { getSession(): Promise<Session>; getUser(): Promise<Answer> } } {
  return {
    auth: {
      getSession: () => client.auth.getSession(),
      getUser: () => sharedGetUser(client),
    },
  };
}
