import type { SupabaseClient } from "@supabase/supabase-js";
import { wroteNothing } from "@/lib/wrote";

/**
 * Handing a pack out, and taking it back.
 *
 * `share_id` is the whole of the sharing model: a pack whose row carries one is
 * readable by anyone holding `/share/<id>`, a pack whose row carries null is
 * not. It was written in exactly one place and cleared in none, so sharing was
 * a one-way door — the header button flipped to "copy link" and no control
 * anywhere in the app made the pack private again. A link given to one
 * classmate sits in their chat history, and it kept working, for anyone they
 * forwarded it to, for as long as the pack existed.
 *
 * Both directions live here rather than on the screen because they are the same
 * write with a different value, and because the interesting part isn't the
 * write — it's what the screen is allowed to believe afterwards. A revoke that
 * changed no row means the link still resolves, and the banner has to stay up.
 */

/**
 * The alphabet a share id is drawn from: 32 characters, no `i`, `l`, `o` or
 * `u`, so an id read aloud or copied by hand doesn't turn into a different one
 * (and doesn't accidentally spell anything).
 *
 * 32 divides 256, which is what makes the byte-to-character step below uniform.
 */
const ALPHABET = "0123456789abcdefghjkmnpqrstvwxyz";

/** Random characters per id: 12 × 5 bits = 60 bits. */
const LENGTH = 12;

/**
 * The one shape `newShareId` mints: the pack's id in decimal with no leading
 * zero, a hyphen, and twelve characters of the alphabet. Anchored at both ends
 * and case-sensitive, and `[1-9]\d{0,15}` rather than `\d+` so that what it
 * accepts is exactly what `String(packId)` writes for a row id.
 */
const BOUND = /^([1-9]\d{0,15})-[0-9a-hjkmnp-tv-z]{12}$/;

/**
 * A fresh share id for one pack: `<packId>-<twelve random characters>`.
 *
 * The random part is a bearer token — the URL is the only thing standing
 * between a pack and anyone on the internet — so it comes from
 * `crypto.getRandomValues` rather than `Math.random()`. `Math.random()` is a
 * plain PRNG whose internal state can be recovered from a few of its outputs,
 * which for a token generator means ids minted near each other are related.
 * Nobody has been attacked this way, but the cost of not being able to be is a
 * single line.
 *
 * The pack's id in front is not a secret and adds no entropy. It is there
 * because a share id is public by design and `share_id` is a column an owner
 * writes on their own row from the browser: anyone who has opened a link can
 * write the same string onto a pack of theirs, and a reader that asks "which
 * pack carries this id" then finds two and can answer for neither. With the
 * pack named in the id the reader asks for that row alone (`boundPackId`, used
 * by lib/shared-pack.ts), and a copy anywhere else is a row the question never
 * reaches.
 *
 * Ids already in the database have no hyphen and stay valid: the reader looks
 * them up the way it always did. This changes what is minted from now on.
 */
export function newShareId(packId: number): string {
  // Before the random source is touched: an id minted for no pack would parse
  // as unbound and quietly go back to being a link a copy can kill.
  if (!Number.isSafeInteger(packId) || packId < 1) {
    throw new RangeError("a share id is minted for a pack");
  }
  const bytes = new Uint8Array(LENGTH);
  crypto.getRandomValues(bytes);
  // % 32 with a 32-character alphabet leaves every character equally likely.
  // With base-36 it would not: 256 % 36 is 4, so four of the characters would
  // come up more often than the rest.
  const random = Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join("");
  return `${packId}-${random}`;
}

/**
 * The pack a share id was minted for, or null for an id that names none.
 *
 * Null is not "invalid": every link shared before ids carried a pack is twelve
 * characters with no hyphen, and those are looked up by the string alone, as
 * before. Strict in the other direction, because the number this returns goes
 * into a query as a row id — anything that is not exactly the minted shape
 * (a leading zero, an exponent, a sign, a second hyphen, a digit string no
 * number holds exactly) is treated as an opaque string and reaches no row by
 * number.
 */
export function boundPackId(shareId: string): number | null {
  const match = BOUND.exec(shareId);
  if (!match) return null;
  const packId = Number(match[1]);
  return Number.isSafeInteger(packId) ? packId : null;
}

/**
 * Point a pack's `share_id` at `shareId`, or at null to withdraw the link.
 *
 * `ownerId` is in the filter, not just in the caller's `isOwner` check. This
 * write publishes a pack to the open internet, and the only thing that used to
 * stop it from publishing somebody else's was a row-level-security policy that
 * lives in the Supabase dashboard and appears nowhere in this repo — nothing
 * here has ever been able to say what it does. Naming the owner makes the
 * question moot: the filter matches the sharer's own row or it matches nothing.
 *
 * @returns true only if a row actually changed. Both callers show the student
 *   something about the state of their link, and the failure that matters is
 *   the quiet one: PostgREST answers an UPDATE that matched nothing with
 *   success, so a row-level-security policy filtering out a collaborator's
 *   write looks exactly like a write that worked. Telling someone the pack is
 *   private when the link still resolves is the one mistake here they can't
 *   recover from, because they stop thinking about it.
 */
export async function writeShareId(
  db: SupabaseClient,
  packId: number,
  ownerId: string | null,
  shareId: string | null,
): Promise<boolean> {
  // No signed-in user is not "share it anyway with a filter one term short".
  if (!ownerId) return false;
  try {
    const result = await db
      .from("packs")
      .update({ share_id: shareId })
      .eq("id", packId)
      .eq("user_id", ownerId)
      .select("id");
    return !wroteNothing(result);
  } catch {
    return false;
  }
}
