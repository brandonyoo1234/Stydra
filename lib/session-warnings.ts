/**
 * What a study session has found out about its own writes, and the rule that
 * governs all of it: once raised, it stays raised.
 *
 * A rating that didn't save costs the schedule for one card. A study day that
 * didn't save costs the streak, which is most of what brings a student back.
 * Neither is a reason to interrupt a session, and both are a reason to say
 * something before the student walks away believing otherwise — so the session
 * carries them to its own summary rather than clearing them on the next card
 * that happened to save.
 *
 * They live here, apart from the component that raises them, because the
 * component is the one thing on those screens that gets destroyed: the Retry
 * beside a partly-loaded queue puts the page back on its spinner, and React
 * takes the session's state with it. A warning that disappears without being
 * answered reads as the app having sorted it out. The page owns this and hands
 * it down (see `useSessionWarnings`), so it outlives the session it describes.
 *
 * `dayRecorded` is the odd one and the reason this type is no longer called a
 * pair of warnings. The summary used to read the streak off `!dayMissed`, which
 * makes "nothing has gone wrong" and "we have not heard back yet" the same
 * value — and they are the two different things the sentence is choosing
 * between. Three flags means the screen can tell them apart, and the third is
 * sticky for the same reason as the other two: a write that landed stays
 * landed. It is also what withdraws a false alarm honestly. `logStudySession`
 * retries after a failure, so the second card of a session can record the day
 * the first card couldn't — and with only `dayMissed` to go on, the summary
 * warned about a broken streak over a day that is on record. `dayRecorded`
 * outranks `dayMissed` at the point of drawing, because the row existing is a
 * fact and the earlier attempt failing is only history.
 */
export type SessionWarnings = {
  /** A card rating that the database refused or never heard. */
  writeFailed: boolean;
  /** An attempt at today's `study_sessions` row came back unrecorded. */
  dayMissed: boolean;
  /** Today's `study_sessions` row is on record. Outranks `dayMissed`. */
  dayRecorded: boolean;
  /**
   * A rating failed in a way lib/rating-outbox.ts won't send again: a refusal
   * (RLS, an expired token, a constraint) rather than the connection.
   *
   * `writeFailed` is history — a write did fail. Whether the screen still says
   * so is this flag and the outbox together: a rating the outbox holds is still
   * unsaved until it is sent, and once every held rating has landed the only
   * failures left to warn about are the ones it was never given. Nothing here
   * comes down: the outbox emptying is a fact about the database, read where
   * the warning is drawn, the same way `dayRecorded` outranks `dayMissed`.
   */
  writeRefused: boolean;
};

export const NO_WARNINGS: SessionWarnings = { writeFailed: false, dayMissed: false, dayRecorded: false, writeRefused: false };

/**
 * Raise one. Sticky by construction — there is no lowering function, because
 * nothing that happens later makes the earlier write have landed, and nothing
 * that happens later unlands the one that did.
 *
 * Returns the same object when the flag is already up, so a second failure of
 * the same kind doesn't re-render the session mid-card.
 */
export function raiseWarning(warnings: SessionWarnings, which: keyof SessionWarnings): SessionWarnings {
  return warnings[which] ? warnings : { ...warnings, [which]: true };
}
