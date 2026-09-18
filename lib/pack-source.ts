/**
 * The notes a pack was built from, kept so the quiz and the tutor can answer
 * out of the document instead of out of ten cards.
 *
 * Today a student pastes a lecture, `/api/generate` turns it into a title, a
 * study guide, twelve key concepts and some flashcards, and the lecture itself
 * is dropped on the floor — the browser holds it in a textarea until the tab
 * closes and nothing writes it anywhere. Every feature downstream then works
 * from the pack's cards, which are a lossy summary of the material by
 * construction: a card is one idea, and the reason the student pasted six
 * thousand words is that there were more ideas in them than fit on cards.
 *
 * So the quiz writes ten questions about ten cards, and the tutor answers "what
 * did the lecture say about X" out of whatever it knows about X in general.
 * That is the gap between this product and pasting the same notes into a free
 * chatbot, and it is closed by keeping the notes.
 *
 * ## Why this is a probe and not a column
 *
 * `packs.source_text` does not exist in production and cannot be added from
 * here — the database is the owner's to change. So every read and write in this
 * file asks for the column, recognises the one error that means "no such
 * column", remembers it, and behaves exactly as the app behaves today. Nothing
 * on screen changes, nothing fails, and no student sees a word about it.
 *
 * The moment the owner runs `db/pack-source-text.sql`, packs saved after that
 * carry their notes and the quiz and the tutor start reading them, with no
 * deploy and no code change. Packs saved *before* it have no notes and never
 * will — the text was never stored, so there is nothing to backfill — and they
 * keep working unchanged, because `readSourceText` returning null is the same
 * answer as the column being absent: build the prompt from the cards.
 *
 * ## Why an UPDATE after the insert, and not a field in the insert
 *
 * Every pack insert in this app is client-side under RLS, and PostgREST refuses
 * a whole insert whose payload names an unknown column (PGRST204). Putting
 * `source_text` in the insert would, on today's database, lose the pack — a
 * generation the student paid a month's quota for. A separate update can fail
 * on its own and cost nothing: the pack is already saved and the screen already
 * says so.
 */
import { type SupabaseClient } from "@supabase/supabase-js";
import { MAX_NOTES_CHARS } from "@/lib/notes-limits";
import { isMissingColumn } from "@/lib/pack-counts";
import { packIdFrom } from "@/lib/pack-id";

/**
 * How much of the source is kept.
 *
 * `MAX_NOTES_CHARS` and not a number of its own: it is exactly what
 * `/api/generate` accepts as `notes` (lib/input-limits.ts passes it to
 * `checkText`), so the cap here is the same cap the text already passed to
 * become a pack. A smaller one would store less than the model was given and
 * quietly ground the tutor in a truncation the student never saw; a larger one
 * would be storage for text no route would have accepted in the first place.
 */
export const SOURCE_TEXT_MAX = MAX_NOTES_CHARS;

/**
 * Whether this process has learned there is no `packs.source_text`.
 *
 * Module state, like `columnMissing` in lib/pack-counts.ts and for the same
 * reason: the extra round trip is paid once per serverless instance and once
 * per browser tab rather than on every quiz, every tutor turn and every save.
 * One direction only — it is set from the one error that means the column is
 * absent, and from a server with no service credentials, which is the same
 * fact about this process for as long as it lives.
 */
let unavailable = false;

/** Forget what was learned. For tests, which need to start from either side. */
export function forgetSourceColumn(): void {
  unavailable = false;
}

/**
 * Keep the notes a pack was just built from. Best effort, never awaited.
 *
 * The caller has already saved the pack and already told the student so. This
 * is the one write in the app whose failure is genuinely not worth a word on
 * screen: the pack is intact either way and the only thing lost is a feature
 * that does not exist yet on most databases.
 *
 * `userId` as well as the id, because tests/owned-writes.test.ts is right that
 * a write aimed by a row id alone is leaning entirely on a policy this repo
 * cannot read. Here it is also cheap — every call site has just used the same
 * id to insert the row.
 */
export async function saveSourceText(
  db: SupabaseClient,
  packId: number,
  userId: string,
  notes: string,
): Promise<void> {
  if (unavailable) return;
  const text = notes.slice(0, SOURCE_TEXT_MAX);
  if (!text.trim()) return;

  const { error } = await db
    .from("packs")
    .update({ source_text: text })
    .eq("id", packId)
    .eq("user_id", userId);

  if (!error) return;
  // Silent on purpose. On a database without the column this is the expected
  // answer, not an incident, and a console line per saved pack would train
  // whoever reads the console to ignore it.
  if (isMissingColumn(error)) {
    unavailable = true;
    return;
  }
  console.error("[pack-source] couldn't keep the source notes:", error);
}

/**
 * The notes behind one pack, for the owner of that pack.
 *
 * `openDb` rather than a client, so that a process which has already learned
 * the column is absent does not build a service-role client per request to ask
 * again — and so that this file, which the browser bundles for `saveSourceText`,
 * never imports lib/supabase-admin.ts. A caller passes `() => adminClient("…")`.
 *
 * Owner only, by an explicit `user_id` filter rather than by trusting RLS,
 * because the service role has none: a member of a shared pack gets null here
 * and the cards-only behaviour the app has always had. That is the conservative
 * side to be wrong on — the source notes are the student's own document, and
 * sharing a pack is sharing its cards.
 *
 * `limit` is how much of the document the caller has room for in the prompt it
 * is about to build, and the cut happens here rather than at the call site so
 * that the two routes cannot disagree about whether it happened. A limit of
 * nothing — a deck already at the route's ceiling — skips the round trip
 * entirely: there is no point reading a lecture to send none of it.
 */
export async function readSourceText(
  openDb: () => SupabaseClient | null,
  packId: number,
  userId: string,
  limit: number,
): Promise<string | null> {
  if (unavailable || limit <= 0) return null;
  const db = openDb();
  if (!db) {
    // No service credentials is not a thing that changes while the process
    // runs, and `adminClient` has already said so once. Remembering it is what
    // keeps it from saying so on every tutor turn.
    unavailable = true;
    return null;
  }

  const { data, error } = await db
    .from("packs")
    .select("source_text")
    .eq("id", packId)
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    if (isMissingColumn(error)) {
      unavailable = true;
      return null;
    }
    console.error("[pack-source] couldn't read the source notes:", error);
    return null;
  }

  const text = data?.source_text;
  if (typeof text !== "string" || !text.trim()) return null;
  return text.slice(0, limit);
}

/**
 * The pack id a request body claims, or null.
 *
 * Through `packIdFrom`, which is where this app decided what a pack id is —
 * `Number()` and not `parseInt`, because `parseInt("12abc")` is 12 and a route
 * that reads an id that way can be pointed at one pack and made to read
 * another. Anything that is not a number or a string is not an id, so a body of
 * `{"packId":{}}` reads as "no pack" and the route builds the prompt it builds
 * today.
 */
export function requestPackId(value: unknown): number | null {
  return typeof value === "number" || typeof value === "string"
    ? packIdFrom(String(value))
    : null;
}
