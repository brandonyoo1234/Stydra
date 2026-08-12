import { adminClient } from "@/lib/supabase-admin";
import { makeUnsubToken, verifyUnsubToken } from "@/lib/reminders";
import { CONFIRM, INVALID_LINK, renderUnsubPage, unsubscribe } from "@/lib/unsub";
import { DEFAULT_LOCALE, LANG_PARAM, localeFromParam, type Locale } from "@/lib/i18n";

/**
 * Unsubscribe from reminder emails (link in every email footer).
 * Sets profiles.reminders_enabled = false for the signed user id in the token.
 *
 * The state change is on POST, not GET, for two reasons:
 *
 *   1. Link scanners fetch every URL in an inbound email. Corporate mail
 *      security, link previews and prefetchers all issue GETs, so a GET that
 *      unsubscribed turned reminders off for people who never clicked — and
 *      the reminder loop is what brings students back.
 *   2. Gmail and Yahoo require bulk senders to support one-click unsubscribe
 *      (RFC 8058), which is a POST. Supporting it properly is part of what
 *      keeps these emails out of spam, and an email in spam nudges nobody.
 *
 * So GET asks and POST acts. RFC 8058 clients POST straight here with the
 * token still in the query string, without ever rendering the page — which is
 * why what each outcome answers *with* lives in lib/unsub.ts and is checked.
 * To that caller the status line is the whole reply, and every branch of this
 * route used to answer 200.
 */

export const dynamic = "force-dynamic";

/**
 * Which language to answer in.
 *
 * From the query string, because that is the only thing this route is given.
 * There is no session here — the whole point of the link is that it works from
 * an inbox — and reading `profiles.language` would mean a database round trip
 * on every GET, including the ones from link scanners that never render.
 *
 * `unsubPath` is what puts it there, from the locale the email was written in,
 * so the page continues the language of the message it came from. An old link
 * with no `lang`, or one with a value that names no locale, falls back to
 * English: the same page these all rendered before, rather than a failure.
 */
function localeOf(req: Request): Locale {
  return localeFromParam(new URL(req.url).searchParams.get(LANG_PARAM)) ?? DEFAULT_LOCALE;
}

/** Asks. A fetch of this URL must not change anything. */
export async function GET(req: Request) {
  const locale = localeOf(req);
  const userId = verifyUnsubToken(new URL(req.url).searchParams.get("token") || "");
  if (!userId) return renderUnsubPage(INVALID_LINK, locale);
  // The form posts back to a URL carrying the same `lang`, so the page that
  // reports what happened is in the language of the page that asked.
  return renderUnsubPage(CONFIRM, locale, makeUnsubToken(userId));
}

/** Acts. Reached from the form above, or directly by a one-click client. */
export async function POST(req: Request) {
  // The query string is where RFC 8058 clients leave the token, and the
  // confirmation form posts to that same URL — so one place to read it covers
  // both callers.
  const userId = verifyUnsubToken(new URL(req.url).searchParams.get("token") || "");
  // The client is built inside `unsubscribe`, behind the token check, so an
  // unverified request never reads the service credentials at all.
  return renderUnsubPage(await unsubscribe(userId, () => adminClient("unsubscribe")), localeOf(req));
}
