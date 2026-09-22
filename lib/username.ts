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

/** `name` with `digits` on the end, still no longer than a username may be. */
export function withDigits(name: string, digits: number): string {
  const suffix = String(Math.floor(Math.random() * 9 * 10 ** (digits - 1)) + 10 ** (digits - 1));
  return `${name.slice(0, USERNAME_MAX - suffix.length)}${suffix}`;
}

/**
 * The local part of an address, in the shape a username has to be in — or
 * nothing, when nothing in the address names anybody.
 *
 * Everything after a plus is the address's tag, not the person; the dots are
 * what Gmail ignores and what the charset refuses, along with anything else
 * that isn't a letter, a digit or an underscore. Cut to the maximum rather
 * than refused for it, because a long address still names its owner.
 *
 * And padded rather than refused for the opposite. `jw@`, `mk@`, `ty@` — two
 * initials is an ordinary address and a common one, and the stem it leaves is
 * under USERNAME_MIN, so this used to hand back null and that student got the
 * empty box this whole function exists to avoid. Too short is not "the address
 * names nobody"; it is a name with room after it, which is what `withDigits`
 * is already for one line up. Two digits at least, so the result reads like a
 * name somebody picked rather than a serial number, and so the padded stem has
 * the same shape as the two collision candidates built from it.
 *
 * Null is kept for the case it was written for: a local part with no letter,
 * digit or underscore anywhere in it. Digits alone are not a name — they are a
 * number this screen made up — and suggesting one is worse than asking.
 */
export function usernameFromEmail(email: string | null | undefined): string | null {
  const stem = normalizeUsername((email?.split("@")[0] ?? "").split("+")[0])
    .replace(/[^a-z0-9_]/g, "")
    .slice(0, USERNAME_MAX);
  if (!stem) return null;
  const name = stem.length < USERNAME_MIN ? withDigits(stem, Math.max(2, USERNAME_MIN - stem.length)) : stem;
  return checkUsername(name).error ? null : name;
}
