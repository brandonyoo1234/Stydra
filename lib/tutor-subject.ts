/**
 * Which subject the voice tutor is on — and whether that is known yet.
 *
 * /voice-tutor takes its subject from `?pack=`, which is how the Lecture button
 * on /pack/[id] hands a pack over. The screen then resolved it like this:
 *
 *   const selectedPack = packs.find((p) => p.id === selectedPackId) ?? null;
 *
 * and everything downstream read `null` as "the student is on General". It is
 * not. `packs` starts `[]` and stays `[]` for the whole of `readOwnedAndShared`
 * — a read of `packs`, a read of `pack_members`, a chunked read per hundred
 * joined ids — which runs *after* the plan read the screen is gated on. So the
 * first paint of a lecture arrival always has an empty library, and the picker
 * printed "General — no specific pack" over a screen the student reached by
 * pressing Lecture on Organic Chemistry. If that read fails, it says it for the
 * rest of the visit.
 *
 * The label is the smaller half. The orb is live in that window — it too is
 * gated on the plan and not on the packs — and `sendToAI` reads the same `null`
 * to decide what to upload:
 *
 *   packs: chosen ? [{ id, title, flashcards: … }] : []
 *
 * so the turn goes to /api/chat with no cards at all, and the model answers it
 * fluently from general knowledge. That is #101 — the tutor teaching out of
 * nothing while the student believes it is reading their notes — reached
 * through a subject that had not been read rather than through cards that
 * failed to load. The screen already refuses a turn when a chosen pack's
 * *cards* can't be fetched; this is the same refusal, one step earlier, for a
 * pack that has not been resolved at all.
 *
 * Hence five states, and only the first two may be answered generally:
 *
 * - `general`     — no pack was ever named. The student picked General, or came
 *   in without a `?pack=`. This is the one state a cardless turn is honest in.
 * - `pending`     — a pack was named and no read has landed. Claim nothing, and
 *   don't send a turn that would be answered as if it were General.
 * - `missing`     — a pack was named and a clean, finished read came back
 *   without it: deleted, or never shared with this account. Nothing is wrong
 *   with the connection and no reload will bring the pack back, so the screen
 *   falls back to General and says General. This used to be `unavailable`, and
 *   a student following an old link to a deleted pack was told to check their
 *   connection, with no way to make the sentence go away.
 * - `unavailable` — a pack was named and the read that would say whether it
 *   exists failed. It may well be there; this is the one a retry can fix.
 * - `chosen`      — a pack was named and the rows in hand contain it.
 *
 * Rows in hand win over a failed read on purpose. `subjectMenu` keeps whatever
 * a partial read returned so a student can still pick from it, and a pack they
 * can see in the list has to be one they can be taught from.
 */

export type TutorSubject<P> =
  | { state: "general" }
  | { state: "pending"; packId: number }
  | { state: "missing"; packId: number }
  | { state: "unavailable"; packId: number }
  | { state: "chosen"; pack: P };

/**
 * @param packs    the packs in hand — `[]` both for "none arrived" and "none
 *   exist", which is the whole reason the two flags below are arguments.
 * @param loaded   whether the packs read is over.
 * @param failed   whether the packs read ended badly.
 * @param packId   the pack the student asked for, or null for General.
 */
export function tutorSubject<P extends { id: number }>(
  packs: readonly P[],
  loaded: boolean,
  failed: boolean,
  packId: number | null,
): TutorSubject<P> {
  // Asked for nothing, so nothing is unknown: General is a choice, not a
  // fallback, and it is the only one of these states that may go to the model
  // with an empty deck.
  if (packId === null) return { state: "general" };
  const pack = packs.find((p) => p.id === packId);
  if (pack) return { state: "chosen", pack };
  // Checked before `loaded` for the same reason `subjectMenu` does it: a
  // failure that beat the flag is still a failure, and calling it "pending"
  // leaves the picker waiting on a read that has already stopped.
  if (failed) return { state: "unavailable", packId };
  if (!loaded) return { state: "pending", packId };
  // A read that finished cleanly and does not hold the pack is an answer, not
  // a failure: the pack is gone. Kept apart from `unavailable` so the screen
  // does not blame a connection that worked.
  return { state: "missing", packId };
}

/**
 * Whether a turn may be sent to the model with no pack attached.
 *
 * The predicate rather than a `!== "chosen"` test at the call site, because the
 * mistake this file exists to stop is exactly the one that reads every state
 * without a pack as General. Two of them are: `general`, which the student
 * chose, and `missing`, where the pack they named is known not to exist and the
 * screen says General in its place. `pending` and `unavailable` are not — the
 * pack may be there, and a turn sent without it would be answered from nothing
 * while the student believes the tutor is reading their notes.
 *
 * The absent pack's id is never part of such a turn: only a `chosen` subject
 * carries a pack to upload.
 */
export function mayAnswerGenerally(subject: TutorSubject<unknown>): boolean {
  return subject.state === "general" || subject.state === "missing";
}
