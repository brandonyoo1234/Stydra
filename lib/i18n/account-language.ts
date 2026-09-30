/**
 * The language an account signed up in, carried to the device it is opened on
 * next.
 *
 * Paid traffic signs up in Sinhala, Hindi, Korean — inside an Instagram
 * webview, more often than not — and then opens the confirmation email in the
 * Gmail app, which hands the link to Chrome. That browser has never seen this
 * person: its localStorage holds no language and `navigator.language` is the
 * phone's, which for most of them is English. So the one screen that follows
 * a signup made entirely in Sinhala used to arrive in English, and the
 * provider then wrote that English into `profiles.language` for good — the
 * column the retention mail in app/api/cron/reminders/route.ts reads.
 *
 * Two things carry the language across that hop, and they live here:
 *
 *  - `withReadersLanguage` puts `?lang=` on the links Supabase emails, so the
 *    head script paints the page in the right language before anything loads.
 *  - `languageForEmptyProfile` is what the provider settles on when the
 *    profile row has no language yet, which is where the signup's own record
 *    (user metadata, written by app/auth/page.tsx) finally gets read.
 *
 * Plain functions, no React and no storage access, so the precedence is
 * checkable without a browser: tests/language-unset.test.ts.
 */
import { isLocale, urlWithLangParam, type Locale } from "./config";

/**
 * `href` with `?lang=` set to the language the reader is looking at — or
 * untouched while that is not known yet.
 *
 * `ready` is the provider's: until the first dictionary has loaded, `locale`
 * is the English placeholder whatever the reader is actually reading, and the
 * /auth form can be submitted in that window (the early-submit replay in
 * lib/auth-prepaint.ts exists for exactly that). Stamping `lang=en` onto a
 * Sinhala reader's confirmation link would be worse than no parameter: it wins
 * over everything on the far side and is written into that browser's storage.
 * A bare link is only as wrong as it was before this existed.
 */
export function withReadersLanguage(href: string, locale: Locale, ready: boolean): string {
  return ready ? urlWithLangParam(href, locale) : href;
}

/**
 * The language to use — and to write down — for a signed-in account whose
 * `profiles.language` is still empty.
 *
 * Most trustworthy first, the same order the head script and the provider use
 * everywhere else, with the signup slotted in above the one guess:
 *
 *  1. `asked` — `?lang=` on this address. A link that names a language is an
 *     explicit choice for this visit.
 *  2. `stored` — this device's own localStorage. A pick from the menu or a
 *     `?lang=` link followed here earlier; the later word from the same person.
 *  3. `signedUpIn` — `user_metadata.language`, written at signup. The one
 *     store that survives the jump to a device where 1 and 2 are empty.
 *  4. `reading` — what the page settled on from the browser's language, which
 *     is a guess about the phone, not about the person.
 *
 * `signedUpIn` is `unknown` because user metadata is whatever the account was
 * made with: a Google signup has none of ours, and an old one may hold a
 * locale that has since been dropped.
 */
export function languageForEmptyProfile(evidence: {
  asked: Locale | null;
  stored: Locale | null;
  signedUpIn: unknown;
  reading: Locale;
}): Locale {
  if (evidence.asked) return evidence.asked;
  if (evidence.stored) return evidence.stored;
  if (typeof evidence.signedUpIn === "string" && isLocale(evidence.signedUpIn)) return evidence.signedUpIn;
  return evidence.reading;
}
