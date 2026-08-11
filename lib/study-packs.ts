import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllIn, fetchAllRows, type PagedQuery } from "@/lib/paged";
import { newestFirst } from "@/lib/pack-shape";

/**
 * Every pack a student can study — the ones they made and the ones they joined.
 *
 * The invite screen promises "Your own spaced repetition progress — tracked
 * separately" (`growth.invite.perkProgress`), and half of that was true. A
 * member opening a shared pack does get their own `card_progress` rows: the
 * pack screen reads them by `pack_id` and `user_id`, so the ratings save, the
 * intervals advance, and the pack's own due count is right.
 *
 * Every screen that works across packs then dropped them on the floor. `/review`,
 * `/weak-spots`, the dashboard and the home screen all read the progress rows
 * for the whole account and joined them to `packs` filtered by
 * `.eq("user_id", …)` — owned packs only. A progress row whose pack isn't in
 * that list has nothing to attach to, so `buildReviewQueue` and
 * `ratedCardsByPack` skip it. The cards a student rated Hard in their study
 * group's pack were never offered back, never appeared in weak spots, and were
 * never counted on the button that says how many are due. Spaced repetition is
 * the one thing that has to happen away from the pack screen, and for a shared
 * pack it was the one thing that didn't.
 *
 * So the pack list those screens work from is this, not a `packs` read. The
 * shape is deliberately the union rather than two lists: every consumer joins
 * progress rows to packs by id, and the bug was the joining side being narrower
 * than the progress side. `sharedIds` is beside it for the screens that draw
 * the two differently — the dashboard's library grid is still owned packs, and
 * a member has no business seeing a Delete button on somebody else's pack.
 */
export type StudyPack = {
  id: number;
  title: string;
  created_at: string;
  flashcards: unknown;
};

export type StudyPacks = {
  /** Owned and joined together, newest first. */
  rows: StudyPack[];
  /** Which of `rows` came from a membership rather than ownership. */
  sharedIds: Set<number>;
  /**
   * Every read landed in full. False means `rows` is a prefix of the truth,
   * which on these screens reads as cards that aren't due and weak spots that
   * were fixed — so it is the callers' job to say so rather than to render it.
   */
  complete: boolean;
  error: unknown;
};

/** The columns, once. Interpolating a variable here would untype the read. */
const COLUMNS = "id, title, created_at, flashcards";

/**
 * The union at the shape `/review`, `/weak-spots`, the dashboard and home want:
 * a title, a date and the cards themselves, because those screens open cards.
 *
 * @param userId The signed-in student. Every read is filtered on it, so this is
 *   never the list for somebody else.
 */
export async function readStudyPacks(
  db: SupabaseClient,
  userId: string,
): Promise<StudyPacks> {
  return readOwnedAndShared<StudyPack>(db, userId, (scope) => {
    const q = db.from("packs").select(COLUMNS);
    return "ids" in scope ? q.in("id", scope.ids) : q.eq("user_id", scope.userId);
  });
}

/**
 * Which packs one read is for: this student's own, or a named set of shared ones.
 *
 * The caller builds the query because the columns are theirs. supabase-js types
 * a read from the *text* of its select — a `string` passed in and interpolated
 * would parse to a `ParserError` and untype the whole thing, which is the same
 * reason `CountColumn` in lib/pack-counts.ts is a union of two literals and not
 * a `string`. So the select stays written out at the call site, where it is a
 * literal, and only the filter comes from here.
 */
export type PackScope = { userId: string } | { ids: number[] };

/** What `readOwnedAndShared` answers with. `StudyPacks` is this at one row shape. */
export type OwnedAndShared<T> = {
  rows: T[];
  sharedIds: Set<number>;
  complete: boolean;
  error: unknown;
};

/**
 * The same union, for the screens that offer to *do* something with a pack.
 *
 * Six screens picked a pack out of `packs` filtered by `.eq("user_id", …)`, and
 * a pack somebody shared with a student is not in that list: it could not be
 * quizzed, dived into, turned into a podcast, or asked about — the tutor was
 * given the student's own library and nothing else, so it answered questions
 * about a study group's material as if it had never seen it. The invite screen
 * sells exactly those four things (`growth.invite.perkQuiz` and its
 * neighbours), so this was a promise made on the way in and refused afterwards.
 *
 * Not every list of packs belongs here, and `/knowledge` is the one that
 * doesn't: its cards are the stat block a level is computed from, and XP in
 * this app is the size of the library you *built* — the leaderboard computes it
 * over `packs.user_id`, and the dashboard and home screen filter `sharedIds`
 * back out before counting. Joining a big pack is not levelling up.
 *
 * `sharedIds` rides along for callers that draw the two differently. These
 * pickers don't: nothing on them writes to a pack, so a shared pack behaves
 * exactly like an owned one once it is on the list.
 *
 * Paged throughout, like every other read on these screens: PostgREST caps a
 * select at 1000 rows and says nothing, and a pack past the cut-off is a pack
 * the student cannot find their subject in.
 *
 * Sorted newest-first here rather than asked for in the query. Every one of
 * these screens used to ask for `.order("created_at", …)` and get it, and the
 * order cannot be asked for across two reads: `fetchAllIn` pages each chunk by
 * `id`, which is the key that makes a page boundary safe rather than a display
 * order, so rows arrive chunk by chunk and an `.order()` inside the callback
 * would sort within a chunk and leave the seams unsorted. Which is why `T`
 * carries `created_at`: a caller that doesn't select it has a list in whatever
 * order the two reads happened to finish in.
 *
 * @param userId The signed-in student. The membership read is filtered on it,
 *   and it is handed back in the scope so the owned read can't be built against
 *   somebody else's id by accident.
 */
export async function readOwnedAndShared<T extends { id: number; created_at: string }>(
  db: SupabaseClient,
  userId: string,
  build: (scope: PackScope) => PagedQuery<T>,
): Promise<OwnedAndShared<T>> {
  const [ownedRes, membersRes] = await Promise.all([
    fetchAllRows<T>(() => build({ userId }), "id"),
    fetchAllRows<{ pack_id: number }>(
      () => db.from("pack_members").select("pack_id").eq("user_id", userId),
      "id",
    ),
  ]);

  const owned = new Set(ownedRes.rows.map((p) => p.id));
  // De-duplicated before it becomes an `in` list, because that list rides in
  // the request line — a pack id naming itself twice buys nothing and costs
  // width. Own packs are dropped from it for the same reason plus a better one:
  // an owner who somehow holds a membership row on their own pack would
  // otherwise get that pack twice, and a pack counted twice is every card in it
  // offered twice in one session.
  const sharedIds = [...new Set(membersRes.rows.map((m) => m.pack_id))]
    .filter((id) => !owned.has(id));

  const sharedRes = sharedIds.length
    ? await fetchAllIn<T, number>(sharedIds, (chunk) => build({ ids: chunk }), "id")
    : { rows: [] as T[], complete: true, error: null };

  return {
    rows: [...ownedRes.rows, ...sharedRes.rows].sort(newestFirst),
    // From what came back, not from what was asked for. A membership row whose
    // pack has since been deleted — or one RLS won't hand over — leaves an id
    // in the list above and no row to go with it, and calling that pack shared
    // would mark an id nothing on screen can find.
    sharedIds: new Set(sharedRes.rows.map((p) => p.id)),
    complete: ownedRes.complete && membersRes.complete && sharedRes.complete,
    // The owned read first: it is the one whose failure empties the screen.
    error: ownedRes.error ?? membersRes.error ?? sharedRes.error,
  };
}
