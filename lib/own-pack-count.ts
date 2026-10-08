import { isSamplePackTitle } from "@/lib/demo-packs/titles";

/**
 * How many packs in a library the student made — not the ones somebody shared
 * with them, and not the ready-made sample.
 *
 * The signed-in home asks "has this student made anything yet" of one number,
 * and eight things on it hang off the answer: the first-pack heading and its
 * sub, the button under them, the wording of the second button beside "Start
 * review" and beside "Study anyway", where the way-back strip goes
 * (lib/return-hint-slot.ts), the Free-plan banner that waits for a pack, the
 * upgrade nudge's count, and "packs built" in the rail. It was answered with
 * every owned row, and components/DemoPackOffer writes the sample as an
 * ordinary `packs` row under the student's own id. So an account that had
 * only studied our deck got the home of somebody who had built one. Account
 * 9cf8 rated 15 of our 16 cards, left /upload, and came home to the crown
 * banner, the way-back strip taking 331px at the top, "packs built 1", and
 * "+ New pack" as the second button under "Start review" — the one card it
 * had not rated was due — before wandering off through profile and settings.
 * /dashboard's upgrade nudge counts with this too.
 *
 * The sample is known by its title, exactly — lib/demo-packs/titles.ts says
 * why that is the only mark the row keeps, and why a sample the student has
 * renamed reads as theirs. That is accepted: a renamed pack is a pack they
 * have done something with.
 *
 * Shared packs are dropped here as well as by the caller that already drops
 * them, so the definition of "one they made" is this function and not this
 * function plus whatever its caller remembered to filter first.
 *
 * `isOwnPack` is that definition for one row, so anything else counted over
 * "the ones they made" counts the same rows. The rail prints "cards created"
 * directly under "packs built", and summed over every owned row it read
 * "packs built 0 / cards created 16" to the student who had only taken the
 * sample: our sixteen cards, credited to them, beside a button asking them to
 * create their first pack.
 *
 * @param rows The library as read, or `null` when it could not be read whole.
 *   `null` answers `null`: a library nobody managed to read is "don't know",
 *   and a filter that turned it into 0 would tell a student with forty packs
 *   to build their first.
 * @param sharedIds Which of `rows` came from a membership rather than ownership.
 */
export function ownPackCount(
  rows: readonly { id: number; title: string | null }[] | null,
  sharedIds: ReadonlySet<number>,
): number | null {
  if (rows === null) return null;
  return rows.filter((p) => isOwnPack(p, sharedIds)).length;
}

/** Whether one library row is a pack the student made. See `ownPackCount`. */
export function isOwnPack(
  row: { id: number; title: string | null },
  sharedIds: ReadonlySet<number>,
): boolean {
  return !sharedIds.has(row.id) && !isSamplePackTitle(row.title);
}
