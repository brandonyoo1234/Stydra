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
 * refuses a refresh with a status supabase-js won't retry (a 500 included),
 * the SDK deletes the stored session itself before it reports the error. A
 * token that was stored when the read began and is gone when it ends is a
 * session that ended, and the student has nothing left to be signed in with.
 * So the stored token is read on both sides of the read. A token that was
 * never there proves nothing: when localStorage won't take a write, supabase-js
 * keeps a live session in memory, and the hint says "out" for as long as that
 * tab is open.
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
