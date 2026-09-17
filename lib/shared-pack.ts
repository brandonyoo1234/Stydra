import { type SupabaseClient } from "@supabase/supabase-js";
import { adminClient } from "@/lib/supabase-admin";
import { displayText } from "@/lib/model-json";
import {
  coerceConcepts,
  coerceSteps,
  coerceStoredCards,
  type Flashcard,
  type KeyConcept,
  type StudyStep,
} from "@/lib/pack-shape";

/**
 * A pack looked up by its share id. Server-only — see lib/supabase-admin.ts.
 *
 * Three server surfaces answer for one shared link: the page's
 * `generateMetadata`, the OG image next to it, and /api/share/[share_id]. They
 * had three copies of this read and three different answers. The OG image used
 * the publishable key, which RLS denies on `packs`, so the link preview — the
 * picture that is the entire point of sharing — rendered its "no such pack"
 * fallback for every link ever pasted. The other two read the row correctly but
 * passed `row.title` through untouched, and a title is model output: an object
 * in that column renders as `[object Object]` in a preview card and throws
 * "Objects are not valid as a React child" inside the image route, which turns
 * a wrong preview into no preview at all.
 *
 * One read, one shape, one place to be right.
 */
export type SharedPack = {
  id: number;
  title: string;
  cardCount: number;
  flashcards: Flashcard[];
  /**
   * The rest of the pack, for the copy **Save to my packs** makes. The share
   * page draws the cards and nothing else, and a copy that dropped these used
   * to land a classmate on a /pack/[id] whose Guide and Concepts tabs were
   * empty — a worse pack than the one their friend sent, in the one artifact
   * of the visit that outlives it. Read by the same coercers /pack/[id] reads
   * its own columns with, so a malformed row copies as what it renders as.
   */
  studyGuide: StudyStep[];
  keyConcepts: KeyConcept[];
  /**
   * `packs.user_id`, as the column gave it — never rendered, never sent to a
   * browser, and only ever compared for identity against a user id GoTrue has
   * just verified. `unknown` for the reason lib/invite-standing.ts types
   * `packOwner` that way: a column is not a promise, and the one thing this
   * value is allowed to do is fail to match. A null or a number can then only
   * make the answer "not the owner", which is the answer that claims nothing.
   */
  ownerId: unknown;
};

/**
 * "There is no such pack" and "we couldn't find out" are different facts and
 * they used to collapse into the same null. SharePackView says why on the
 * client side already: a shared link is how people meet this app, and telling a
 * first-time visitor their friend's pack doesn't exist because a query timed
 * out is a worse first impression than admitting the lookup failed. The server
 * was quietly doing exactly that — a dropped connection, and the metadata,
 * the preview image and the API all announced the pack was gone.
 */
export type SharedPackResult =
  | { status: "ok"; pack: SharedPack }
  | { status: "missing" }
  | { status: "unavailable" };

const MISSING = { status: "missing" } as const;
const UNAVAILABLE = { status: "unavailable" } as const;

/**
 * @param context tag for the log line when the environment isn't configured.
 * @param db the seam for tests. Callers leave it out and get the service-role
 *   client; passing null is how a test says "the environment has no key". The
 *   client is built here rather than passed in because three call sites
 *   getting it right independently is what went wrong in the first place.
 * @returns `missing` for a share id that resolves to anything other than
 *   exactly one pack — unknown, revoked, or (a share id is random, so this
 *   shouldn't happen) colliding. Two packs behind one link have no right
 *   answer; "not available" beats picking whichever row PostgREST returned
 *   first and showing a stranger's notes.
 */
export async function readSharedPack(
  context: string,
  shareId: string,
  db?: SupabaseClient | null,
): Promise<SharedPackResult> {
  // The share id arrives as a path segment, so its length is whatever was in
  // the address bar. Bounded before it becomes a query.
  if (!shareId || shareId.length > 64) return MISSING;

  // `??` would be wrong: an explicit null means "no credentials", not "use the
  // default", and this is the one call that has to tell those apart.
  const client = db === undefined ? adminClient(context) : db;
  if (!client) return UNAVAILABLE;

  // limit(2), not .single(): PostgREST answers .single() with the same PGRST116
  // for "no rows" and "more than one row", and those are different facts. Two is
  // all it takes to tell them apart.
  const { data, error } = await client
    .from("packs")
    .select("id, user_id, title, flashcards, study_guide, key_concepts")
    .eq("share_id", shareId)
    .limit(2);

  if (error) {
    console.error(`[${context}] share lookup failed: ${error.message}`);
    return UNAVAILABLE;
  }
  if (!data || data.length !== 1) return MISSING;

  const row = data[0];
  const cards = coerceStoredCards(row.flashcards);
  return {
    status: "ok",
    pack: {
      id: row.id as number,
      title: displayText(row.title) ?? "",
      cardCount: cards.length,
      flashcards: cards,
      studyGuide: coerceSteps(row.study_guide),
      keyConcepts: coerceConcepts(row.key_concepts),
      ownerId: row.user_id,
    },
  };
}
