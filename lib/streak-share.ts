import { DEFAULT_LOCALE, urlWithLangParam, type Locale } from "@/lib/i18n/config";

/**
 * Where a streak milestone's Share link lands, and the two tags that say it was one.
 *
 * The milestone dialog (3, 7, 14, 30… days) is the proudest moment the app has
 * for its most engaged students, and it used to end on a single button that
 * only closed it. The other success moments — a quiz result, the /try demo, a
 * pack — all offer a share; this one is once per milestone, so asking there is
 * not the nag that SharePromptCard keeps off every session-complete screen.
 *
 * Like `friendInviteUrl`, the link is /try, which builds a pack with no
 * account, tagged `utm_source=streak&utm_medium=share` so `firstTouch` in
 * lib/attribution.ts counts the arrivals and the sign-ups without a new funnel
 * event or column. Nothing about the sharer rides along — no username, no
 * streak count in the URL: a forwarded link says nothing about who sent it.
 *
 * The language does ride along when it is not the default, because the text
 * beside the link is in the sharer's language and a classmate opening it in a
 * chat app's webview would otherwise get /try in whatever the phone guesses.
 */
/**
 * The student closed the share sheet: an answer, not a failure, and no reason
 * to fall through to the clipboard and announce a copy nobody asked for.
 *
 * Here rather than inline in the dialog because app/dashboard/page.tsx imports
 * the level ladder, and tests/gamification.test.ts keeps every such file from
 * reading a `name` off anything — an `e.name` there is a false alarm the guard
 * is right not to exempt.
 */
export function isShareCancel(e: unknown): boolean {
  return e instanceof DOMException && e.name === "AbortError";
}

export function streakShareUrl(origin: string, locale: Locale): string {
  const url = `${origin}/try?utm_source=streak&utm_medium=share`;
  return locale === DEFAULT_LOCALE ? url : urlWithLangParam(url, locale);
}
