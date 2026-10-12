import type { SupabaseClient } from "@supabase/supabase-js";
import { bestStreakFromDays, dayKey, localDateKey, streakFromDays } from "@/lib/dates";
import { fetchAllRows } from "@/lib/paged";
import { worthKeeping } from "@/lib/card-progress";
import { dropStudyDay, queueStudyDay } from "@/lib/rating-outbox";

/**
 * The client comes in rather than being reached for.
 *
 * This file used to call `loadSupabase()`, on the grounds that the landing page
 * called `getStreak` and a static import would have put a 230 KB auth SDK back
 * on the critical path of the marketing page through the side door. That was
 * true when it was written and isn't now: the landing page stopped calling it,
 * and all four callers are signed-in screens that already import the client and
 * hold it in their route bundle, so the lazy load resolved from cache and
 * bought nothing but an await.
 *
 * What it cost was reachability. A module that reaches for a browser singleton
 * cannot be run anywhere else, so the two functions the streak depends on had
 * no tests at all — while the number they return is the one this whole app is
 * built on keeping.
 */

/** Postgres unique violation. */
const DUPLICATE = "23505";

/**
 * Who is already recorded as having studied today, so a review is one check and
 * not one check a card.
 *
 * Every caller fires this per card rated. The insert was already once a day —
 * the check in front of it saw to that — but the check itself went out every
 * time, so a fifty-card review issued fifty reads of `study_sessions` in order
 * to write one row. The first two of them raced, as well: rate two cards inside
 * one round trip and both reads came back empty, both inserted, and the day got
 * two rows. The unique index that would have caught that is in
 * db/one-row-per-key.sql, which has since been applied — it stops the second
 * row wherever it has been run and says nothing about a deploy where it hasn't,
 * so nothing downstream leans on it: `streakFromDays` survives duplicate days
 * by ignoring them.
 *
 * An entry is dropped when the attempt behind it failed, because a read we
 * didn't trust is not a day we recorded: the next card tries again.
 */
const onRecord = new Map<string, Promise<boolean>>();
/**
 * The day every entry in `onRecord` is about.
 *
 * Rolling over empties the map, which is both how studying past midnight gets
 * its own row and why an installed app whose tab is never closed doesn't keep an
 * entry for every day it was open.
 */
let recordedDay = "";

/**
 * Records that the user studied today, once per day. Resolves `true` when the
 * day is on record and `false` when it isn't.
 *
 * Most call sites fire this and forget, so it reports rather than throws — an
 * unhandled rejection mid-session would be worse than a missed streak day. It
 * used to discard both errors instead, which meant an outage lost the day with
 * nothing anywhere to say so.
 *
 * The answer used to stop here as well. `recordStudyDay` has known since it was
 * written whether the day was kept, and this threw the boolean away to a
 * `Promise<void>` — so the two screens that congratulate a student on their
 * streak had nothing to check and congratulated them either way. "🔥 40 day
 * streak — today is locked in", on the run where today was not written, and
 * tomorrow the walk breaks and the forty is gone. Handing the answer back is
 * what lets those screens say the true thing instead.
 *
 * `today` is a seam for the clock, the same one `streakFromDays` takes. Nothing
 * in the app passes it.
 */
export function logStudySession(
  supabase: SupabaseClient,
  userId: string,
  today = localDateKey(),
): Promise<boolean> {
  if (today !== recordedDay) {
    recordedDay = today;
    onRecord.clear();
  }

  const already = onRecord.get(userId);
  if (already) return already;

  // In the box before the check leaves, not after it answers. The last card
  // of a session has no next card to try again, and the page that holds this
  // promise is about to be left: a day that existed only here was lost with
  // it. It comes out once the database has answered, either way; a failure
  // that is the connection leaves it to be sent again (lib/rating-outbox.ts).
  // A replay of a day whose first write did land finds the day and stops.
  queueStudyDay(userId, today);
  const attempt = recordStudyDayAt(supabase, userId, today)
    .catch((err) => {
      // The promise above is that this doesn't reject. supabase-js turns a
      // dropped connection into `{ error }` rather than a throw, which is what
      // made that true before — but a promise nobody is holding is not the place
      // to depend on it.
      console.error("[streak] couldn't log today's session:", err);
      return { recorded: false, retry: true };
    })
    .then(({ recorded, retry }) => {
      // The next card retries a day that failed, whatever kept it from landing.
      if (!recorded) onRecord.delete(userId);
      if (recorded || !retry) dropStudyDay(userId, today);
      return recorded;
    });
  onRecord.set(userId, attempt);
  return attempt;
}

/**
 * Put one named day on record, and say whether a failure is worth asking again.
 *
 * The same read-then-insert as `logStudySession` makes, without its memo. That
 * memo is about *today*: a call for another day empties it (see `recordedDay`),
 * so replaying yesterday through `logStudySession` would throw away what this
 * tab already knows about today. lib/rating-outbox.ts replays a study day that
 * an offline session couldn't write, possibly hours or a midnight later, so it
 * comes here with the day it queued — `studied_at` is written explicitly, and
 * that is what lands the day on the date the student actually studied.
 *
 * `retry` reads the failure the way `worthKeeping` reads a rating's: the
 * connection or the platform is worth another go, and so is a request that ran
 * out its deadline; an answer (an RLS refusal, an expired token) is not. A
 * throw counts as the connection. Asking again after a write that stalled but
 * did commit is harmless: the read finds the day, or the insert is a duplicate.
 */
export async function recordStudyDayAt(
  supabase: SupabaseClient,
  userId: string,
  day: string,
): Promise<{ recorded: boolean; retry: boolean }> {
  try {
    // A list read, not .single(): PostgREST fails .single() with PGRST116 for
    // "more than one row" as well as for "no rows", so an existing duplicate
    // read as "not logged yet" and this added a third.
    const { data: existing, error: readErr } = await supabase
      .from("study_sessions")
      .select("id")
      .eq("user_id", userId)
      .eq("studied_at", day);

    if (existing && existing.length > 0) return { recorded: true, retry: false };
    // A read we don't trust isn't a reason to write a duplicate, and supabase-js
    // returns { data: null, error } rather than throwing — so an unchecked read
    // looked exactly like "not logged yet". A list read has no "no rows" error to
    // exempt: an empty result is data, so anything in `error` is a real failure.
    if (readErr) {
      console.error("[streak] couldn't check today's session:", readErr);
      return { recorded: false, retry: worthKeeping(readErr) };
    }

    const { error: writeErr } = await supabase.from("study_sessions").insert({
      user_id: userId,
      studied_at: day,
    });
    // A duplicate means a second tab won the race — the day is logged either way.
    if (writeErr && writeErr.code !== DUPLICATE) {
      console.error("[streak] couldn't log today's session:", writeErr);
      return { recorded: false, retry: worthKeeping(writeErr) };
    }
    return { recorded: true, retry: false };
  } catch (err) {
    console.error("[streak] couldn't log a study day:", err);
    return { recorded: false, retry: true };
  }
}

/**
 * How many days in a row, or `null` when we couldn't find out.
 *
 * `null` rather than `0`, and the difference is the whole point. A streak of
 * zero is a real state with a real sentence attached — "Study any pack today to
 * start your streak" — and this used to return it for a dropped connection. So
 * a student on a forty-day streak opened the dashboard on hotel wifi and was
 * told, in the largest text on the screen and next to a greyed-out flame, that
 * they had none and should start one. The streak is the number this whole app
 * is built on keeping; telling someone they lost it is the most expensive thing
 * a failed read can say here.
 *
 * The dashboard even had the machinery to say so — it names four reads that can
 * fail and shows a banner when any of them does — and the streak could not join
 * that list, because a `number` has nowhere to put "I don't know". That is what
 * changed. What each screen does with the null is its own decision; none of
 * them is allowed to render it as a zero.
 *
 * A truncated read is the same answer, for the same reason. This was the last
 * read of `study_sessions` still going out unpaged, and PostgREST stops at 1000
 * rows without saying so — which is a little under three years of daily study,
 * reached first by exactly the students with the longest streaks. The rows that
 * fit are not the recent ones either; they are whichever thousand the table
 * hands back, so counting them would produce a number with no meaning.
 *
 * Only the two screens that don't already read `study_sessions` call this. The
 * dashboard and the home page hold every row it would fetch by the time they
 * would ask, so they run `streakFromDays` over what they have rather than
 * reading the same table a second time.
 */
export async function getStreak(supabase: SupabaseClient, userId: string): Promise<number | null> {
  return (await getStreaks(supabase, userId))?.current ?? null;
}

/**
 * The current streak and the best one there has ever been, from one read.
 *
 * The profile's badges are for a streak that was reached, not one that is
 * still running, and the days that say so are the same rows `getStreak`
 * already pages through. So this is that read, answered twice: `current` is
 * what `getStreak` returns, `best` is the longest unbroken run in the rows.
 * The current streak forgives a missed day and a run does not, so `best` can
 * be the smaller of the two; a screen that asks "was this ever reached" takes
 * the larger.
 *
 * `null` for the same reads `getStreak` answers `null` for, and for the same
 * reason with one more: a badge handed out on a slice of the calendar cannot
 * be taken back.
 */
export async function getStreaks(
  supabase: SupabaseClient,
  userId: string,
): Promise<{ current: number; best: number } | null> {
  const { rows, complete, error } = await fetchAllRows<{ studied_at: string }>(
    () => supabase.from("study_sessions").select("studied_at").eq("user_id", userId),
    "id",
  );

  if (!complete) {
    console.error("[streak] couldn't read the study days:", error);
    return null;
  }
  // `streakFromDays` sorts what it is given, so paging by `id` rather than by
  // date costs nothing here and buys the stable page boundary a date can't.
  const days = rows.map((r) => dayKey(r.studied_at));
  return { current: streakFromDays(days), best: bestStreakFromDays(days) };
}
