/**
 * The dashboard's exam-date editor, as a value.
 *
 * Each pack card carries a little editor: a date box, Save, and a ✕. Behind it
 * on the dashboard were three loose pieces of state — which pack's editor is
 * open, what the box holds, and which pack's save was refused — and the third
 * one was written by the save handler and cleared by nothing but the next
 * save. That is a failure notice with no expiry, and it outlived every fact it
 * was about:
 *
 *   - A student whose save was refused pressed ✕ and went on with their
 *     evening. When they opened that pack's editor again — an hour later, a
 *     navigation later, having attempted nothing — the box came up with
 *     `role="alert"` and "we couldn't save that exam date" already on it. The
 *     screen was announcing the outcome of an attempt this student had not
 *     made. A screen must not state what it does not know, and it knows
 *     nothing about a save nobody has asked for.
 *
 *   - A student whose save of the 3rd was refused typed the 10th instead. The
 *     red line stayed, still reading "we couldn't save that exam date" —
 *     which is now a sentence about a date the box no longer holds. A message
 *     that describes an input has to be about that input.
 *
 *   - The write is a round trip, and `setExamError(packId)` was unconditional
 *     when it landed. A refusal from a save started ten seconds ago attached
 *     itself to whatever the editor was showing when it arrived: a different
 *     date, a different pack's editor, or an editor the student had already
 *     closed and reopened. A promise made before an async write settles is a
 *     claim made without knowledge.
 *
 * So the editor is one value with one rule, and the rule is the whole module:
 *
 *   **The notice is up exactly when the last thing that happened was a live
 *   refusal.**
 *
 * "Live" is what `attempt` is for. Every event that changes what the box holds
 * or which pack it belongs to — opening, closing, typing, submitting again —
 * mints a fresh token, and a settled save may only speak if it still carries
 * the token in force. Tokens are strictly increasing, so a superseded one can
 * never come back into force and a late answer can never be mistaken for the
 * answer to what is on screen now.
 *
 * Everything else falls out of that. Opening retires the notice, so a reopened
 * editor is silent. Typing retires it, so it can never describe a date that is
 * no longer in the box. Closing retires it, so it cannot be carried across to
 * another pack. And `showsFailure` asks about a pack, not a boolean, so the
 * notice cannot be drawn on a card whose editor is not the open one.
 */

/** Which pack's editor is open, what its box holds, and whether it is admitting a refusal. */
export type ExamEditor = {
  /** The pack whose editor is open, or `null` when no editor is open. */
  readonly pack: number | null;
  /** What the date box holds. `""` when no editor is open. */
  readonly date: string;
  /** Whether the open editor is showing "we could not save that date". */
  readonly failed: boolean;
  /**
   * The token a settled save must carry to be heard. Strictly increasing, and
   * minted afresh by every event that changes what is on screen.
   */
  readonly attempt: number;
};

/** No editor open, nothing claimed. The dashboard's starting value. */
export const NO_EDITOR: ExamEditor = { pack: null, date: "", failed: false, attempt: 0 };

/**
 * The student opened `pack`'s editor with `date` prefilled.
 *
 * Retires the notice: this editing session has attempted nothing, so it has
 * nothing to report. Mints a token, so a refusal still in flight from the last
 * session cannot land on it.
 */
export function openEditor(state: ExamEditor, pack: number, date: string): ExamEditor {
  return { pack, date, failed: false, attempt: state.attempt + 1 };
}

/** The student pressed ✕, or the save landed. Nothing is open, so nothing is claimed. */
export function closeEditor(state: ExamEditor): ExamEditor {
  return { pack: null, date: "", failed: false, attempt: state.attempt + 1 };
}

/**
 * The student typed a different date.
 *
 * Retires the notice, because it was about the old text. Mints a token for the
 * same reason: a refusal of the old text is not news about the new text.
 */
export function typeDate(state: ExamEditor, date: string): ExamEditor {
  if (state.pack === null) return state;
  return { pack: state.pack, date, failed: false, attempt: state.attempt + 1 };
}

/** Whether there is anything to save: an open editor with a date in it. */
export function canSubmit(state: ExamEditor): boolean {
  return state.pack !== null && state.date !== "";
}

/**
 * The student pressed Save. Mints the token this attempt will answer with.
 *
 * Retires the notice while the write is in flight — the previous refusal is no
 * longer the last thing that happened. Returns the state unchanged when there
 * is nothing to submit, which also means no token is minted and no earlier
 * attempt is silenced by a press that started nothing.
 */
export function submitEditor(state: ExamEditor): ExamEditor {
  if (!canSubmit(state)) return state;
  return { pack: state.pack, date: state.date, failed: false, attempt: state.attempt + 1 };
}

/**
 * The store refused the save carried by `attempt`.
 *
 * Ignored unless that token is still the one in force. This is the only event
 * in the module that raises the notice, and it can only raise it on the editor
 * that asked.
 */
export function refuseSave(state: ExamEditor, attempt: number): ExamEditor {
  if (attempt !== state.attempt || state.pack === null) return state;
  return { pack: state.pack, date: state.date, failed: true, attempt: state.attempt };
}

/**
 * The store accepted the save carried by `attempt`.
 *
 * Ignored unless that token is still in force, so a success landing after the
 * student has retyped does not close the editor out from under them and
 * discard what they have since written.
 */
export function acceptSave(state: ExamEditor, attempt: number): ExamEditor {
  if (attempt !== state.attempt || state.pack === null) return state;
  return closeEditor(state);
}

/** Whether `pack`'s editor is the open one. */
export function isOpen(state: ExamEditor, pack: number): boolean {
  return state.pack === pack;
}

/** Whether to draw the failure notice on `pack`'s card. */
export function showsFailure(state: ExamEditor, pack: number): boolean {
  return state.failed && state.pack === pack;
}
