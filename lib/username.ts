/**
 * What a username may be.
 *
 * The same three rules were written out twice — once in /onboarding and once in
 * /settings — as a ladder of `if` statements, each with its own copy of the
 * numbers. Two copies of one rule is one copy too many: the day someone raises
 * the cap to 24, the other screen keeps rejecting at 20 and the student is told
 * a name is too long by one screen and accepted by the other. The two had
 * already drifted in a smaller way: only /onboarding's input carried
 * `maxLength`, and only /onboarding said anything at all when the field was
 * blank — /settings' Save button ran, matched `if (!name) return;`, and did
 * nothing, with no message.
 *
 * `checkUsername` normalises and validates in one call, and hands back the
 * string it validated. Both screens used to check availability against the raw
 * input and then save the trimmed one, so "brandon " passed a check that
 * "brandon" would have failed and then collided on the unique index. Both were
 * fixed by hand; returning the name makes the mistake unavailable.
 *
 * The error is a key *suffix*, not a message and not a full path: /onboarding
 * and /settings word these differently and keep them in their own namespaces,
 * so each screen prefixes its own. `tests/username.test.ts` checks that every
 * suffix resolves in both namespaces in all nine languages, which is the part
 * that would otherwise break silently.
 */

/** Shortest name the app accepts. */
export const USERNAME_MIN = 3;

/** Longest — also the `maxLength` both inputs carry. */
export const USERNAME_MAX = 20;

/**
 * Lower case only, because `checkUsername` lower-cases before testing.
 *
 * `isUsernameTaken` looks the name up with `.eq()`, which is case sensitive, so
 * a stored "Brandon" and a typed "brandon" are two different people to the
 * database and one person to everyone else. Folding the case at the door means
 * the availability check and the unique index agree.
 */
const USERNAME_PATTERN = /^[a-z0-9_]+$/;

/** Dictionary key suffix, valid in both the `onboarding` and `settings` namespaces. */
export type UsernameError =
  | "enterUsername"
  | "usernameMin"
  | "usernameMax"
  | "usernameCharset";

/** Every suffix `checkUsername` can return, for the test that resolves them all. */
export const USERNAME_ERRORS: readonly UsernameError[] = [
  "enterUsername",
  "usernameMin",
  "usernameMax",
  "usernameCharset",
];

/** The form of a name that gets stored and compared: trimmed, lower case. */
export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

/**
 * The normalised name, and what's wrong with it if anything.
 *
 * `error` is null exactly when `name` is safe to save. Callers save `name` —
 * never the string they passed in.
 */
export function checkUsername(raw: string): { name: string; error: UsernameError | null } {
  const name = normalizeUsername(raw);
  if (!name) return { name, error: "enterUsername" };
  if (name.length < USERNAME_MIN) return { name, error: "usernameMin" };
  if (name.length > USERNAME_MAX) return { name, error: "usernameMax" };
  if (!USERNAME_PATTERN.test(name)) return { name, error: "usernameCharset" };
  return { name, error: null };
}
