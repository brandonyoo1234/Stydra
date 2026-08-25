import { SupabaseClient } from "@supabase/supabase-js";
import { adminClient } from "@/lib/supabase-admin";
import { dayKey, localDateKey, streakFromDays, studiedWithin } from "@/lib/dates";
import { chunkIds, fetchAllPages, fetchAllRows, PAGE_SIZE, type PagedQuery } from "@/lib/paged";
import { buildSubject, sendReminderEmail } from "@/lib/reminders";
import { DEFAULT_LOCALE, isLocale } from "@/lib/i18n/config";
import { saveProfile } from "@/lib/profile";
import { activeWindowDays, dueByUser, outOfTime, prefsVerdict, profilesByUser, sendOrder, type DueRow, type ReminderProfile } from "@/lib/reminder-queue";

/**
 * Daily re-engagement cron.
 *
 * For every user with spaced-repetition cards due today, send one email nudge
 * (AI-personalized subject) to pull them back into the review loop. This is the
 * retention engine: Stydra's "N cards due" signal, delivered instead of just
 * displayed. Triggered by Vercel Cron (see vercel.json) once per day.
 *
 * Safety rails:
 *   • Requires Bearer CRON_SECRET (Vercel Cron sends it) so it isn't public.
 *   • No RESEND_API_KEY ⇒ dry-run: reports who WOULD be emailed, sends nothing.
 *   • One email per user per day (last_reminder_sent guard).
 *   • Respects profiles.reminders_enabled (one-click unsubscribe).
 */

export const dynamic = "force-dynamic";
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
 * The streak walk is the last read in this file it holds for — a streak that
 * reads low writes a duller subject line. The three reads it does not hold for
 * go direct: the user list, the due count, and the profile prefs each decide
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
 * what it says — and someone who has never rated a card doesn't get one.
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
): Promise<{ counts: Map<string, number>; complete: boolean; rows: number }> {
  const [progress, owned, joined] = await Promise.all([
    fetchAllRows<DueRow>(
      () => admin.from("card_progress").select("user_id, pack_id, card_index").lte("next_review", today),
      "id",
    ),
    fetchAllRows<{ id: number; user_id: string }>(
      () => admin.from("packs").select("id, user_id"), "id",
    ),
    fetchAllRows<{ pack_id: number; user_id: string }>(
      () => admin.from("pack_members").select("pack_id, user_id"), "id",
    ),
  ]);
  for (const [what, res] of [["progress", progress], ["packs", owned], ["members", joined]] as const) {
    if (!res.complete) console.error(`[cron/reminders] ${what} read was truncated:`, res.error);
  }
  return {
    counts: dueByUser(progress.rows, { owned: owned.rows, joined: joined.rows }),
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
 * — and this job runs at 16:00 UTC, an hour at which half the world is already
 * on tomorrow. `streakFromDays` takes the day ahead as the anchor for exactly
 * that reason; without it this read, and only this read, scored a Tokyo
 * student who had just finished studying at zero.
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

export async function GET(req: Request) {
  // ── Auth ──
  // Dormant-by-default: with no CRON_SECRET set, this endpoint does nothing at
  // all (no DB access, not public). It only activates once you set the secret
  // in the environment, so it's safe to ship to production before you're ready.
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return Response.json({ error: "CRON_SECRET not set — reminder cron is disabled" }, { status: 503 });
  }
  const auth = req.headers.get("authorization");
  if (auth !== `Bearer ${secret}`) return new Response("Unauthorized", { status: 401 });

  const admin = adminClient("reminders-cron");
  if (!admin) {
    return Response.json({ error: "SUPABASE_SERVICE_ROLE_KEY not configured" }, { status: 500 });
  }

  const startedAt = Date.now();
  const today = localDateKey();
  const dryRun = !process.env.RESEND_API_KEY;

  // ── All users (email lives in auth.users) ──
  // Through the paging helper rather than a loop that breaks on error, because
  // this is the read the entire run is built on. A first page that failed used
  // to leave this list empty, walk a loop over nothing, and answer 200 with
  // `sent: 0` — which reads exactly like a day when nobody had cards due. Vercel
  // Cron records that as a success, and the only evidence that the retention
  // engine did not run at all is a number that has a perfectly ordinary
  // explanation. `perPage` is the same constant the helper counts in: a short
  // page is how it knows it has reached the end, so the two cannot drift.
  const userList = await fetchAllPages<{ id: string; email?: string }>(
    async (page) => {
      const { data, error } = await admin.auth.admin.listUsers({ page, perPage: PAGE_SIZE });
      return { data: data?.users?.map((u) => ({ id: u.id, email: u.email })) ?? null, error };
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
  const studyDays = await studyDaysFor(admin, [...due.keys()]);
  // Null unless a deployment set it. See activeWindowDays: this is the warm-up
  // dial, and what it holds back is mail to students who stopped studying —
  // the sends least likely to be opened, on a domain whose whole problem is
  // that nobody opens its mail.
  const activeWithin = activeWindowDays(process.env.REMINDER_ACTIVE_WITHIN_DAYS);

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
  const wouldEmail: { user: string; due: number; streak: number; locale: string; subject: string }[] = [];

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
    if (dueToday <= 0) {
      stats.skippedNoDue++;
      continue;
    }
    stats.withDue++;

    // The engagement gate, above the clock check because it costs a map lookup
    // and saves a model call and a send. A student held back here isn't marked
    // as reminded, so they keep their place at the front of tomorrow's queue
    // and hear from us again the day they come back.
    if (activeWithin !== null && !studiedWithin(studyDays.get(u.id) ?? [], activeWithin)) {
      stats.skippedDormant++;
      continue;
    }

    // Before the paid work, never during it: stopping cleanly is the whole
    // point. Everyone past here is counted and skipped, which costs a map
    // lookup each and gives an exact tally of who is still waiting.
    if (outOfTime(startedAt, Date.now())) {
      stats.skippedOutOfTime++;
      stats.truncated = true;
      continue;
    }

    const streak = streakFromDays(studyDays.get(u.id) ?? []);
    // The one message that leaves the product, in the language the student
    // chose inside it. profiles.language is free-form text, so anything we
    // don't have a dictionary for falls back to English rather than throwing.
    const locale = isLocale(prof?.language) ? prof.language : DEFAULT_LOCALE;
    const subject = await buildSubject({ due: dueToday, streak, username: prof?.username, locale });

    if (dryRun) {
      wouldEmail.push({ user: u.id.slice(0, 8), due: dueToday, streak, locale, subject });
      continue;
    }

    const result = await sendReminderEmail({ to: u.email, userId: u.id, username: prof?.username, due: dueToday, streak, locale, subject });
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

  return Response.json(dryRun ? { ...stats, wouldEmail } : stats);
}
