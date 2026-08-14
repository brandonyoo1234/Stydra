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
 *
 * What it holds is the second half of the job, and `text` got it wrong.
 * `text: t("settings.usernameTaken")` reads like the obvious thing to write —
 * this file used to describe the field as "already translated" — but the
 * string it stores was chosen in whichever language happened to be loaded at
 * the moment the save failed, and it never changes again. /settings is where a
 * student picks their language, so the sentence sat a few centimetres under a
 * control saying the app was now in a different one; and the locale settles in
 * two stages anyway (the browser's guess, then `profiles.language`), so even a
 * screen with no switcher on it can redraw around a message and leave it
 * behind. `KeyedFieldMsg` below keeps the key instead, so the sentence is
 * produced by the render that shows it, in the language that render is in.
 */
export type FieldMsg = {
  /** Whether the save worked. Drives the colour and the live-region role. */
  type: "success" | "error";
  /**
   * The finished sentence, in the language of the moment it was built.
   *
   * The retired half of this pair — /auth and /reset-password are the last two
   * screens holding it, and they are being moved over separately. Reach for
   * `KeyedFieldMsg` for anything else; tests/frozen-sentence.test.ts pins the
   * holders of this one so the list can only get shorter.
   */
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

/**
 * A sentence a screen is keeping, named rather than spelled out.
 *
 * A key and its holes survive a language change; a sentence does not. The
 * screen renders it with its own `t` at the point it goes on the page, which
 * is the only place that knows what language the page is in by then.
 *
 * On its own for the messages that belong to no box in particular — the avatar
 * picker's refusals, the reminders switch failing to save. Those were the
 * quiet half of the same defect: a `useState<string | null>` reads as ordinary
 * screen state rather than as a message, so it kept a finished sentence long
 * after the shapes around it had stopped.
 */
export type KeyedMsg = {
  /** The i18n key for the sentence — not the sentence. */
  key: string;
  /** What that key interpolates, when it interpolates anything. */
  vars?: Record<string, string | number>;
};

/** The same, when it is also a verdict on a field. */
export type KeyedFieldMsg = KeyedMsg & {
  /** Whether the save worked. Drives the colour and the live-region role. */
  type: "success" | "error";
  /** As above: the `id` of the input this is a verdict on. */
  invalid?: string | readonly string[];
};

/**
 * What the `aria-*` helpers below actually read.
 *
 * They care which box was refused and whether the news was good, and neither
 * of those depends on where the words come from — so both shapes go through
 * one implementation while the second one is being retired.
 */
type FieldVerdict = Pick<FieldMsg, "type" | "invalid">;

/** `invalid` as a list, so the two shapes are handled in one place. */
function named(msg: FieldVerdict | null | undefined): readonly string[] {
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
export function soleFieldError(msg: FieldVerdict | null | undefined, id: string, describedBy: string) {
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
export function groupFieldError(msg: FieldVerdict | null | undefined, id: string, describedBy: string) {
  const mine = named(msg).includes(id);
  return attrs(mine, mine && msg?.type === "error", describedBy);
}
