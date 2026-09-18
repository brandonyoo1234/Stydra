import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllRows } from "@/lib/paged";
import { dayKey } from "@/lib/dates";

/**
 * Every exam date on the account, keyed by pack.
 *
 * `clampToExam` in lib/spaced-repetition.ts is the rule; this is the only thing
 * that fetches the dates it needs for a screen that rates cards from more than
 * one pack at a time. The pack page doesn't use it — it already holds the one
 * date it cares about in state — but `/review` and `/weak-spots` draw from the
 * whole library, so they need the lookup rather than a single row.
 *
 * Deliberately not a `{ rows, complete, error }` like the reads beside it in
 * those pages, and the difference is the whole point of it being its own
 * function. Everything else in those `Promise.all`s decides what is *in* the
 * session: a short packs read is a short queue, a short progress read is a card
 * offered twice, and both of them raise `loadFailed` because the queue itself
 * is then a lie. A missing exam date is not that. It costs the student a
 * shorter interval on cards they were going to be shown anyway, and answering
 * that with "We couldn't load this" over a queue that loaded perfectly well
 * would trade a scheduling nicety for the one banner that stops people
 * studying. So a failure here is an empty Map: no clamp, today's ladder,
 * exactly the behaviour every account had before the clamp existed.
 *
 * One line on the console per failed load, and only on failure — this runs once
 * per page load, not once per rating, so there is no storm to guard against.
 *
 * Rows whose date the parser can't read are dropped rather than carried as "".
 * `clampToExam` would ignore them anyway (`getDaysUntilExam` answers 0 and the
 * `left > 0` gate sends it back to the ladder), but a Map that only ever holds
 * real day keys means the caller can't accidentally treat "" as a date set.
 */
export async function readExamDates(
  client: SupabaseClient,
  userId: string,
): Promise<ReadonlyMap<number, string>> {
  const map = new Map<number, string>();
  try {
    // Paged for the same reason as the reads it sits next to: one row per pack,
    // and PostgREST stops at 1000 of them without saying so. A partial page is
    // not worth reporting here — see above — but it is worth asking for.
    const { rows, error } = await fetchAllRows<{ pack_id: number; exam_date: string }>(
      () => client.from("exam_dates").select("pack_id, exam_date").eq("user_id", userId),
      "id",
    );
    if (error) console.error("[exam-dates] couldn't read the exam dates:", error);
    for (const row of rows) {
      const key = dayKey(row.exam_date);
      if (key) map.set(row.pack_id, key);
    }
  } catch (e) {
    // `fetchAllRows` reports a dropped connection in `error` rather than by
    // throwing, so this is the unexpected arm. It still can't be allowed to
    // reject: these calls sit inside a `Promise.all` with the packs and
    // progress reads, and one rejecting there takes the whole queue down with
    // it — a blank screen because a date was missing.
    console.error("[exam-dates] couldn't read the exam dates:", e);
  }
  return map;
}
