import { type SupabaseClient } from "@supabase/supabase-js";
import {
  coerceConcepts,
  coerceSteps,
  coerceStoredCards,
  type Flashcard,
  type KeyConcept,
  type StudyStep,
} from "@/lib/pack-shape";

/**
 * One pack's text, read at the moment something is about to write from it.
 *
 * Three screens generate from a single pack the student picks — the podcast
 * recap, the deep dive, and the voice tutor — and all three used to load the
 * whole library's text to draw the picker. /podcast asked for `study_guide,
 * key_concepts, flashcards` of every pack the account owns, which is very
 * nearly `select("*")`, to render a list of titles and card counts; /deepdive's
 * read carried a comment saying it deliberately left the study guide behind and
 * then took every card of every pack to slice eight questions off one of them.
 * A student with thirty packs paid a megabyte or so to see thirty rows, on
 * mobile data, before they had chosen anything.
 *
 * So the pickers read what a picker shows — a title and a number, see
 * lib/pack-counts.ts — and the text arrives here, for one pack, once the
 * student has said which. The extra round trip lands in front of a generation
 * that takes between thirty seconds and two minutes; it is not a cost anybody
 * can perceive, and it is paid on the pack that was chosen instead of on the
 * twenty-nine that weren't.
 */
export type PackNotes = {
  study_guide: StudyStep[];
  key_concepts: KeyConcept[];
  flashcards: Flashcard[];
};

/**
 * What came back, and what stopped it.
 *
 * `content` is null for two different reasons and the caller can tell them
 * apart by `error`: a read that failed carries one, and a pack that is simply
 * no longer there carries null for both — deleted in another tab, in the window
 * between the list being drawn and a button on it being pressed. Both mean the
 * same thing to the student, who gets one sentence either way; they mean
 * different things in the log line above it, which is where the difference is
 * worth having.
 */
export type PackRead<T> = { content: T | null; error: unknown };

/**
 * The cards of one pack — what the deep dive takes its topics from, and what
 * the voice tutor answers out of.
 *
 * `maybeSingle`, not `single`: a row that isn't there is an answer, and
 * `single` reports it as PGRST116, the same code a duplicate row produces. The
 * columns are spelled out in each of these rather than passed in, because
 * supabase-js types a read by parsing the text of its select — a `string`
 * parameter interpolated there parses to a `ParserError` and unshapes the whole
 * row. Same reason `readCounted` takes a union of two literals.
 */
export async function readPackCards(
  db: SupabaseClient,
  packId: number,
): Promise<PackRead<Flashcard[]>> {
  const { data, error } = await db
    .from("packs")
    .select("flashcards")
    .eq("id", packId)
    .maybeSingle();
  if (error) return { content: null, error };
  return { content: data ? coerceStoredCards(data.flashcards) : null, error: null };
}

/**
 * Everything a recap is read from: the study guide, the key concepts and the
 * cards, in the order /podcast flattens them.
 *
 * All three are jsonb holding model output, so all three are checked on the way
 * in. A pack saved by an older version of the generator is one `.map` of
 * undefined away from wedging the screen that opened it.
 */
export async function readPackNotes(
  db: SupabaseClient,
  packId: number,
): Promise<PackRead<PackNotes>> {
  const { data, error } = await db
    .from("packs")
    .select("study_guide, key_concepts, flashcards")
    .eq("id", packId)
    .maybeSingle();
  if (error) return { content: null, error };
  if (!data) return { content: null, error: null };
  return {
    content: {
      study_guide: coerceSteps(data.study_guide),
      key_concepts: coerceConcepts(data.key_concepts),
      flashcards: coerceStoredCards(data.flashcards),
    },
    error: null,
  };
}
