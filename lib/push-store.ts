import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Where a student's push subscriptions live — `auth.users.app_metadata.push`.
 *
 * A `push_subscriptions` table would be the textbook home, and the brief spells
 * one out. It is not shipped, because this wave cannot run a migration and a
 * seam that detects a table nobody has created is code that is dead on the day
 * it lands and stays dead until somebody pastes SQL. `app_metadata` is writable
 * today, by the service role only (a student cannot edit their own, unlike
 * `user_metadata`), and it already arrives with every `listUsers` page the cron
 * fetches — so the send half reads subscriptions without a single extra query.
 *
 * The cost is size: `app_metadata` is embedded in every access token this user
 * is issued, and a subscription is ~300 bytes of endpoint plus keys. Hence the
 * cap of one. One device is the honest scope anyway — a student reviews on
 * their phone, and a second subscription mostly means the same person on a
 * laptop getting the same nudge twice.
 */
export type PushSub = {
  /** The push service URL the payload is POSTed to. */
  endpoint: string;
  /** base64url P-256 public key of the subscription (encryption). */
  p256dh: string;
  /** base64url 16-byte auth secret. */
  auth: string;
  /** IANA zone from the browser, or null when it sent something unusable. */
  tz: string | null;
  /** ISO timestamp of the subscribe, for debugging a stale endpoint. */
  at: string;
};

/** Newest wins; `app_metadata` rides in every access token, so one is the cap. */
export const MAX_SUBS = 1;

/** Steps in the day 1/3/7 "you never made a pack" nudge. Stops at 3. */
export const MAX_PUSH_STEP = 3;

type AppMetadata = Record<string, unknown>;

/**
 * The subscriptions in an `app_metadata` blob, defensively.
 *
 * This value is whatever was last written into the auth row — by this code, by
 * a future version of it, or by hand in the Supabase dashboard. Every field is
 * re-checked rather than cast, because a malformed entry here would otherwise
 * reach `webpush.sendNotification` as an object missing `keys` and throw inside
 * the cron's send loop.
 */
export function subsFrom(meta: unknown): PushSub[] {
  const raw = (meta as AppMetadata | null | undefined)?.push;
  if (!Array.isArray(raw)) return [];
  const out: PushSub[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const e = entry as Record<string, unknown>;
    if (typeof e.endpoint !== "string" || !e.endpoint) continue;
    if (typeof e.p256dh !== "string" || !e.p256dh) continue;
    if (typeof e.auth !== "string" || !e.auth) continue;
    out.push({
      endpoint: e.endpoint,
      p256dh: e.p256dh,
      auth: e.auth,
      tz: typeof e.tz === "string" ? e.tz : null,
      at: typeof e.at === "string" ? e.at : "",
    });
  }
  return out;
}

/** How far through the 1/3/7 nudge this account is. Out-of-range reads as done. */
export function pushStepFrom(meta: unknown): number {
  const raw = (meta as AppMetadata | null | undefined)?.push_step;
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0) return 0;
  return Math.min(Math.trunc(raw), MAX_PUSH_STEP);
}

/**
 * The list after adding `next`, newest first, deduped on endpoint, capped.
 *
 * Pure so the cap and the dedupe are testable without a Supabase double. The
 * dedupe matters more than it looks: a browser re-subscribing with the same
 * endpoint is the common case (permission re-granted, `syncPush` after a key
 * change), and without it a cap of one would evict the user's only real device
 * in favour of a duplicate of itself.
 */
export function mergeSubs(existing: PushSub[], next: PushSub): PushSub[] {
  const kept = existing.filter((s) => s.endpoint !== next.endpoint);
  return [next, ...kept].slice(0, MAX_SUBS);
}

/**
 * Read-modify-write of one user's `app_metadata`, preserving every other key.
 *
 * `updateUserById` replaces the whole `app_metadata` object, so the current one
 * has to be read first — a blind write would drop whatever Supabase or a future
 * feature keeps in there (`provider`, `providers`, and anything added later).
 *
 * Returns false rather than throwing: every caller is either an API route that
 * turns it into `server_error`, or the cron, which must not abort a whole run
 * because one account's write failed.
 *
 * The `try` is what makes that sentence true rather than nearly true. These two
 * calls answer `{ error }` for everything GoTrue can name, but they reject on
 * the layer underneath it — a socket reset, a DNS failure, an abort — and the
 * cron's push pass has no per-user catch of its own. Without this, one
 * unreachable moment on one account ends the pass, and the ninety-odd students
 * after that one in the list get no notification that night.
 */
async function patchMeta(
  admin: SupabaseClient,
  userId: string,
  patch: (meta: AppMetadata) => AppMetadata | null,
): Promise<boolean> {
  try {
    const { data, error } = await admin.auth.admin.getUserById(userId);
    if (error || !data?.user) return false;
    const meta = (data.user.app_metadata ?? {}) as AppMetadata;
    const next = patch({ ...meta });
    // null means "nothing changed" — skip the write rather than spend a round
    // trip re-issuing this user's tokens for an identical value.
    if (!next) return true;
    const { error: writeError } = await admin.auth.admin.updateUserById(userId, {
      app_metadata: next,
    });
    return !writeError;
  } catch {
    return false;
  }
}

/** Store a subscription for this user. Idempotent on endpoint. */
export function saveSub(admin: SupabaseClient, userId: string, sub: PushSub): Promise<boolean> {
  return patchMeta(admin, userId, (meta) => ({ ...meta, push: mergeSubs(subsFrom(meta), sub) }));
}

/**
 * Drop one endpoint.
 *
 * Called by the cron when a push service answers 404 or 410 — the two codes
 * that mean the subscription is gone for good, as opposed to a 429 or a 5xx,
 * which mean try again tomorrow.
 *
 * There is deliberately no route behind this. Turning reminders off is the
 * switch that was already in Settings: `prefsVerdict` gates the push pass from
 * the same `profiles` row the email half reads, so one "no" silences both
 * channels — which is what a student who turned reminders off meant. The
 * `endpoint === null` arm below is for the caller that would drop every device
 * at once if that switch ever moves in here.
 */
export function removeSub(
  admin: SupabaseClient,
  userId: string,
  endpoint: string | null,
): Promise<boolean> {
  return patchMeta(admin, userId, (meta) => {
    const before = subsFrom(meta);
    // null means "every device" — what the off switch means to the student
    // holding one of them; they should not have to visit their other browser.
    const kept = endpoint === null ? [] : before.filter((s) => s.endpoint !== endpoint);
    if (kept.length === before.length) return null;
    return { ...meta, push: kept };
  });
}

/** The day key of this account's last push, or null. One nudge a day, per channel. */
export function pushSentDayFrom(meta: unknown): string | null {
  const raw = (meta as AppMetadata | null | undefined)?.push_sent;
  return typeof raw === "string" && raw ? raw : null;
}

/**
 * Mark a push as sent today, and advance the 1/3/7 counter when it was that one.
 *
 * Deliberately not `profiles.last_reminder_sent`. That column is the email
 * half's own mark — the once-a-day guard, the queue's sort key, and the "one
 * activation nudge ever" cap all read it — so writing it here would mean a
 * push silently deciding who gets an email tomorrow. Push keeps its own mark,
 * in its own store, and the two channels cannot reach each other.
 */
export function notePushSent(
  admin: SupabaseClient,
  userId: string,
  day: string,
  advanceStep = false,
): Promise<boolean> {
  return patchMeta(admin, userId, (meta) => {
    const next: AppMetadata = { ...meta, push_sent: day };
    if (advanceStep) {
      // Re-read rather than trust the caller's copy: the cron's snapshot of
      // app_metadata is minutes old by the time the loop reaches this user.
      const current = pushStepFrom(meta);
      if (current < MAX_PUSH_STEP) next.push_step = current + 1;
    }
    return next;
  });
}
