/**
 * Who the shared-pack screen takes its reader to be, and what that draws in
 * the slot above the cards — decided here so tests/share-page.test.ts runs the
 * rule the screen runs.
 *
 * The screen used to learn who was reading in one way only: download the auth
 * SDK, read the session, ask /api/share, wait. For a friend with no account —
 * most of the people a share link is ever opened by — that was three steps to
 * find out nothing, and the two ways into an account stayed invisible in the
 * HTML they already had until the last one finished: ten seconds on a slow
 * phone, against cards that were readable at two.
 *
 * Storage answers the same question at once (lib/auth-hint.ts). No session
 * token and no sign-in in the address is a reader with nothing for the route
 * to verify, so the route's answer about them is known before it is asked.
 */

/**
 * Hides an element while the inline script in app/layout.tsx guessed "signed
 * in" — the one reader the signed-out controls in the server's HTML are wrong
 * for. The same literal app/invite/[token]/InviteView.tsx draws its doors
 * with; a literal because Tailwind finds classes by reading source.
 */
export const GUESS_HIDDEN = "[html[data-auth=in]_&]:invisible";

/**
 * Signed in, signed out, or not known yet.
 *
 * `hinted` is storage's answer — null on the server and through hydration.
 * `said` is what the session read and then the route reported, and it only
 * counts for a reader storage called signed in: a reader it called signed out
 * sent no token, so there is nothing for the route to have verified.
 */
export function shareReader(hinted: boolean | null, said: boolean | null): boolean | null {
  if (hinted === null) return null;
  if (hinted === false) return false;
  return said;
}

/**
 * What stands where Save goes.
 *
 *  - "guess": nobody has asked yet — the server's HTML. The doors, real and
 *    pressable, hidden only where the layout's script guessed a signed-in
 *    reader.
 *  - "open": a signed-out reader. The doors.
 *  - "held": a reader who may be signed in, before the route has said. The
 *    doors keep their room and are not shown; a failed load puts its retry in
 *    the same cell.
 *  - "save": the route's pack is on screen for a reader it verified — both,
 *    and said so: a pack on screen with nobody named yet is held.
 */
export type DoorSlot = "guess" | "open" | "held" | "save";

export function doorSlot(s: { hinted: boolean | null; signedIn: boolean | null; answered: boolean }): DoorSlot {
  if (s.hinted === null) return "guess";
  if (s.signedIn === false) return "open";
  return s.answered && s.signedIn === true ? "save" : "held";
}

/** The class that goes with each: the guess, the held box, or nothing. */
export function doorSlotClass(slot: DoorSlot): string {
  return slot === "guess" ? GUESS_HIDDEN : slot === "held" ? "invisible" : "";
}
