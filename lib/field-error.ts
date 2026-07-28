/**
 * A message about one save, and which box it is a verdict on.
 *
 * Every screen that saves a single field already rendered a coloured sentence
 * next to it, and #159 gave those sentences a live region so they were spoken
 * once as they appeared. Nothing connected them to the field. Tab away and
 * back and a screen reader read the label and the value and stopped: the
 * refusal was gone, because it had never been part of the field to begin with.
 * On the change-password form it was worse — one sentence under three boxes,
 * naming none of them, so "your passwords don't match" pointed at nothing.
 *
 * `invalid` closes both gaps with one value. It holds the `id` of the input
 * whose contents were refused, which is what `aria-describedby` needs to point
 * the message at the right box and what `aria-invalid` needs to say the box is
 * wrong. One field rather than two means the two can't disagree.
 *
 * Leaving it out is the deliberate case, not the unfinished one: a dropped
 * connection, a rate limit, an expired session. The save didn't happen, and
 * nothing the student typed is why. Those still get their sentence and their
 * announcement; they just don't get to call a correct value wrong.
 *
 * The `id` is written out in full at both ends rather than derived, so the two
 * are greppable together. tests/error-describes-field.test.ts checks that every
 * `invalid:` in the app names an input that exists — a typo there would fail
 * silently and forever, the same way a typo in AUTH_CODE_KEYS would.
 */
export type FieldMsg = {
  /** Whether the save worked. Drives the colour and the live-region role. */
  type: "success" | "error";
  /** Already translated — these are built with `t()` at the call site. */
  text: string;
  /**
   * The `id` of the input this is a verdict on, when it is a verdict on one.
   *
   * A list, for the one case that genuinely names two: a sign-in refused as
   * `invalid_credentials` will not say which of the address and the password
   * was wrong — not saying is the point, since an error that distinguished
   * them would tell anyone who asked which addresses have accounts. Both boxes
   * are marked because the student has to look at both.
   */
  invalid?: string | readonly string[];
};

/** `invalid` as a list, so the two shapes are handled in one place. */
function named(msg: FieldMsg | null | undefined): readonly string[] {
  if (!msg?.invalid) return [];
  return typeof msg.invalid === "string" ? [msg.invalid] : msg.invalid;
}

function attrs(describe: boolean, invalid: boolean, describedBy: string) {
  return {
    "aria-invalid": invalid || undefined,
    "aria-describedby": describe ? describedBy : undefined,
  } as const;
}

/**
 * The `aria-*` for a field that owns its message outright.
 *
 * The username box on /settings has one sentence and it is always about that
 * box, so the box is described by it whatever went wrong — including a dropped
 * connection, where "couldn't save that" is exactly what someone tabbing back
 * in needs to hear. Only the stronger claim, that the value itself is bad,
 * waits for `invalid` to name the field.
 */
export function soleFieldError(msg: FieldMsg | null | undefined, id: string, describedBy: string) {
  return attrs(!!msg, msg?.type === "error" && named(msg).includes(id), describedBy);
}

/**
 * The `aria-*` for one field of several that share a message.
 *
 * The change-password form has three boxes and one sentence, so here the
 * sentence is only attached to the box it names. Describing all three with
 * "your passwords don't match" would put it on the current-password box too,
 * which is the confusion this is meant to end rather than spread. A message
 * that names no box — the request never arrived — is left to the live region
 * that already announced it.
 */
export function groupFieldError(msg: FieldMsg | null | undefined, id: string, describedBy: string) {
  const mine = named(msg).includes(id);
  return attrs(mine, mine && msg?.type === "error", describedBy);
}
