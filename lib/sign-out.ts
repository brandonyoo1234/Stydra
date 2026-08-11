import { forgetSupabaseSession } from "@/lib/store-sweep";

/**
 * The one Sign out that actually signs out.
 *
 * Three buttons called `supabase.auth.signOut()`, ignored what it returned, and
 * navigated away — the header on the signed-in home, the one at the bottom of
 * /profile, and the last step of deleting an account in /settings. That reads
 * like a total operation and isn't one.
 *
 * `signOut` is a network call before it is a local one. Read from the installed
 * SDK (`@supabase/auth-js`, `GoTrueClient._signOut`): it takes the access
 * token, asks the server to revoke it, and on any error other than 404, 401,
 * 403 or a missing session it returns that error **without clearing local
 * storage**. So the ordinary failures — a phone that lost signal, a café portal
 * that swallowed the request, Supabase having a bad minute — all end with the
 * session still on the device, and the app already showing the signed-out page.
 * `{ scope: "local" }` is not a way around it: that still makes the same
 * request, and only `"others"` skips the local clear.
 *
 * On a personal phone that is a nuisance. On the shared computer this app is
 * built for — the school library, the sibling's laptop, the internet café —
 * it is the next person opening the browser and finding an account.
 *
 * So: ask the server, and if the server doesn't confirm it, take the session
 * off this device anyway. Then leave by a full page load rather than a state
 * change, because clearing storage does not empty the client that is holding
 * the session in memory, and that client's refresh timer would write it
 * straight back.
 */

/**
 * What this needs from a Supabase client, which is one method.
 *
 * Narrow on purpose: it is what makes the behaviour below testable without an
 * SDK, and two of the three call sites reach the client through
 * `lib/supabase-lazy.ts` rather than importing it.
 */
export interface SignsOut {
  auth: { signOut: () => Promise<{ error: { message?: string } | null }> };
}

/**
 * How long to wait for the server before giving up on it.
 *
 * A hang is the failure this is sized for, and it is not hypothetical: the
 * SDK's fetch has no total request timeout, so a socket that is accepted and
 * never answered leaves the promise pending for as long as the tab is open. A
 * button that does nothing at all, forever, is the same harm as one that lies
 * — worse, because there is nothing to read and nothing to press.
 *
 * Well above a working sign-out, which is one small request; short enough that
 * a student in a hurry to leave a shared machine is not standing there.
 */
export const SIGN_OUT_DEADLINE_MS = 6000;

/** The deadline `fetchWithDeadline` gets from `AbortController`. No abort here. */
async function withDeadline<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`sign-out got no answer in ${ms}ms`)), ms);
  });
  try {
    return await Promise.race([work, deadline]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Sign out, and be signed out afterwards either way.
 *
 * Never throws and never rejects. The three callers are click handlers whose
 * only job after this is to be somewhere else, and there is no branch here they
 * could usefully take: the failure path has already done the only thing left to
 * do about it.
 *
 * `forget` and `leave` are injected for the tests — one of them deletes from
 * storage and the other reloads the page, and neither is something a test can
 * be allowed to actually do.
 */
export async function signOutOfThisDevice(
  client: SignsOut | Promise<SignsOut>,
  {
    deadlineMs = SIGN_OUT_DEADLINE_MS,
    forget = forgetSupabaseSession,
    leave = () => {
      window.location.href = "/";
    },
  }: {
    deadlineMs?: number;
    forget?: () => void;
    leave?: () => void;
  } = {},
): Promise<void> {
  let failure: unknown = null;
  try {
    // `{ error }` for a server that answered and said no, a throw for one that
    // didn't answer at all. They mean the same thing here — the token was not
    // revoked and the session was not cleared — so they get the same handling.
    //
    // A promise is allowed for the client because the signed-in home reaches it
    // through `loadSupabase()`, and that is a chunk fetched over the network:
    // it can fail, and a Sign out that does nothing because the SDK never
    // arrived is the same button doing nothing. Inside the deadline, so the
    // download counts against it too.
    const { error } = await withDeadline(
      Promise.resolve(client).then((c) => c.auth.signOut()),
      deadlineMs,
    );
    failure = error ?? null;
  } catch (e) {
    failure = e ?? new Error("sign-out failed with no error");
  }

  if (failure) {
    // The only trace this leaves. Not shown to the student: the sign-out did
    // happen as far as this device is concerned, and the sentence that would be
    // honest — "we couldn't reach the server, so your other devices are still
    // signed in" — is not something to hand someone on their way out of a
    // library.
    console.error("[sign-out] the server never confirmed it; clearing this device anyway:", failure);
    try {
      forget();
    } catch (e) {
      // Storage a browser refuses, which is how Safari's private mode answers.
      // Nothing further to try; the page load below is still worth doing.
      console.error("[sign-out] couldn't clear the stored session either:", e);
    }
  }

  leave();
}
