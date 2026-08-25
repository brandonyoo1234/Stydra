/**
 * Who the daily reminder reaches, and when the run has to stop.
 *
 * The cron sends one email per student with cards due, and each one costs three
 * sequential round trips: a Haiku call for the subject, a Resend send, and a
 * write marking them as done for the day. A second or two each, and they add up
 * in a single function invocation.
 *
 * `app/api/cron/reminders` declared `export const maxDuration = 60`. That line
 * was written to raise the ceiling — but this project runs on Fluid compute,
 * where the platform's own default is 300 seconds, so the line was lowering the
 * budget to a fifth of what the run already had. Whatever the number, the loop
 * had no idea it existed: it kept starting sends until the platform killed the
 * function mid-request, which is the expensive way to stop. The kill is abrupt,
 * so `Response.json(stats)` never runs and the log shows a timeout and nothing
 * else. Nobody finds out how many students were left.
 *
 * The part that actually costs subscriptions is quieter. `listUsers` returns a
 * stable order and the once-a-day guard only knows about today, so tomorrow's
 * run walks the same list from the same end and stops in about the same place.
 * The same prefix of students gets a reminder every single day; everyone past
 * the cutoff gets one never — and "never" is not a delay, it's the retention
 * feature not existing for them. On a growing list the people it misses are
 * whichever end the ordering puts last, and that is exactly as likely to be
 * every student who signed up this month.
 *
 * So: order by who has waited longest, using the mark the cron already writes,
 * and stop starting work before the platform stops it for us. A run that can't
 * reach everyone now reaches a *different* set tomorrow, which turns a hard
 * cutoff into a rotation — everyone hears from us, some a few days apart — and
 * it says in its own response how many it had to leave.
 */

/**
 * The route's `maxDuration`, mirrored here so the budget can be derived from it.
 *
 * Route segment config has to be a literal the bundler can read without running
 * anything, so the route can't import this — `tests/reminder-queue.test.ts`
 * checks that the two agree instead.
 */
export const REMINDER_MAX_DURATION_S = 300;

/**
 * Left unspent, for the send already in flight when the budget runs out.
 *
 * One recipient costs a model call plus an email plus a write; this is roughly
 * ten times that, because overshooting means the platform kill we're avoiding.
 */
export const REMINDER_HEADROOM_MS = 25_000;

/** How long the loop may go on starting new sends. */
export const REMINDER_BUDGET_MS = REMINDER_MAX_DURATION_S * 1000 - REMINDER_HEADROOM_MS;

/** A student to email, and when we last did. */
export type Recipient = {
  id: string;
  /** `profiles.last_reminder_sent`, or null for someone we've never emailed. */
  lastSent?: string | null;
};

/**
 * Longest wait first.
 *
 * Never-emailed sorts before every date because `""` is less than any ISO
 * string — a sentinel date would have to be older than the oldest real one, and
 * this is the same rule with nothing to keep in sync. Ties break on id so two
 * runs over the same data agree; without it a truncated run could cut the list
 * at a different place each time and skip someone twice in a row.
 */
export function sendOrder<T extends Recipient>(users: readonly T[]): T[] {
  return [...users].sort((a, b) => {
    const aSent = a.lastSent ?? "";
    const bSent = b.lastSent ?? "";
    if (aSent !== bSent) return aSent < bSent ? -1 : 1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

/** What the cron reads off a profile row before it decides to email. */
export type ReminderProfile = {
  user_id: string;
  username?: string;
  reminders_enabled?: boolean;
  last_reminder_sent?: string;
  language?: string;
};

/**
 * One entry per student, out of a read that can return more than one row each.
 *
 * `new Map(rows.map((p) => [p.user_id, p]))` is one row per user only if the
 * table has one row per user. `profiles` has its unique index now —
 * db/profiles-unique.sql has been run, and what that stops is a *new*
 * duplicate, on the database it was run against; the write that races the Lemon
 * Squeezy webhook is what makes them — so what that Map really kept
 * was whichever row PostgREST happened to return last, across pages this code
 * doesn't control the order of.
 *
 * Two of these fields decide whether an email goes out, and on both the safe
 * answer is the strict one rather than the last one:
 *
 *   - `reminders_enabled: false` on any row is an opt-out. Someone who turned
 *     reminders off and kept receiving them has no reason left to believe the
 *     switch does anything, and it is the one setting here whose failure lands
 *     in their inbox rather than on a screen they can reload.
 *   - `last_reminder_sent` is the latest of them, so the once-a-day guard
 *     can't be talked out of it by an older row. ISO-8601 sorts as text.
 *
 * The other two are only ever rendered, so the first row carrying anything
 * wins: a blank name on one row shouldn't cost the greeting on another.
 */
export function profilesByUser(rows: readonly ReminderProfile[]): Map<string, ReminderProfile> {
  const merged = new Map<string, ReminderProfile>();
  for (const row of rows) {
    const id = row.user_id;
    if (typeof id !== "string" || !id) continue;
    const seen = merged.get(id);
    if (!seen) {
      merged.set(id, { ...row });
      continue;
    }
    if (row.reminders_enabled === false) seen.reminders_enabled = false;
    const sent = row.last_reminder_sent;
    if (sent && (!seen.last_reminder_sent || sent > seen.last_reminder_sent)) {
      seen.last_reminder_sent = sent;
    }
    if (!seen.username && row.username) seen.username = row.username;
    if (!seen.language && row.language) seen.language = row.language;
  }
  return merged;
}

/** Why a student is not being emailed, before anything about their cards. */
export type PrefsSkip = "opted-out" | "prefs-unknown";

/**
 * What a missing profile row means, which depends on whether the read finished.
 *
 * Every reason not to email somebody lives in `profiles`: the opt-out the
 * unsubscribe link writes, and the mark that says we already wrote today. The
 * cron reads that table in pages, and a page that fails takes rows with it
 * without saying which — so "no row for this student" arrives in two shapes
 * that look identical from here.
 *
 * On a whole read it means what it has always meant: they never opened
 * settings, and reminders are on by default. On a short one it means that *or*
 * their row is in the part that didn't arrive, and there is nothing left to
 * tell the two apart. The costs are not symmetric. Holding somebody back for a
 * day costs one reminder, and tomorrow's run sends it. Emailing on the guess
 * costs the unsubscribe: a student who turned reminders off and got one anyway
 * has been shown that the switch does nothing, and that is the setting whose
 * failure lands in an inbox rather than on a screen they can reload.
 *
 * So the absence is only read as consent when the read was complete.
 */
export function prefsVerdict(
  prof: ReminderProfile | undefined,
  prefsComplete: boolean,
): PrefsSkip | null {
  if (!prof) return prefsComplete ? null : "prefs-unknown";
  return prof.reminders_enabled === false ? "opted-out" : null;
}

/** A `card_progress` row, at the three columns "how many cards" is a question about. */
export type DueRow = { user_id: string; pack_id: number; card_index: number };

/**
 * Which packs each student can still study — the ones they made and the ones
 * they joined, for everybody at once.
 *
 * The per-student version of this is `readOwnedAndShared` in lib/study-packs.ts,
 * and it is the same union for the same reason: a progress row in a shared pack
 * is the member's own, and a screen that joins progress to owned packs only
 * drops it.
 */
export type PackAccess = {
  /** `packs`, at id and owner. */
  owned: readonly { id: number; user_id: string }[];
  /** `pack_members`, at pack and member. */
  joined: readonly { pack_id: number; user_id: string }[];
};

/**
 * Cards due per student, counted the way the app counts them.
 *
 * The cron used to count `card_progress` rows — `select("user_id")`, one bump
 * per row — and a progress row is not a card. lib/review-queue.ts has said so
 * at length since `oneRowPerCard` was written: the table's unique index is a
 * migration (db/one-row-per-key.sql covers it, and it has been run), so
 * wherever that file has not been pasted in, two tabs racing on one card leave
 * two rows and the same card counts twice. Every screen de-duplicates. The
 * email didn't, so it advertised a number the queue behind it disagreed with —
 * and the student who clicked through found the shortfall themselves.
 *
 * The row that outlives its pack is the worse half. Nothing deletes a
 * `card_progress` row when a student is removed from a shared pack, and
 * lib/pack-delete.ts cleans the child tables best-effort "on the understanding
 * that what is left is rows nothing reads". This read them. A student dropped
 * from a study group kept every row they had rated in its pack, each with a
 * `next_review` receding further into the past, and so was told "you have 30
 * cards due" every morning for a queue that opens empty — with no way to clear
 * it, because the cards are not theirs to clear. An unsubscribe link is the
 * only thing in that email that works, which makes this a defect that spends
 * the list.
 *
 * So: one entry per (student, pack, card), and only in packs that student can
 * still open. Both rules are the ones the screens already apply.
 *
 * What is deliberately left out is the third rule `cardsForRows` applies — that
 * the index still points at a card with both sides. Answering that means
 * reading the `flashcards` jsonb of every pack in the system inside one cron
 * invocation, which is the read this job has always refused. So the count can
 * still run ahead of the queue by cards a student trimmed out of their own
 * deck: a bounded overcount, in their own pack, from an edit they made.
 */
export function dueByUser(rows: readonly DueRow[], access: PackAccess): Map<string, number> {
  // A pack with nobody on it opens for nobody. Checked here rather than on the
  // rows, which is where it looks like it belongs: a progress row missing its
  // user is already dropped by the lookup below, because no key it can build
  // matches a pack. What isn't safe is writing a keyless pack into this set —
  // then the blank row and the blank owner agree, and the two of them count
  // each other.
  const reachable = new Set<string>();
  for (const p of access.owned) if (p.user_id) reachable.add(`${p.user_id}:${p.id}`);
  for (const m of access.joined) if (m.user_id) reachable.add(`${m.user_id}:${m.pack_id}`);

  const seen = new Set<string>();
  const counts = new Map<string, number>();
  for (const row of rows) {
    if (!reachable.has(`${row.user_id}:${row.pack_id}`)) continue;
    const card = `${row.user_id}:${row.pack_id}:${row.card_index}`;
    if (seen.has(card)) continue;
    seen.add(card);
    counts.set(row.user_id, (counts.get(row.user_id) ?? 0) + 1);
  }
  return counts;
}

/**
 * How recently a student must have studied to be worth emailing, or null for
 * everyone with cards due.
 *
 * Reads `REMINDER_ACTIVE_WITHIN_DAYS`. Unset is the behaviour this job has
 * always had, so the gate is something a deployment turns on rather than
 * something a deploy imposes.
 *
 * It exists because of what the mail log says. Gmail refused 65 of the 66
 * reminders this domain has sent — `550-5.7.1`, every one of them transient,
 * not a single spam complaint among them. That is not content scoring, it is a
 * new sending domain with no reputation, and the only thing that builds one is
 * mail that people open. Every send to somebody who last studied in June is a
 * send that will not be opened, and during a warm-up those are the expensive
 * ones: they are most of the volume and none of the signal.
 *
 * A daily cap would be the other lever and it would be theatre here — the list
 * is about seven students a day, already under any cap worth writing. Who is
 * mailed is the only dial with anything on it.
 *
 * Deliberately unbounded above: 3650 is a fine way to say "everyone", and a
 * number that large is indistinguishable from unset, which is the default. What
 * is rejected is a value that isn't a positive whole number — a blank, a typo,
 * a `14d` — and rejection means the gate is off. A parse that fell back to some
 * small default instead would read an environment mistake as an instruction to
 * stop emailing most of the list, and nobody would find out from a 200.
 */
export function activeWindowDays(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const n = Number(trimmed);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/**
 * Whether there is still time to start another send.
 *
 * Asked before the paid work, never during it: the point is to stop cleanly
 * with the response intact, not to abandon an email halfway out the door.
 */
export function outOfTime(
  startedAt: number,
  now: number,
  budgetMs: number = REMINDER_BUDGET_MS,
): boolean {
  return now - startedAt >= budgetMs;
}
