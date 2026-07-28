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

/** Characters per id: 12 × 5 bits = 60 bits. */
const LENGTH = 12;

/**
 * A fresh share id.
 *
 * This is a bearer token — the URL is the only thing standing between a pack
 * and anyone on the internet — so it comes from `crypto.getRandomValues` rather
 * than `Math.random()`. `Math.random()` is a plain PRNG whose internal state can
 * be recovered from a few of its outputs, which for a token generator means
 * ids minted near each other are related. Nobody has been attacked this way,
 * but the cost of not being able to be is a single line.
 *
 * Ids already in the database are shorter and stay valid: nothing anywhere
 * checks a share id's length or shape beyond an upper bound, so this changes
 * what is minted from now on and nothing else.
 */
export function newShareId(): string {
  const bytes = new Uint8Array(LENGTH);
  crypto.getRandomValues(bytes);
  // % 32 with a 32-character alphabet leaves every character equally likely.
  // With base-36 it would not: 256 % 36 is 4, so four of the characters would
  // come up more often than the rest.
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join("");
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
