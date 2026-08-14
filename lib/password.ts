/**
 * The shortest password Supabase will accept.
 *
 * Three screens set a password — /settings for someone who knows their old
 * one, /reset-password for someone who doesn't, and /auth, which creates the
 * first password every account ever has — and all three have to reject a short
 * one before spending a round-trip on it, because the server's refusal comes
 * back as developer English about guessability rather than about length.
 *
 * The number also appears written out in `settings.passwordMin` in all ten
 * dictionaries ("at least 6 characters"). Raising it here means rewriting
 * those ten sentences too; tests/password-min-stated.test.ts checks every one
 * of them still names this number, so the two can't drift silently.
 *
 * This is Supabase's own default. Raising the project's minimum in the
 * dashboard without raising it here doesn't let a weak password through — it
 * just means the student finds out from the server instead of from the field.
 */
export const MIN_PASSWORD = 6;
