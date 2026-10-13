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
import { isMissingColumn } from "@/lib/pack-counts";
import { cardsLeft } from "@/lib/pack-edit";
import { boundPackId } from "@/lib/share-link";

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
 *   exactly one pack — unknown, revoked, or colliding. Two packs behind one
 *   link have no right answer; "not available" beats picking whichever row
 *   PostgREST returned first and showing a stranger's notes.
 *
 *   A collision is not an accident of randomness. A share id is public — it
 *   is the link — and `share_id` is a column any owner can write on their own
 *   row, so a second row carrying somebody else's id is one request away. For
 *   an id that names its pack (`boundPackId`, every id minted since) the read
 *   therefore asks for that row and no other: a copy on another pack cannot
 *   match and cannot crowd the true row out, and the answer is one row or
 *   none. An id from before that carries no pack and is still looked up by
 *   the string alone, where a copy does still answer `missing`; closing that
 *   takes a unique index on `packs.share_id`, which is the owner's to add.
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
  //
  // The bound is written before the row filter so that the read is one chain
  // ending in a number, which is what tests/unbounded-reads.test.ts looks for.
  // The order means nothing to PostgREST: both are query parameters.
  const packId = boundPackId(shareId);
  const read = client
    .from("packs")
    .select("id, user_id, title, flashcards, study_guide, key_concepts")
    .eq("share_id", shareId)
    .limit(2);
  const { data, error } = await (packId === null ? read : read.eq("id", packId));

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
      // Less the cards the owner removed, which are still slots in `cards`.
      cardCount: cardsLeft(cards),
      flashcards: cards,
      studyGuide: coerceSteps(row.study_guide),
      keyConcepts: coerceConcepts(row.key_concepts),
      ownerId: row.user_id,
    },
  };
}

/**
 * `packs.share_opens` — the column this counter lives in, which does not exist
 * yet. See `readShareOpens` for what happens until it does.
 */
const OPENS_COLUMN = "share_opens";

/**
 * Whether this process has learned that `packs.share_opens` is not there.
 *
 * One direction only, the same shape lib/pack-counts.ts keeps for
 * `packs.card_count` and for the same reason: on a database that has the
 * column every read succeeds, so a "yes" would be state nothing consults. The
 * "no" is what is worth keeping — otherwise every view of every share link
 * pays a failed round trip forever on a database where the migration is never
 * run.
 */
let opensColumnMissing = false;

/** Forget what was learned. For tests, which need to start from either side. */
export function forgetShareOpensColumn(): void {
  opensColumnMissing = false;
}

/**
 * How many times a shared link has been opened, or null when we don't know.
 *
 * WHAT THIS IS FOR
 *
 * The sender is paid nothing. A student pastes a link into the group chat and
 * receives silence: a receiver who presses Save gets a *fork* — a brand-new
 * `packs` row of their own (`runSavePack`) — so the sender's pack is untouched
 * and nothing anywhere accrues a single visible signal back to the person who
 * sent it. `pack_members` is the other loop's counter and a share link can
 * never increment it. So the only reason to send a link is altruism, which is
 * a real motive among classmates and is not a loop: nothing compounds, and
 * nothing ever tells the sender it worked.
 *
 * A number is the cheapest thing that does. It is not a reward and is not
 * meant to be one — it is the difference between a link that vanished and a
 * link four people opened.
 *
 * WHY IT READS AS NULL TODAY
 *
 * `packs.share_opens` has not been created. There is no migration in this
 * change by design (see .claude/million/w4/RULES.md, "ship dark"): the read
 * below answers `42703` / `PGRST204`, this module writes that down once, and
 * every later call returns null without asking again. Null is drawn as
 * nothing at all, so until the owner runs the statement this is exactly
 * today's screen. The statement is one line and it is in G.progress.
 *
 * WHAT THE NUMBER MEANS, STATED PLAINLY
 *
 * Opens, not people. There is no dedupe table and inventing one would be a
 * second migration, so a classmate who opens the link twice counts twice and
 * the copy on the screen says "opened", never "classmates". The one inflation
 * that would have made the number a lie the owner tells themselves — the
 * owner reloading their own link, which is what you do after pasting it — is
 * excluded at the caller, which is the only place that knows: the route has
 * verified who is reading. The link previews don't count either, because this
 * is called from the API route alone and a crawler that renders the OG image
 * never reaches it.
 *
 * It undercounts under load: `countShareOpen` reads and then writes rather
 * than incrementing in place, because incrementing in place is an RPC and an
 * RPC is a second migration. Two opens in the same instant record one. That is
 * the safe direction for a number whose whole job is to be believed.
 *
 * @param db the seam for tests, as `readSharedPack` takes it: `undefined`
 *   means the service-role client, an explicit null means no credentials.
 */
export async function readShareOpens(
  context: string,
  shareId: string,
  db?: SupabaseClient | null,
): Promise<number | null> {
  if (opensColumnMissing) return null;
  // Bounded before it becomes a query, for the reason `readSharedPack` bounds
  // it: the id is whatever was in the address bar.
  if (!shareId || shareId.length > 64) return null;

  const client = db === undefined ? adminClient(context) : db;
  if (!client) return null;

  // limit(2) and the same length check as the pack read: a share id matching
  // two rows has no right answer, and a count read off whichever row PostgREST
  // returned first would be a number about a pack the owner isn't looking at.
  // And the same row filter as the pack read, so that a copy of a bound id on
  // another pack cannot blank the sender's count either.
  const packId = boundPackId(shareId);
  const read = client.from("packs").select(OPENS_COLUMN).eq("share_id", shareId).limit(2);
  const { data, error } = await (packId === null ? read : read.eq("id", packId));

  if (error) {
    // Only the missing column teaches this anything. A timeout or a policy
    // denial says nothing about the schema, and latching on one would silence
    // the counter for the life of the instance over a blip.
    if (isMissingColumn(error)) opensColumnMissing = true;
    return null;
  }
  if (!data || data.length !== 1) return null;

  const value = (data[0] as Record<string, unknown>)[OPENS_COLUMN];
  // A whole number that isn't negative, or nothing. The column's default is 0
  // and nothing but the line below writes it, so anything else is a column
  // that isn't what this thinks it is — and "no number" beats a wrong one on a
  // screen whose whole point is that the number can be believed.
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null;
}

/**
 * Record that somebody other than the owner opened this link.
 *
 * Read then write, which is not atomic — see `readShareOpens` for why an
 * in-place increment is out of reach without a second migration, and why
 * losing a simultaneous open is the direction to lose in.
 *
 * Silent throughout. This is a counter on somebody else's feedback line, and
 * nothing about it is worth failing a page load for: the reader came for the
 * cards. A missing column leaves by the read, having latched the flag, so the
 * write is never even attempted on a database without the column.
 *
 * Never awaited for its answer by anything that draws a screen. The caller
 * pays one round trip for it, which is the honest cost of the feature and the
 * reason it is only asked for on the one surface that has a reader in front of
 * it.
 */
export async function countShareOpen(
  context: string,
  shareId: string,
  db?: SupabaseClient | null,
): Promise<void> {
  const before = await readShareOpens(context, shareId, db);
  if (before === null) return;

  const client = db === undefined ? adminClient(context) : db;
  if (!client) return;

  // One row for a bound id, the row the count above was read from. Without
  // the pack in the filter this wrote the sender's number onto every pack
  // somebody had copied the id to.
  const packId = boundPackId(shareId);
  const write = client
    .from("packs")
    .update({ [OPENS_COLUMN]: before + 1 })
    .eq("share_id", shareId);
  const { error } = await (packId === null ? write : write.eq("id", packId));

  // The write names the column in its payload, so PostgREST answers a missing
  // one from its schema cache (PGRST204) rather than from Postgres. Latched
  // here too: the read can succeed against a cache that has the column while
  // the write finds it gone, in the window either side of a migration.
  if (error && isMissingColumn(error)) opensColumnMissing = true;
}
