/**
 * One lecture, one row in the library, however many times its stream drops.
 *
 * When /api/generate's stream is cut, Live Notes saves what arrived and offers
 * Try again. That second run used to end in a second insert, because nothing
 * remembered the row the half had gone into: the library was left holding the
 * half pack and the whole one under the same title, and the student was left
 * to work out which to delete. Measured in headless Chrome on main (390x844,
 * English, Pro): a stream cut after 2 cards, Try again, a stream of 12, and
 * the fake PostgREST had taken two POSTs and held two rows.
 *
 * The page keeps the half's row in a ref and hands it here with each save.
 * Here rather than in the page for the reason lib/notes-draft.ts gives: which
 * write happens is a rule worth a test, and a function inside a client
 * component cannot be run by one.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

/** The row a cut-off pack was saved into, and how many cards it holds. */
export type HeldHalf = { id: number; cards: number };

/** What `savePack` writes: the four columns a generation fills. */
export type PackColumns = {
  title: string;
  study_guide?: unknown[];
  key_concepts?: unknown[];
  flashcards?: unknown[];
};

/**
 * Which write a pack gets.
 *
 * - No half held: this lecture has no row yet, so it gets one.
 * - A whole pack over a held half: the half's row becomes the whole pack.
 * - A second half over a held half: the row takes it only when it carries at
 *   least as many cards. A retry that dropped sooner than the first run must
 *   not shrink what is already in the library, and it must not add a row.
 */
export function packWrite(held: HeldHalf | null, cards: number, whole: boolean): "insert" | "update" | "keep" {
  if (!held) return "insert";
  if (whole) return "update";
  return cards >= held.cards ? "update" : "keep";
}

export type PackWritten = {
  /** The row this lecture's pack is in. */
  id: number;
  /** What to hold for the next run: the row of a half, nothing after a whole pack. */
  held: HeldHalf | null;
  /** False when the row was left as it was, because it already held more. */
  wrote: boolean;
};

/**
 * Put a pack in the library, over the half it replaces when there is one.
 *
 * Answers null when nothing landed, which the page reads as "not saved" and
 * says so. An update that fails is not followed by an insert: the row may
 * well be there, and a second row is the thing this file exists to prevent.
 * Only an update that ran and matched nothing falls back to one, because that
 * is a row the student deleted in the meantime, and a pack with nowhere to
 * go is worse than a new row.
 */
export async function writePack(
  db: SupabaseClient,
  userId: string,
  pack: PackColumns,
  held: HeldHalf | null,
  whole: boolean,
): Promise<PackWritten | null> {
  const cards = pack.flashcards?.length ?? 0;
  const plan = packWrite(held, cards, whole);

  if (held && plan === "keep") return { id: held.id, held, wrote: false };

  const columns = {
    title: pack.title,
    study_guide: pack.study_guide,
    key_concepts: pack.key_concepts,
    flashcards: pack.flashcards,
  };

  if (held && plan === "update") {
    const { data, error } = await db
      .from("packs")
      .update(columns)
      .eq("id", held.id)
      .eq("user_id", userId)
      // The id only, and as a list: `.single()` on no rows is an error, and
      // "no rows" is the one answer here that is not a failure.
      .select("id");
    if (error || !data) return null;
    if (data.length > 0) return { id: held.id, held: whole ? null : { id: held.id, cards }, wrote: true };
  }

  const { data, error } = await db
    .from("packs")
    .insert({ user_id: userId, ...columns })
    // The id only. A bare select hands the row back, so the lecture that had
    // just been written to the database was read out of it again before the
    // page would say "saved".
    .select("id")
    .single();
  // supabase-js returns { data: null, error } rather than throwing.
  if (error || !data) return null;
  const id = (data as { id: number }).id;
  return { id, held: whole ? null : { id, cards }, wrote: true };
}
