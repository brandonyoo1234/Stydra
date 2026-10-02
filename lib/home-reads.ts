/**
 * The signed-in home's five reads, started beside the session check instead of
 * two round trips after it.
 *
 * `/` is the installed app's start URL and the logo in every signed-in header.
 * It is also two pages: app/landing-page.tsx asks who is signed in, and only
 * when that answers does it mount app/signed-in-home.tsx, whose chunk then
 * downloads, and whose effect then starts the reads. Measured on a production
 * build (Fast 4G, 4x CPU, warm cache), the last of the five left about a second
 * after GET /auth/v1/user did, every time, on the screen whose one job is the
 * number on the review button.
 *
 * None of the five needs the check's answer to start. They need the student's
 * id, and the stored session has that without a request — the same thing
 * lib/pack-load.ts does for the pack page and /dashboard for its library. So
 * the landing page asks for the home's chunk with the check, and the reads —
 * `readHome`, written in the home's own file — are primed here the moment both
 * the chunk and the stored id are in hand, and the home takes them when it
 * mounts.
 *
 * What a primed read brings back is used only by a home mounted for the same
 * id, which the landing page mounts only after `getUser()` has named it. For
 * any other answer — signed out, an outage, another account — the rows are
 * never taken, and the check that primed them lets go of them. RLS decides
 * what each read may see either way, so this moves when the rows arrive and
 * never which rows a student can get.
 *
 * One held result, not a cache: `takeHome` hands it over once and forgets it,
 * so a Retry on the home, a second mount, or a visit an hour later always
 * reads again.
 *
 * Nothing here imports the home: this module is loaded by the landing page,
 * and the reader is handed in, so what a signed-out visitor downloads does not
 * grow by the screen they cannot see.
 */
import { sharedGetUser } from "@/lib/shared-user";
import { storedUserId } from "@/lib/pack-load";

/** The one result in flight, and whose it is. */
let held: { userId: string; result: Promise<unknown> } | null = null;
/** Which session check is the newest; an older one primes nothing. */
let checks = 0;

/**
 * Starts the reads for `userId` now and holds them for `takeHome`.
 *
 * Replaces whatever was held: a prime is always the newest question, and the
 * older answer was for an earlier look at this screen. The no-op catch is for a
 * result nobody takes — the session check named nobody, or somebody else — so
 * its failure is not an unhandled rejection; the home that does take it awaits
 * the same promise and sees the rejection itself.
 */
export function primeHome<Client, Result>(
  supabase: Client,
  userId: string,
  read: (supabase: Client, userId: string) => Promise<Result>,
): void {
  let result: Promise<Result>;
  try {
    result = read(supabase, userId);
  } catch (error) {
    result = Promise.reject(error);
  }
  result.catch(() => {});
  held = { userId, result };
}

/**
 * The primed reads for `userId`, once. Null when nothing was primed, when what
 * was primed is another student's, and on every take after the first — and in
 * each case nothing is held afterwards, so the caller reads for itself and no
 * later caller can be handed an answer from before.
 */
export function takeHome<Result>(userId: string): Promise<Result> | null {
  const mine = held;
  held = null;
  return mine && mine.userId === userId ? (mine.result as Promise<Result>) : null;
}

type Answer = { data: { user: unknown }; error: unknown };

/** The slice of the client the session start uses. */
type SessionClient<A extends Answer> = {
  auth: {
    getSession(): Promise<{ data: { session: { access_token?: string | null; user: { id: string } } | null } }>;
    getUser(): Promise<A>;
  };
};

type Reader<Client, Result> = (supabase: Client, userId: string) => Promise<Result>;

/**
 * The landing page's session check for a browser holding a token: `getUser()`
 * asked now, and the reads primed from the stored session's id as soon as the
 * reader is here.
 *
 * `read` is the home's `readHome`, or a promise of it — the landing page hands
 * over the promise of the home's chunk, and null is a chunk that never arrived.
 * The reads start when both it and the stored id are in hand, and only while
 * the check is still unanswered: once it has answered, the home is mounting
 * and reads for itself, and a result primed after that would sit held with
 * nobody to take it until a Retry was handed rows from before the press.
 *
 * What comes back stands where the client stood — `.auth.getUser()` — so the
 * caller reads the answer in the one shape every screen reads it in. It goes
 * through `sharedGetUser`, not the client's own `getUser()`: the language
 * provider in the shell mounts in the same commit and asks the same question
 * with the same token, so a load of `/` sent two GET /auth/v1/user where it now
 * sends one. A failed answer is never kept, so the signed-out and outage
 * branches in the caller see exactly what `getUser()` returned.
 *
 * A stored id that cannot be read is no stored id: nothing is primed, and the
 * home reads after the check, as it always did.
 *
 * Whatever an earlier check left held is let go first, and what this one primed
 * is let go the moment its answer names nobody, names somebody else, or fails.
 * So the only result a home can take is one primed by the check that mounted
 * it: rows read with a token the server had already refused are not waiting
 * for the same student to sign in again through a door that does not prime.
 */
export function startHomeSession<Client extends SessionClient<Answer>, Result>(
  supabase: Client,
  read: Reader<Client, Result> | Promise<Reader<Client, Result> | null> | null,
): { auth: { getUser(): ReturnType<Client["auth"]["getUser"]> } } {
  held = null;
  const mine = ++checks;
  let open = true;
  void Promise.all([storedUserId(supabase), read]).then(
    ([id, reader]) => { if (id && reader && open && mine === checks) primeHome(supabase, id, reader); },
    () => {},
  );
  // The client's own answer type, which `sharedGetUser` hands back untouched.
  const answer = sharedGetUser(supabase) as ReturnType<Client["auth"]["getUser"]>;
  answer.then(
    (a) => {
      open = false;
      const id = (a.data.user as { id?: unknown } | null)?.id;
      if (mine === checks && (!held || held.userId !== id)) held = null;
    },
    () => {
      open = false;
      if (mine === checks) held = null;
    },
  );
  return { auth: { getUser: () => answer } };
}
