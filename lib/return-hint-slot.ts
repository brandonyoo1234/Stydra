/**
 * Where the signed-in home draws the way-back strip — `<BrowserHint
 * variant="return" />` — for the library it has read: at the top of the page,
 * or under the hero.
 *
 * The strip is about getting back to something. A session made inside
 * Instagram's browser lives in that app's cookie jar, and the strip says so to
 * a student who has work there worth returning to. A library read whole and
 * found holding no pack the student made — empty, or holding only the
 * ready-made sample (lib/own-pack-count.ts) — has nothing of theirs to return
 * to yet, and the thing its screen is for is the hero and its button: "Build
 * your first study pack", or "Start review" beside "Create your first pack"
 * when the sample has cards due. In Instagram's browser at 390×844 the strip
 * sat at the top of that screen, from y103, and took 331px of the 844 — about
 * 39% of a new account's first view, above the button it came to press. So a
 * library with nothing built in it gets it under the hero instead, and every
 * other account keeps it where it was.
 *
 * `null` is a library nobody managed to read, and it stays at the top. The home
 * draws nothing until its first read settles, so there is no loading render for
 * the strip to jump out of; and an unread library may belong to a student with
 * forty packs, for whom moving the way back down the page is the bigger wrong.
 * `loadFailed` holds it at the top for the same reason, and because the hero is
 * then the failure notice rather than the first-pack offer this makes room for.
 *
 * One answer for both of the page's render sites, so exactly one draws it.
 */
export type ReturnHintSlot = "top" | "belowHero";

export function returnHintSlot(packsCount: number | null, loadFailed: boolean): ReturnHintSlot {
  return packsCount === 0 && !loadFailed ? "belowHero" : "top";
}
