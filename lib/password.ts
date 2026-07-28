/**
 * The shortest password Supabase will accept.
 *
 * Two screens set a password — /settings for someone who knows their old one,
 * /reset-password for someone who doesn't — and both have to reject a short
 * one before spending a round-trip on it, because the server's refusal comes
 * back as developer English.
 *
 * The number also appears written out in `settings.passwordMin` in all nine
 * dictionaries ("at least 6 characters"). Raising it here means rewriting
 * those nine sentences too; tests/password-reset.test.ts checks the English
 * one still names this number, so the two can't drift silently.
 *
 * This is Supabase's own default. Raising the project's minimum in the
 * dashboard without raising it here doesn't let a weak password through — it
 * just means the student finds out from the server instead of from the field.
 */
export const MIN_PASSWORD = 6;
