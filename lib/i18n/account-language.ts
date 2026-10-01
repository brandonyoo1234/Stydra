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
 * `href` with `?lang=` set to the language the reader asked for — or untouched
 * when nobody has said.
 *
 * `wanted` is the provider's (app/language-provider.tsx), and it is not
 * `locale`. `locale` is what the page may claim to be showing: the English
 * placeholder until the first dictionary lands, and English for good when a
 * Sinhala reader's chunk fails. This used to take that, gated on `ready`, and
 * `ready` goes true on a failed chunk as readily as on a loaded one — so the
 * link went out as `lang=en`, which wins over everything on the far side and
 * is written into that browser's storage over the `si` it held.
 *
 * Null is before the provider has looked, or a browser that names no
 * language. A bare link is then the honest one: the far side falls back to its
 * own storage and its own browser, which is all it had before this existed.
 */
export function withReadersLanguage(href: string, wanted: Locale | null): string {
  return wanted ? urlWithLangParam(href, wanted) : href;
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
