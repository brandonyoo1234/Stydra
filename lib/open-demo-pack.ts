import type { SupabaseClient } from "@supabase/supabase-js";
import { type Locale } from "@/lib/i18n/config";
import type { StudyPack } from "@/lib/pack-shape";
import { ALL_SAMPLE_TITLES } from "@/lib/demo-packs/titles";

/**
 * The ready-made sample pack, written into a student's library as an ordinary
 * `packs` row — the one insert behind components/DemoPackOffer's button and
 * behind /upload when what was pressed there is the sample notes
 * (lib/sample-match.ts).
 *
 * One function because it is one row. Its title is what lib/demo-packs/titles.ts
 * recognises the sample by for good, so `ownPackCount` and the free plan's
 * meter never count it; nothing else marks it. No `api_usage` row is written
 * and no model is called: the pack is lib/demo-packs/<locale>.ts, finished.
 *
 * Takes the pack already resolved, for the reason DemoPackOffer gives: this
 * row is the account's library from here on, and awaiting the chunk inside
 * the insert object would fetch it once per field. Asks back for the id alone,
 * which is the whole of what the caller needs — a bare select would send the
 * row just written straight back down again, usually to a phone.
 *
 * Throws what the client throws. Both callers already sit in a try, and each
 * says its failure in its own place.
 */
export async function insertDemoPack(
  db: SupabaseClient,
  userId: string,
  pack: StudyPack,
): Promise<{ data: { id: number } | null; error: unknown }> {
  const { data, error } = await db
    .from("packs")
    .insert({
      user_id: userId,
      title: pack.title,
      study_guide: pack.study_guide,
      key_concepts: pack.key_concepts,
      flashcards: pack.flashcards,
    })
    .select("id")
    .single();
  const id = (data as { id?: unknown } | null)?.id;
  return { data: typeof id === "number" ? { id } : null, error };
}

/**
 * The sample for a student who pasted the sample notes into /upload: the one
 * they already hold if there is one, a new one otherwise. Its id, or `null`
 * when nothing could be opened.
 *
 * A look first because /upload can be pressed with those notes any number of
 * times, and each press adding another copy of the same deck would be a
 * library filling up with our biology. Any locale's sample counts: it is the
 * same deck. A look that fails is not an answer, and the insert goes ahead —
 * a second copy is a far smaller failure than no pack. DemoPackOffer does not
 * look, because it is only drawn for an account that owns no pack at all
 * (lib/owns-pack.ts).
 *
 * lib/demo-pack is reached with a dynamic import, as app/try reaches it: it
 * carries the English pack's prose statically, and /upload should pay for
 * that on this press, not on first paint.
 *
 * Errors are logged here and not handed back: PostgREST's text is English
 * whatever the reader speaks, and it names our columns and our policies.
 */
export async function openSamplePack(
  db: SupabaseClient,
  userId: string,
  locale: Locale,
): Promise<number | null> {
  try {
    const { data: held, error: lookErr } = await db
      .from("packs")
      .select("id")
      .eq("user_id", userId)
      // The retired titles too: a sample saved as "paquete de ejemplo" is the
      // sample this account already holds, and is opened, not doubled.
      .in("title", [...ALL_SAMPLE_TITLES])
      .order("created_at", { ascending: false })
      .limit(1);
    if (lookErr) console.error("[demo-pack] could not look for a sample already held:", lookErr);
    const heldId = Array.isArray(held) ? (held[0] as { id?: unknown } | undefined)?.id : undefined;
    if (!lookErr && typeof heldId === "number") return heldId;

    const { demoPack } = await import("@/lib/demo-pack");
    const pack = await demoPack(locale);
    const { data, error } = await insertDemoPack(db, userId, pack);
    if (error || !data) {
      console.error("[demo-pack] insert failed:", error);
      return null;
    }
    return data.id;
  } catch (e) {
    console.error("[demo-pack] insert threw:", e);
    return null;
  }
}

/**
 * Where a sample pack opens: dealt straight into its cards (`?study=1`) and
 * marked as ours (`?sample=1`), as components/DemoPackOffer.tsx pushes it.
 * Built here, not in /upload's call, because that page keeps templates out of
 * every navigation it makes (tests/pending-topic.test.ts).
 */
export function samplePackHref(id: number): string {
  return `/pack/${id}?study=1&sample=1`;
}
