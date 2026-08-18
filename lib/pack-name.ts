import { displayText } from "@/lib/model-json";

/**
 * What to call a pack whose title is empty.
 *
 * A pack title is model output written into a text column, and it is allowed to
 * be nothing at all: the stream can send a malformed title line, the editor on
 * /pack/[id] lets a student clear the box and save, and every copy made from a
 * share link carries whatever the original had. `displayText` turns all of that
 * — an object, a null, "   " — into the same empty string, and lib/shared-pack.ts
 * and /api/invite/[token] both hand that empty string on as `title`.
 *
 * The app already decided what an untitled pack is called. /try and /upload
 * name one `upload.untitledPack` at the moment they create it, with the comment
 * "one name for one thing". Nothing on the reading side had heard of it, so the
 * same pack was called four different things depending on which surface was
 * looking at it:
 *
 *   - the share page's `generateMetadata` called it a dead link, in so many
 *     words: "This study pack isn't available", to a group chat, about a pack
 *     that had loaded fine and had forty cards in it;
 *   - the OG image dropped the pack and drew the generic "make your own" pitch;
 *   - the share page, the signed-out gate and the invite screen each rendered
 *     an `<h1>` with nothing in it, directly above "40 flashcards" and a Join
 *     button;
 *   - and pressing Save copied the emptiness into the classmate's library.
 *
 * An untitled pack is not a missing pack. The title is the one fact on that
 * screen we don't have; the pack, the count and the cards are all facts we do.
 * A name is not a claim about whether the link works, so it must not be the
 * thing that decides.
 */

/**
 * The English name, as a constant, for the two server surfaces that render for
 * a crawler rather than for a person and so have no locale to read: the share
 * page's metadata and the OG image. Every other caller passes
 * `t("upload.untitledPack")`. tests/untitled-pack-is-still-a-pack.test.ts pins
 * this equal to the dictionary's value, so the two can't drift apart.
 */
export const UNTITLED_PACK = "Study Pack";

/**
 * The name to put on the screen for a pack.
 *
 * @param title the stored title, in whatever shape the column held it.
 * @param untitled what to call it when there is no title — a translated
 *   `upload.untitledPack` from a component that has a locale.
 * @returns always a non-empty name. `untitled` goes through the same coercion
 *   as the title: a dictionary that lost this key, or a caller that passes the
 *   empty string, must not put a blank heading back on the page — that is the
 *   whole failure this function exists to end.
 */
export function packName(title: unknown, untitled: string = UNTITLED_PACK): string {
  return displayText(title) ?? displayText(untitled) ?? UNTITLED_PACK;
}
