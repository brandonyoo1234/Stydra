import { authCheckResult } from "@/lib/auth-screen";
import type { AuthHint } from "@/lib/auth-hint";

/**
 * What the shell may conclude from asking who holds this browser's session.
 *
 * `"in"` and `"out"` are answers. `null` means "don't know". It is not a third
 * way of saying "out", because the shell's gate (app/loading-wrapper.tsx) acts
 * on "out" by sending the student to /auth. /auth asks again, finds the session
 * that was there all along, and sends them straight back. A don't-know that
 * lasts turns that into a loop. It ran 74 times in 15 seconds on /dashboard,
 * on nothing worse than a plan read whose 200 held a body that wasn't an
 * array: `readPlan` threw, the shell's one `.catch` read the throw as a
 * sign-out, and it latched.
 *
 * So only an answer can say "out". An answer is a read with no error, or one
 * whose error is the auth server refusing the token (lib/auth-screen.ts draws
 * the same line for /auth). Everything else leaves the student where they are:
 *
 *  - a refresh the platform answered 502/503/504, or a dropped socket, which
 *    supabase-js retries for up to 30 seconds and then reports with the
 *    session still stored;
 *  - a chunk that never arrived, or an SDK that threw.
 *
 * One of those failures does still carry an answer. When the auth server
 * refuses a refresh with a status supabase-js won't retry, which is a 4xx, the
 * SDK deletes the stored session itself before it reports the error. A token
 * that was stored when the read began and is gone when it ends is a session
 * that ended, and the student has nothing left to be signed in with.
 * So the stored token is read on both sides of the read. A token that was
 * never there proves nothing: when localStorage won't take a write, supabase-js
 * keeps a live session in memory, and the hint says "out" for as long as that
 * tab is open.
 *
 * A 500 used to be one of those refusals, though it is the server failing, not
 * refusing: supabase-js deleted the session on it and the shell sent the
 * student to /auth. The browser client's fetch (lib/refresh-fetch.ts) now shows
 * the SDK a 5xx from a refresh as a 503, which it retries with the session
 * kept, so a 500 is a don't-know like the 502 above.
 */
export type SessionVerdict = "in" | "out" | null;

/** A read that came back, as opposed to one that threw. */
export type SessionAnswer = { hasUser: boolean; error: { status?: number } | null };

export function sessionVerdict(
  answer: SessionAnswer | null,
  storedBefore: AuthHint,
  storedAfter: AuthHint,
): SessionVerdict {
  if (answer) {
    const result = authCheckResult(answer.hasUser, answer.error);
    if (result === "signedIn") return "in";
    if (result === "signedOut") return "out";
  }
  return storedBefore === "in" && storedAfter === "out" ? "out" : null;
}

/** The part of a signed-in user the shell uses. */
export type ShellUser = { id: string; created_at?: string };

/** The part of the auth client this asks, so a test can hand it a stub. */
export type SessionReader = {
  auth: {
    getSession(): Promise<{
      data: { session: { user: ShellUser } | null };
      error: { status?: number } | null;
    }>;
  };
};

export type SessionRead<Client> = {
  verdict: SessionVerdict;
  /** Set only with an "in" verdict. */
  user: ShellUser | null;
  /** The client, whenever it loaded, so the caller can listen for what comes next. */
  client: Client | null;
  /** Why there is no verdict, for the console. */
  error: unknown;
};

/**
 * The shell's whole session read, which never rejects. A rejection here was
 * the bug: the shell's `.catch` was the one place it went, and that `.catch`
 * could say only "out".
 *
 * `load` is `loadSupabase` and `stored` is `authHint` in the browser.
 */
export async function readShellSession<Client extends SessionReader>(
  load: () => Promise<Client>,
  stored: () => AuthHint,
): Promise<SessionRead<Client>> {
  const before = stored();
  let client: Client | null = null;
  try {
    client = await load();
    const { data, error } = await client.auth.getSession();
    const user = data.session?.user ?? null;
    const verdict = sessionVerdict({ hasUser: user !== null, error }, before, stored());
    return { verdict, user: verdict === "in" ? user : null, client, error: verdict === null ? error : null };
  } catch (error) {
    return { verdict: sessionVerdict(null, before, stored()), user: null, client, error };
  }
}

/**
 * What an event from supabase-js's `onAuthStateChange` tells the shell, which
 * has already asked for itself.
 *
 * INITIAL_SESSION answers the question the shell's own read asked, and when
 * that read failed supabase-js emits it with no session at all, which is the
 * same don't-know dressed as "out". Every other event is an answer: a session
 * (SIGNED_IN, TOKEN_REFRESHED, USER_UPDATED) is "in", and none (SIGNED_OUT) is
 * "out".
 */
export function authEventVerdict(event: string, hasUser: boolean): SessionVerdict {
  if (event === "INITIAL_SESSION") return null;
  return hasUser ? "in" : "out";
}

/**
 * The shell's signed-in settle, which it reaches two ways and has to reach the
 * same way both times.
 *
 * The first is its own session read. The second is supabase-js answering later
 * what that read couldn't: after a refresh the platform failed, the SDK keeps
 * retrying, and TOKEN_REFRESHED is the answer. That second way used to set the
 * student as signed in and stop there: the nav came back, but the shell never
 * read the plan, which is what gives a subscriber their chrome, and never
 * counted the return visit, on exactly the day a student came back through a
 * bad connection. Measured on /dashboard with a refresh that answered 503 for
 * 75 seconds and then 200: the nav at 79 s, and no return mark at all.
 *
 * `every` runs on each answer that says "in": it is the state that says so.
 * `once` runs the first time an account is settled, and again only for a
 * different account or after `out`: the plan read and the return visit, which
 * an hourly TOKEN_REFRESHED must not repeat.
 */
export function signedInSettle<Extra>(
  every: (user: ShellUser) => void,
  once: (user: ShellUser, extra: Extra) => void,
) {
  let settledFor: string | null = null;
  return {
    in(user: ShellUser, extra: Extra): void {
      every(user);
      if (settledFor === user.id) return;
      settledFor = user.id;
      once(user, extra);
    },
    out(): void {
      settledFor = null;
    },
  };
}
