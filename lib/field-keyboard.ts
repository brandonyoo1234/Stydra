/**
 * What a phone's keyboard should do with a field whose value is not prose.
 *
 * Nothing in this app carried `inputMode`, `autoCapitalize`, `autoCorrect` or
 * `enterKeyHint` — a grep for all four across app/, components/ and lib/
 * returned nothing at all. On a desktop that costs nothing, and this app is
 * mostly used on a phone, where the default software keyboard capitalises the
 * first letter of every field and autocorrects what follows.
 *
 * So the sign-in box offered "Brandon@gmail.com" to someone whose address is
 * lower case, the username fields offered a capital the app then folded away
 * or — on /profile, until it was fixed — stored, and a revealed password got
 * autocorrected while the student watched. None of these is a crash. All of
 * them are a student typing the right thing and being told it's wrong.
 *
 * The deliberate omission is prose. Notes, flashcard questions and answers,
 * pack titles, feedback — those are sentences, and the default behaviour is
 * correct for them. A field that spreads one of these is claiming its value is
 * not one, and `tests/keyboard-hints.test.ts` is where that claim is checked
 * against the list.
 */

/**
 * The value is not a sentence, but its capitalisation is nobody's business.
 *
 * The dashboard's pack search is the case this exists for: it matches against
 * titles like "Photosynthesis", the match folds case anyway, so a capital first
 * letter costs nothing — and autocorrect costs the whole screen, because it
 * rewrites "mitos" to "mitts" and the library goes empty with no way to tell
 * that from having no packs.
 *
 * `spellCheck` belongs with `autoCorrect` rather than beside it: a username, a
 * URL or a half-typed search term is not misspelled, and the red underline
 * under it is the browser saying otherwise on every screen it appears on.
 */
export const NOT_MISSPELLED = {
  autoCorrect: "off",
  spellCheck: false,
} as const;

/** The value is an identifier — an email, a username, a URL, a password. */
export const NOT_A_SENTENCE = {
  ...NOT_MISSPELLED,
  autoCapitalize: "none",
} as const;

/**
 * The confirmation box on /settings that deletes the account.
 *
 * It compares against the literal string "DELETE" — untranslated, on purpose,
 * because the word is the ritual rather than the instruction. A phone offers
 * "Delete", the comparison fails, and the button stays disabled with nothing
 * on screen explaining why: the student typed the word they were asked for.
 */
export const SHOUTED = {
  ...NOT_MISSPELLED,
  autoCapitalize: "characters",
} as const;
