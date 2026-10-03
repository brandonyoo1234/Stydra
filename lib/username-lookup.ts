/**
 * Whether this account has a username yet — an answer, or "we could not ask".
 *
 * /onboarding decides on it whether to send a returning account on or to offer
 * a new one a name, and every Google sign-in passes through there, because
 * Google cannot tell a new account from a returning one. `readProfile` hands
 * back an error beside the row, and the screen used to keep only the row: a
 * read that timed out on slow mobile data came out as "no username", the
 * account was offered a suggested name, and Continue replaced the handle its
 * friends find it by, rewrote its language, and reported a second
 * complete_registration from a device without the first one's mark.
 *
 * So the read's answer, or `failed` — never a row of `null` standing in for
 * both. Only a read that answered can say there is no name. A read that failed — or threw — is asked again, a bounded number of
 * times with a pause before each, because the failure the screen sees most is
 * one slow request rather than a database that is down; and when every
 * attempt fails it is `failed`, which the screen says out loud with a Retry
 * rather than guessing.
 */
export type UsernameLookup<Row> = { kind: "answered"; row: Row | null } | { kind: "failed" };

type Read<Row> = () => Promise<{ row: Row | null; error: unknown }>;

/** The pause before each retry: three asks in all, the last about 3 s after the first failed. */
export const LOOKUP_RETRY_WAITS_MS = [1000, 2000] as const;

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function lookUpUsername<Row>(
  read: Read<Row>,
  sleep: (ms: number) => Promise<void> = pause,
  waits: readonly number[] = LOOKUP_RETRY_WAITS_MS,
): Promise<UsernameLookup<Row>> {
  for (let attempt = 0; ; attempt++) {
    try {
      const { row, error } = await read();
      if (!error) return { kind: "answered", row };
      console.error("[onboarding] username lookup failed:", error);
    } catch (e) {
      console.error("[onboarding] username lookup failed:", e);
    }
    if (attempt >= waits.length) return { kind: "failed" };
    await sleep(waits[attempt]);
  }
}
