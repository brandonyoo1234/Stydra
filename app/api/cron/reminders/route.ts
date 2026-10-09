import { SupabaseClient } from "@supabase/supabase-js";
import { adminClient } from "@/lib/supabase-admin";
import { sameSecret } from "@/lib/secret-compare";
import { scrubFbclid } from "@/lib/retention";
import { dayKey, localDateKey, streakFromDays } from "@/lib/dates";
import { chunkIds, fetchAllPages, fetchAllRows, PAGE_SIZE, type PagedQuery } from "@/lib/paged";
import { activationSubject, buildSubject, noPackSubject, sendActivationEmail, sendNoPackEmail, sendReminderEmail } from "@/lib/reminders";
import { runPushSends } from "@/lib/push-send";
import { DEFAULT_LOCALE, isLocale } from "@/lib/i18n/config";
import { saveProfile } from "@/lib/profile";
import { activationPack, activationWindowDays, activeWindowDays, dormantVerdict, dueByUser, noPackEnabled, noPackNudge, outOfTime, ownPackHolders, prefsVerdict, profilesByUser, sendOrder, startersByUser, studiedTodayOn, type DueRow, type PackRow, type ReminderProfile, type StarterPack } from "@/lib/reminder-queue";
import { getDaysUntilExam } from "@/lib/spaced-repetition";

/**
 * Daily re-engagement cron.
 *
 * For every user with spaced-repetition cards due today, send one email nudge
 * to pull them back into the review loop. This is the retention engine:
 * Stydra's "N cards due" signal, delivered instead of just displayed.
 * Triggered by Vercel Cron (see vercel.json) once per day. When the student has
 * an exam inside the fortnight the subject counts down to it instead, which is
 * the strongest reason anybody here has to come back tonight — see
 * `examDaysByUser` below and `buildSubject`.
 *
 * Two more messages go out, each at most once in the life of an account. A
 * student who has a pack and has never rated a card has nothing due — ever —
 * and so was skipped by the run above on every night of that account's life.
 * That is every account an advert buys. See `startersByUser`. And a student who
 * never built a pack has neither a count nor a pack to be told about, which was
 * most of the accounts this product had: see `noPackNudge`.
 *
 * It carries one thing that is not about email. This is the only daily job the
 * app has, so the `fbclid` retention scrub runs from here too — first, before
 * any of the above. db/fbclid-retention.sql schedules itself with `pg_cron`
 * where that extension exists, and on this project it does not; lib/retention.ts
 * has the whole argument.
 *
 * Safety rails:
 *   • Requires Bearer CRON_SECRET (Vercel Cron sends it) so it isn't public.
 *   • No RESEND_API_KEY ⇒ dry-run: reports who WOULD be emailed, sends nothing.
 *   • One email per user per day (last_reminder_sent guard).
 *   • Respects profiles.reminders_enabled (one-click unsubscribe).
 */

export const dynamic = "force-dynamic";
// Spelled out rather than left to the default, now that the push half signs
// VAPID tokens and encrypts payloads with `node:crypto` through web-push:
// neither exists on the edge runtime, and a segment config that drifts would
// fail at send time, at 14:00, with nobody watching.
export const runtime = "nodejs";
// Kept in step with REMINDER_MAX_DURATION_S by tests/reminder-queue.test.ts.
// A literal because route segment config is read without being run — and 60
// used to sit here, which on Fluid compute was a fifth of the platform's own
// default rather than the raise it was written to be.
export const maxDuration = 300;

/**
 * Read every row of a query, not the first thousand.
 *
 * The silent cap is the dangerous part: `select("*")` on a table past 1000
 * rows returns a truncated list with no error, so a caller can't tell a whole
 * answer from the front of one.
 *
 * Thin wrapper over the shared helper: this job would rather send a partial
 * batch than none, so a failed page is logged and dropped here instead of
 * propagated. That trade is only sound where a missing row costs decoration.
 * Two reads in this file are held on those terms, the streak walk and the exam
 * dates, and both cost the same thing when they come up short: a duller subject
 * line on a mail that still goes out. The three reads it does not hold for go
 * direct: the user list, the due count, and the profile prefs each decide
 * whether an email is sent at all, and each answers for its own truncation
 * above rather than logging it here.
 */
async function fetchAll<T>(build: () => PagedQuery<T>, orderBy: string): Promise<T[]> {
  const { rows, complete, error } = await fetchAllRows<T>(build, orderBy);
  if (!complete) console.error("[cron/reminders] paged read was truncated:", error);
  return rows;
}

/**
 * Cards due per user, in one pass instead of a round trip per user.
 *
 * Narrower than the count the app shows, on purpose. `buildReviewQueue` also
 * offers cards the student has never seen, but knowing how many of those a user
 * has means reading the `flashcards` jsonb of every pack of every user inside
 * one invocation. So this email is about cards with a date on them — which is
 * what it says.
 *
 * Someone who has never rated a card has no such cards and never will until
 * they open one, which used to mean they were skipped every night for ever —
 * including every account an advert has ever bought, because `/claim` writes a
 * pack and no progress. They get the other message instead: see the fourth read
 * below and `startersByUser`, which is about a pack rather than a count, and
 * says no number at all.
 *
 * Three reads rather than one, because a `card_progress` row on its own doesn't
 * say whether it points at a card this student can still open. `dueByUser` has
 * the rules and why they are these ones; both extra reads are ids and owners
 * only, no `flashcards`, on a job that already walks the whole progress table.
 *
 * `complete` is passed back rather than swallowed. A short read here doesn't
 * make the count roughly right — it makes packs look like packs the student
 * was removed from, which is the one direction that silently sends nobody an
 * email at all.
 */
async function dueCounts(
  admin: SupabaseClient,
  today: string,
): Promise<{
  counts: Map<string, number>;
  starters: Map<string, StarterPack>;
  startersKnown: boolean;
  /** Everyone who made a pack or was added to one. The sample is neither. */
  holders: Set<string>;
  /** Everyone with any pack row at all, the sample included. */
  packUsers: Set<string>;
  holdersKnown: boolean;
  complete: boolean;
  rows: number;
}> {
  const [progress, owned, joined, rated] = await Promise.all([
    fetchAllRows<DueRow>(
      () => admin.from("card_progress").select("user_id, pack_id, card_index").lte("next_review", today),
      "id",
    ),
    // `title` and `created_at` are the activation nudge's, not the count's: the
    // pack it names and the window that keeps it about a pack somebody made
    // this fortnight. Still no `flashcards` — the jsonb is the read this job
    // has always refused, and refusing it is why the nudge promises no number.
    fetchAllRows<PackRow>(
      () => admin.from("packs").select("id, user_id, title, created_at"), "id",
    ),
    fetchAllRows<{ pack_id: number; user_id: string }>(
      () => admin.from("pack_members").select("pack_id, user_id"), "id",
    ),
    // A second walk of `card_progress`, at one column and with no date on it:
    // who has ever rated a card. The read above it can't answer that — it is
    // filtered to rows due today, so a student who has rated everything into
    // next week is missing from it and would look like somebody who has never
    // started. See startersByUser.
    fetchAllRows<{ user_id: string }>(
      () => admin.from("card_progress").select("user_id"), "id",
    ),
  ]);
  for (const [what, res] of [
    ["progress", progress], ["packs", owned], ["members", joined], ["rated", rated],
  ] as const) {
    if (!res.complete) console.error(`[cron/reminders] ${what} read was truncated:`, res.error);
  }
  return {
    counts: dueByUser(progress.rows, { owned: owned.rows, joined: joined.rows }),
    starters: startersByUser(owned.rows, new Set(rated.rows.map((r) => r.user_id))),
    // The one read whose truncation cannot be shrugged off in the safe
    // direction. A short pack list only loses starters; a short progress list
    // makes a student who is studying look like one who never began, and sends
    // them a message about a pack they have already opened. So a short read of
    // it turns the whole branch off for the run rather than narrowing it.
    startersKnown: rated.complete && owned.complete,
    // Both tables, because a student studying a pack somebody shared with them
    // is not an account that never started, and the nudge reading this says
    // "your first pack takes 20 seconds" to whoever is left. The ready-made
    // sample does not count: it is our deck under their id, and an account
    // holding only that has still made nothing. See ownPackHolders.
    holders: ownPackHolders(owned.rows, joined.rows),
    // The wider set `holders` used to be, kept for the one read that wants it:
    // whose study days to fetch. A student working through the sample has a
    // streak like anybody else, and narrowing that read with the rule above
    // would score it at zero and drop their streak-at-risk push.
    packUsers: new Set([
      ...owned.rows.map((r) => r.user_id),
      ...joined.rows.map((r) => r.user_id),
    ]),
    // The same rule as `startersKnown`, for the same reason and in the same
    // direction: a short read of either table makes a student who has packs
    // look like one who has none, which is the one mail that must never go out.
    // So it turns the branch off for the run rather than guessing.
    holdersKnown: owned.complete && joined.complete,
    complete: progress.complete && owned.complete && joined.complete,
    rows: owned.rows.length + joined.rows.length,
  };
}

/**
 * The days each of these students has studied on.
 *
 * The hand-rolled walk this replaces compared the newest session against
 * today, so anyone who hadn't studied *yet* today scored 0 — and then got an
 * email whose entire subject line was about not breaking a streak it had just
 * decided they didn't have. lib/dates.streakFromDays anchors on yesterday and
 * is covered by tests/streak.test.ts.
 *
 * Returned raw rather than as a streak, because two questions are asked of the
 * same rows: how long the run is, and whether it reached this fortnight at all.
 * One read, both answers, and neither of them a second walk of the table.
 *
 * No clock is passed to either, on purpose, and this is the one caller where
 * that is a decision rather than a default. `new Date()` in the two walks that
 * read this map is the server's, which is UTC on Vercel, while every key in `days` was written by a student's browser
 * — and this job runs at 14:00 UTC, by which hour every zone from UTC+10 east
 * is already on tomorrow. `streakFromDays` takes the day ahead as the anchor
 * for exactly that reason; without it this read, and only this read, scored a
 * student who had just finished studying at zero. The hour was 16:00 until
 * tests/reminder-hour.test.ts moved it, which is why the zone named here is
 * UTC+10 and not Tokyo: at 14:00 UTC Seoul is still on today, at 23:00.
 */
async function studyDaysFor(admin: SupabaseClient, userIds: string[]): Promise<Map<string, string[]>> {
  const days = new Map<string, string[]>();
  // Chunked so the id list can't outgrow the request URL. The loop and the
  // number used to be written out here, a second copy of a rule `pack-delete`
  // also kept privately — and 200 UUIDs is most of the request line on its own,
  // which is why the shared cap is half that. See ID_CHUNK in lib/paged.ts.
  for (const chunk of chunkIds(userIds)) {
    const rows = await fetchAll<{ user_id: string; studied_at: string }>(
      () => admin.from("study_sessions").select("user_id, studied_at").in("user_id", chunk), "id",
    );
    for (const r of rows) {
      const list = days.get(r.user_id) ?? [];
      list.push(dayKey(r.studied_at));
      days.set(r.user_id, list);
    }
  }
  return days;
}

/**
 * How many days each of these students has until their nearest exam.
 *
 * The one fact this email can carry that the student cannot argue with, and
 * the only reason to come back tonight rather than at the weekend. They typed
 * the date in themselves — `saveExamDate` writes one row per pack — so all
 * this does is find the soonest one that has not already passed.
 *
 * Through `fetchAll`, so a failed page is logged and dropped: a missing row
 * here costs a subject line that counts nothing down, and the mail still goes
 * out. That is the whole reason this read is allowed to exist at all, and it
 * is why it is not allowed to throw — nobody should miss a reminder because
 * the table their exam dates live in had a bad night.
 *
 * Dates past today are dropped rather than reported as negative: an exam date
 * stays set once the day is gone, so `getDaysUntilExam` answering -3 is
 * routine and means nothing to count down to. It answers 0 for a date it
 * cannot parse too, and the same floor throws both away.
 */
async function examDaysByUser(admin: SupabaseClient): Promise<Map<string, number>> {
  const rows = await fetchAll<{ user_id: string; exam_date: string }>(
    () => admin.from("exam_dates").select("user_id, exam_date"), "id",
  );
  const now = new Date();
  const soonest = new Map<string, number>();
  for (const r of rows) {
    if (!r.user_id) continue;
    const day = dayKey(r.exam_date);
    if (!day) continue;
    const days = getDaysUntilExam(day, now);
    if (days < 1) continue;
    const seen = soonest.get(r.user_id);
    if (seen === undefined || days < seen) soonest.set(r.user_id, days);
  }
  return soonest;
}

export async function GET(req: Request) {
  // ── Auth ──
  // Dormant-by-default: with no CRON_SECRET set, this endpoint does nothing at
  // all (no DB access, not public). It only activates once you set the secret
  // in the environment, so it's safe to ship to production before you're ready.
  //
  // Dormant and wrongly-guessed answer identically, and that matters: a 503
  // naming CRON_SECRET would tell a stranger both that this endpoint exists and
  // that nothing is guarding it — at the one moment it is least protected. The
  // comparison is constant-time too, because a plain `!==` answers a closer
  // guess more slowly.
  const secret = process.env.CRON_SECRET;
  if (!secret || !sameSecret(req.headers.get("authorization"), `Bearer ${secret}`)) {
    return new Response("Unauthorized", { status: 401 });
  }

  /**
   * Rehearse tonight's run instead of performing it: `?preview=1`.
   *
   * This job is the retention engine and until now nothing could ask it what
   * it was doing. It answers Vercel Cron with a full report — who was skipped
   * for having nothing due, who the gate held, how many mails and pushes went
   * out — and that report goes into a runtime log with no reader. The only
   * other way to see it was to curl the endpoint, which sends real mail to
   * real students, so in practice the question "is the retention engine
   * working" had no safe answer on the one deployment where it matters.
   *
   * `dryRun` already existed and already suppressed the email half, but it was
   * spelled "no RESEND_API_KEY" — a property of the environment, not a request
   * — so production could never take that branch. This is the same rehearsal
   * with a door on it, behind the same Bearer secret as everything else here.
   *
   * It is read-only in every direction, and each of the three has its own
   * reason to be listed rather than assumed:
   *   • no email — it folds into `dryRun`, which also skips the
   *     `last_reminder_sent` mark, so a rehearsal cannot make somebody miss
   *     tomorrow's real send;
   *   • no push, and no pruning of dead endpoints (lib/push-send.ts);
   *   • no fbclid scrub, which is the one write in this route that is not
   *     about email at all, and the one it would be easiest to forget.
   *
   * The answer is in `wouldEmail` and `pushWouldSend`; `sent` and `pushSent`
   * stay zero because nothing was sent. `scrubbed` is left out of the response
   * entirely rather than reported as a zero that would read like a scrub that
   * found nothing.
   */
  const preview = new URL(req.url).searchParams.get("preview") === "1";

  const admin = adminClient("reminders-cron");
  if (!admin) {
    return Response.json({ error: "SUPABASE_SERVICE_ROLE_KEY not configured" }, { status: 500 });
  }

  // ── Retention ──
  // First, and deliberately: this is the only daily job the app has, and the
  // fbclid scrub is the one piece of work in it that is a promise about data
  // rather than a nicety about email. Put it after the walk below and a run
  // that dies partway through — a paged read that fails, a batch that runs out
  // of the 300 seconds — silently stops clearing an advertising identifier,
  // for as many days as nobody reads the logs. It costs one round trip and it
  // cannot fail loudly enough to matter; see lib/retention.ts for why it is
  // here at all rather than in `pg_cron`.
  const scrubbed = preview ? null : await scrubFbclid(admin, "reminders-cron");

  const startedAt = Date.now();
  const today = localDateKey();
  // Either reason is the same behaviour: build the listing, send nothing,
  // write nothing. `preview` is a caller asking; the missing key is a
  // deployment that cannot send even if it wanted to.
  const dryRun = preview || !process.env.RESEND_API_KEY;

  // ── All users (email lives in auth.users) ──
  // Through the paging helper rather than a loop that breaks on error, because
  // this is the read the entire run is built on. A first page that failed used
  // to leave this list empty, walk a loop over nothing, and answer 200 with
  // `sent: 0` — which reads exactly like a day when nobody had cards due. Vercel
  // Cron records that as a success, and the only evidence that the retention
  // engine did not run at all is a number that has a perfectly ordinary
  // explanation. `perPage` is the same constant the helper counts in: a short
  // page is how it knows it has reached the end, so the two cannot drift.
  // `created_at` comes back in this response already, so the no-pack nudge's
  // window costs no read of its own: the fortnight it is bounded to is the age
  // of the account, and this is where the app learns that.
  // `app_metadata` comes back in this response too, and it is where a student's
  // push subscriptions live (lib/push-store.ts) — so the push half below costs
  // this job no read of its own either.
  const userList = await fetchAllPages<{ id: string; email?: string; createdAt?: string; appMetadata?: unknown }>(
    async (page) => {
      const { data, error } = await admin.auth.admin.listUsers({ page, perPage: PAGE_SIZE });
      return { data: data?.users?.map((u) => ({ id: u.id, email: u.email, createdAt: u.created_at, appMetadata: u.app_metadata })) ?? null, error };
    },
    PAGE_SIZE
  );
  if (!userList.complete && userList.rows.length === 0) {
    // Nothing was read, so there is nothing to report on. Failing loudly is the
    // point: a 500 shows up in the cron's history, a cheerful zero does not.
    console.error("[cron/reminders] could not read a single user:", userList.error);
    return Response.json({ error: "could not read the user list" }, { status: 500 });
  }
  if (!userList.complete) {
    // A prefix is still worth emailing — same call the paged reads make — but
    // the tail of the list is the part sendOrder was added to protect.
    console.error(
      `[cron/reminders] user list truncated at ${userList.rows.length}:`,
      userList.error
    );
  }
  const users = userList.rows;

  // ── Profile prefs (opt-out + last-sent + name) ──
  // Keyed by user_id: that's the column linking a profile row to auth.users.id
  // (profiles.id is a separate auto-generated PK). Must match the auth uid we
  // compare against below, or opt-outs and the once-per-day guard silently break.
  // Direct, not through `fetchAll`: this is the read whose truncation the run
  // has to answer for. Every reason not to email somebody lives in it — the
  // opt-out, the once-a-day mark — so a short read doesn't make the batch
  // slightly wrong, it makes it a batch nobody consented to. Empty for any
  // reason and `reminders_enabled === false` is never true, which means the
  // one-click unsubscribe silently stops working for everybody at once, and
  // the students it stops working for learn that from their inbox.
  const profileRead = await fetchAllRows<ReminderProfile>(
    () => admin
      .from("profiles")
      .select("user_id, username, reminders_enabled, last_reminder_sent, language"),
    // `id`, not `user_id`: profiles.id is the auto-generated primary key and so
    // is unique by construction, where user_id's unique index is the one
    // db/profiles-unique.sql adds. That migration has been run — but a page key
    // that holds only on the databases somebody has pasted a file into is not a
    // page key, and this run is the one that answers for a short read.
    "id",
  );
  if (!profileRead.complete && profileRead.rows.length === 0) {
    // The third of the three, and the same call: nothing was read, so nothing
    // here is a preference — it is an absence being read as consent.
    console.error("[cron/reminders] could not read a single profile:", profileRead.error);
    return Response.json({ error: "could not read the reminder settings" }, { status: 500 });
  }
  if (!profileRead.complete) {
    console.error(
      `[cron/reminders] profiles truncated at ${profileRead.rows.length}:`,
      profileRead.error,
    );
  }
  // Not `new Map(profiles.map(...))`, which keeps whichever duplicate row came
  // back last — on this table that decided whether somebody who had opted out
  // got an email. See profilesByUser.
  const pmap = profilesByUser(profileRead.rows);
  // On a complete read, a student with no row has no preferences to break: they
  // never opened settings, and the default is on. On a short one the same
  // absence means the opposite half the time — the row exists and is in the
  // part that didn't arrive — and the two are indistinguishable from here. So
  // when the read is short, only students it actually returned are emailed.
  // The cost of guessing wrong in the other direction is a reminder to
  // somebody who turned reminders off.
  const prefsKnown = profileRead.complete;

  // Both read once, up front. Doing them inside the loop meant two round trips
  // per user in the system — including everyone with nothing due — which is
  // how one invocation turns into a run that stops partway through and emails
  // whichever prefix of users it got to.
  const dueRead = await dueCounts(admin, today);
  if (!dueRead.complete && dueRead.rows === 0) {
    // Same call as the user list above, for the same reason. With no pack list
    // at all every count is zero, every student is filed under "nothing due",
    // and the run answers 200 with `sent: 0` — which is what a quiet Sunday
    // looks like. A 500 shows up in the cron's history instead.
    console.error("[cron/reminders] could not read which packs anyone can study");
    return Response.json({ error: "could not read the pack list" }, { status: 500 });
  }
  const due = dueRead.counts;
  // Keyed by student, holding the newest pack of anyone who has never rated a
  // card. Empty for everybody who is already studying, which is why the branch
  // below can be a map lookup rather than a second pass over the run.
  const starters = dueRead.starters;
  // Everyone with cards due, plus everyone who holds a pack — the second half
  // is for the push pass, whose streak-at-risk message is by definition about
  // students with *nothing* due tonight, and so about people the first half
  // never covered. One more chunked read of a table this job already reads.
  //
  // It cannot change who gets an email, and it is worth saying exactly why,
  // because the honest version is narrower than "the map only grew". Two lines
  // in the loop below read it. `dormantVerdict` is the one that can hold a
  // send back, and it is asked only of a student who is neither a starter nor
  // a no-pack nudge — which is to say only of a student with cards due, who
  // was in `due.keys()` before this line changed and whose entry is byte for
  // byte the one they had. `streakFromDays` is now asked of starters too, and
  // some of them will answer with a real streak where they answered zero
  // yesterday; it reaches nothing, because the only send that carries `streak`
  // is the plain due reminder, and a starter never takes that branch. The one
  // place the new number is visible at all is the `streak` field of a `dryRun`
  // listing — a diagnostic printed on a run that sends nothing.
  const studyDays = await studyDaysFor(admin, [...new Set([...due.keys(), ...dueRead.packUsers])]);
  // Only students with something due can get the subject line this feeds, so
  // an empty map is a run where nobody has an exam booked, not a broken read.
  const examDays = await examDaysByUser(admin);
  // Null unless a deployment set it. See activeWindowDays: this is the warm-up
  // dial, and what it holds back is mail to students who stopped studying —
  // the sends least likely to be opened, on a domain whose whole problem is
  // that nobody opens its mail.
  const activeWithin = activeWindowDays(process.env.REMINDER_ACTIVE_WITHIN_DAYS);
  // On unless a deployment turns it off, which is the only shape a switch can
  // have here without becoming an env var somebody has to set for the cron to
  // work at all. What it turns off is the one message in this job that goes to
  // somebody who has never used the product — and on a sending domain with
  // this one's reputation, that is a decision an owner may want to make
  // without a deploy. REMINDER_NOPACK=0, and nothing else reads it.
  const nopackOn = noPackEnabled(process.env.REMINDER_NOPACK);
  // Fourteen days unless a deployment widens it. Both one-shot nudges are
  // bounded by it, and both are bounded by the same number on purpose: they
  // are one message split by what the account happens to have, so a night that
  // reaches back for the students who made a pack and vanished has no reason
  // to leave out the ones who never made one. See activationWindowDays for why
  // a bad value here means fourteen rather than everyone.
  const activationWithin = activationWindowDays(process.env.REMINDER_ACTIVATION_WITHIN_DAYS);

  const stats = {
    dryRun,
    date: today,
    users: users.length,
    withDue: 0,
    sent: 0,
    skippedOptOut: 0,
    skippedAlreadyToday: 0,
    skippedNoDue: 0,
    skippedNoEmail: 0,
    // Students who had cards due and got nothing because the run ran out of
    // time. Counted rather than inferred: the loop finishes either way (the
    // remaining work is map lookups) so this number is exact, and a run that
    // truncates says so in its own response instead of vanishing into a
    // platform timeout with no output at all.
    skippedOutOfTime: 0,
    // Students the profile read didn't reach. Zero on every ordinary run —
    // `prefsKnown` is only false when a page failed — and on the run where it
    // isn't, this is the number of people who were held back rather than
    // emailed on an assumption.
    skippedPrefsUnknown: 0,
    // Students with cards due who haven't studied inside `activeWithin` days.
    // Always 0 while the gate is off, which is how the response tells a quiet
    // list apart from a gate set too tight.
    skippedDormant: 0,
    // Students the gate would have held back and didn't, because we have never
    // written to them at all. One per account for the life of the account —
    // `last_reminder_sent` goes from null to a timestamp on the first send and
    // never back — so this is a number that falls to zero on its own.
    dormantFirstContact: 0,
    // Students getting the one-time nudge about a pack they have never opened:
    // the funnel's own accounts, which have no cards due and never will until
    // they rate one.
    withActivation: 0,
    // Whether the run could tell a student who never started from one who is
    // studying ahead of schedule. False only when a page of `card_progress`
    // failed, and on that run nobody gets the nudge rather than the wrong
    // person getting it.
    activationKnown: dueRead.startersKnown,
    // Students getting the one-time nudge who have no pack at all: they signed
    // up inside the fortnight, built nothing, and until this existed were the
    // one group this job had never said a word to.
    withNoPack: 0,
    // The pair of the two above, for the branch that has no pack to look at.
    // False when a page of `packs` or `pack_members` failed, and on that run
    // nobody gets it: a student whose packs went missing from the read is
    // exactly who must not be told they have never made one.
    noPackKnown: dueRead.holdersKnown && nopackOn,
    // The window in force, so a run says which rule it applied rather than
    // leaving that to be reconstructed from the dashboard.
    activeWithin,
    truncated: false,
    // Whether `users` above is everyone or just the front of the list. Kept
    // apart from `truncated`, which is about the clock: these fail differently
    // and a run can do both.
    truncatedUsers: !userList.complete,
    // Whether the due count is over everything. A short read of any of the
    // three tables behind it makes cards look not-due rather than due, so this
    // one shows up as students who quietly weren't emailed — the opposite of
    // `truncatedUsers`, and worth telling apart in the log.
    truncatedDue: !dueRead.complete,
    // Whether every preference was read. The one truncation that can't be made
    // up on the next run: an email sent to somebody who opted out is not a
    // reminder that arrives late, it's one that shouldn't have arrived.
    truncatedProfiles: !profileRead.complete,
    errors: [] as string[],
  };
  // In dry-run, list who would be contacted (no PII beyond first email char).
  // `kind` because the two messages read identically here otherwise: an
  // activation nudge is a line with `due: 0` on it, which is exactly what a bug
  // in the due count would also look like.
  // `pack` is the id an activation nudge would name, so a rehearsal can show
  // it is one the student made; `studiedToday` is why a student with a streak
  // has a subject that does not mention it.
  const wouldEmail: { user: string; kind: "due" | "activation" | "nopack"; due: number; streak: number; locale: string; subject: string; pack?: number; studiedToday?: boolean }[] = [];

  // Longest wait first. Any order at all is stable across runs, so a run that
  // can't reach everyone would otherwise serve the same prefix every day and
  // never reach the tail — the students past the cutoff wouldn't get a late
  // reminder, they'd get none, ever. Ordering on the mark the loop already
  // writes turns the cutoff into a rotation.
  const queue = sendOrder(
    users.map((u) => ({ ...u, lastSent: pmap.get(u.id)?.last_reminder_sent ?? null })),
  );

  for (const u of queue) {
    const prof = pmap.get(u.id);
    // One branch, not one per reason: an unhandled reason has to fall through
    // to `continue`, because falling through to the send is how a reason that
    // was added and not wired up here becomes an email. The counter is chosen
    // inside it.
    const skip = prefsVerdict(prof, prefsKnown);
    if (skip) {
      if (skip === "opted-out") stats.skippedOptOut++;
      else stats.skippedPrefsUnknown++;
      continue;
    }
    // `last_reminder_sent` really is a timestamp — it marks a send, not a day —
    // so this asks which day it falls on. The cron runs in UTC, which is what
    // `today` is here too. The read above it is deliberately raw: sendOrder
    // ranks by it, and the time of day is the tie-break.
    if (dayKey(prof?.last_reminder_sent) === today) {
      stats.skippedAlreadyToday++;
      continue;
    }
    if (!u.email) {
      stats.skippedNoEmail++;
      continue;
    }

    const dueToday = due.get(u.id) ?? 0;
    // The other message, and the only one an account that has never rated a
    // card can ever receive. Computed only when nothing is due, so the two can
    // never both be true of one student on one night: a starter is somebody
    // with no `card_progress` row at all, which is also why their count is 0.
    // `u.lastSent` rather than a second read of the column — the queue was
    // built on it, and it is the whole cap: one nudge per account, ever.
    const starter = dueToday > 0 || !stats.activationKnown
      ? null
      : activationPack({ pack: starters.get(u.id), lastSent: u.lastSent, windowDays: activationWithin });
    // The third message, and the last account this job had nothing to say to.
    // Below `starter` and exclusive with it by construction: a student with no
    // pack at all cannot have a starter pack, and `holders` is read rather than
    // inferred from `starters` being empty, because that map is also empty for
    // everyone who is already studying. Same cap as the other nudge, off the
    // same mark — one per account for the life of the account.
    const nopack = dueToday > 0 || starter || !stats.noPackKnown
      ? false
      : noPackNudge({ holdsPack: dueRead.holders.has(u.id), createdAt: u.createdAt, lastSent: u.lastSent, windowDays: activationWithin });
    if (dueToday <= 0 && !starter && !nopack) {
      stats.skippedNoDue++;
      continue;
    }
    if (starter) stats.withActivation++;
    else if (nopack) stats.withNoPack++;
    else stats.withDue++;

    // The engagement gate, above the clock check because it costs a map lookup
    // and saves a send on a domain that cannot spare one. A student held back here isn't marked
    // as reminded, so they keep their place at the front of tomorrow's queue
    // and hear from us again the day they come back.
    //
    // Not asked of a starter: they have never rated a card, so they have
    // usually never studied either, and the gate would hold back the one
    // message that could get them to — for ever, since being away is what keeps
    // them outside the window. `dormantVerdict` has the floor the gate itself
    // needed for the same reason.
    const dormant = starter || nopack ? null : dormantVerdict({
      windowDays: activeWithin,
      studyDays: studyDays.get(u.id) ?? [],
      lastSent: u.lastSent,
    });
    if (dormant === "held") {
      stats.skippedDormant++;
      continue;
    }
    if (dormant === "first-contact") stats.dormantFirstContact++;

    // Before the paid work, never during it: stopping cleanly is the whole
    // point. Everyone past here is counted and skipped, which costs a map
    // lookup each and gives an exact tally of who is still waiting.
    if (outOfTime(startedAt, Date.now())) {
      stats.skippedOutOfTime++;
      stats.truncated = true;
      continue;
    }

    const streak = streakFromDays(studyDays.get(u.id) ?? []);
    // The push pass asks the same question of the same rows with the same
    // function. A streak they kept this morning is not one tonight's mail
    // should tell them not to break.
    const studiedToday = studiedTodayOn(studyDays.get(u.id) ?? [], today);
    // The messages that leave the product, in the language the account reads
    // in. Three things can be in that column and only one of them is a
    // language: a locale code, some text we have no dictionary for, and NULL.
    // All three land on English here, and the difference between them is what
    // English *means* in each case.
    //
    // NULL is the one worth writing down. It means nobody has told us, and it
    // is a value this column can hold only since db/language-unset.sql: it was
    // `not null default 'en'`, so an account made entirely in Sinhala by a
    // visitor who never opened a picker that was already showing them Sinhala
    // claimed English here, in a voice this line could not tell apart from a
    // student choosing it. Every retention email that account got was in the
    // wrong language, and nothing anywhere said so.
    //
    // It still falls back to English, because a cron has no browser to ask and
    // there is no better answer available at 14:00 with nobody in the room.
    // What changed is that the fallback is now reached by an absence rather
    // than by a claim — and app/onboarding/page.tsx and app/language-provider.tsx
    // are what turn the absence into an answer the next time the reader is
    // actually there.
    const locale = isLocale(prof?.language) ? prof.language : DEFAULT_LOCALE;
    // All three subjects come out of the dictionaries now; `buildSubject` says
    // what used to be here instead and why it went. The two nudges name no
    // number at all, because there is no honest one to name — the number of
    // cards a pack holds needs the `flashcards` jsonb this job never reads, and
    // a subject that names a number the screen disagrees with is the failure
    // `dueByUser` already exists to stop.
    const subject = starter
      ? await activationSubject(locale)
      : nopack
        ? await noPackSubject(locale)
        : await buildSubject({ due: dueToday, streak, username: prof?.username, locale, examDays: examDays.get(u.id) ?? null, studiedToday });

    if (dryRun) {
      wouldEmail.push({
        user: u.id.slice(0, 8), kind: starter ? "activation" : nopack ? "nopack" : "due", due: dueToday, streak, locale, subject,
        ...(starter ? { pack: starter.id } : nopack ? {} : { studiedToday }),
      });
      continue;
    }

    const result = starter
      ? await sendActivationEmail({ to: u.email, userId: u.id, username: prof?.username, packTitle: starter.title, packId: starter.id, locale, subject })
      : nopack
        ? await sendNoPackEmail({ to: u.email, userId: u.id, username: prof?.username, locale, subject })
        : await sendReminderEmail({ to: u.email, userId: u.id, username: prof?.username, due: dueToday, streak, locale, subject, examDays: examDays.get(u.id) ?? null, studiedToday });
    if (result === "sent") {
      stats.sent++;
      // saveProfile, not a bare update: an UPDATE matching no rows is not an
      // error, so a user without a profile row was marked as "sent" without
      // anything being written — and got the same email on every run.
      const { error: markError } = await saveProfile(admin, u.id, {
        last_reminder_sent: new Date().toISOString(),
      });
      if (markError) stats.errors.push(`${u.id.slice(0, 8)}: mark ${markError.message}`);
    } else {
      stats.errors.push(`${u.id.slice(0, 8)}: ${result}`);
    }
  }

  // ── Push ──
  // After the email loop, never inside it. The two channels share an audience
  // and a set of maps and nothing else: this pass reads what the loop above
  // already fetched, writes only `app_metadata`, and never touches
  // `last_reminder_sent` — so no push, delivered or failed, can change who
  // gets an email tomorrow. lib/push-send.ts has the reasoning.
  //
  // Not gated on `dryRun`: that flag means "no Resend key, so send no mail",
  // and push is the channel that exists because the mail domain's reputation
  // is spent. Its own switch is whether a VAPID key pair resolves at all.
  //
  // `preview` is the one thing that does reach it, and it has to be passed
  // rather than inferred from `dryRun` for that reason: a deployment with no
  // Resend key still pushes, every night, and folding the two together would
  // have silently turned the second channel off on exactly the deployments
  // that have nothing but it.
  const push = await runPushSends({
    admin,
    today,
    users,
    profiles: pmap,
    prefsKnown,
    due,
    holders: dueRead.holders,
    holdersKnown: dueRead.holdersKnown,
    studyDays,
    examDays,
    spent: () => outOfTime(startedAt, Date.now()),
    preview,
  });

  return Response.json(
    preview
      ? { preview: true, ...stats, ...push, wouldEmail }
      : dryRun
        ? { ...stats, ...push, scrubbed, wouldEmail }
        : { ...stats, ...push, scrubbed },
  );
}
