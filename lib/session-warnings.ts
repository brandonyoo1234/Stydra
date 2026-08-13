/**
 * The two things a study session can find out went wrong, and the rule that
 * governs both: once raised, they stay raised.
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
 */
export type SessionWarnings = {
  /** A card rating that the database refused or never heard. */
  writeFailed: boolean;
  /** Today's `study_sessions` row didn't land, so the streak may break. */
  dayMissed: boolean;
};

export const NO_WARNINGS: SessionWarnings = { writeFailed: false, dayMissed: false };

/**
 * Raise one. Sticky by construction — there is no lowering function, because
 * nothing that happens later makes the earlier write have landed.
 *
 * Returns the same object when the warning is already up, so a second failure
 * of the same kind doesn't re-render the session mid-card.
 */
export function raiseWarning(warnings: SessionWarnings, which: keyof SessionWarnings): SessionWarnings {
  return warnings[which] ? warnings : { ...warnings, [which]: true };
}
