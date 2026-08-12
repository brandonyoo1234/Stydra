import type { SupabaseClient } from "@supabase/supabase-js";
import { saveProfile } from "./profile";
import { SITE_ORIGIN } from "./public-pages";
import { LANG_PARAM, loadDictionary, translate, type Locale } from "./i18n";

/**
 * What an unsubscribe request is answered with — and, more to the point, what
 * status it is answered with.
 *
 * The reminder email carries `List-Unsubscribe-Post: List-Unsubscribe=One-Click`
 * (see lib/reminders.ts), which is an invitation for Gmail and Yahoo to POST the
 * unsubscribe URL themselves, from their own servers, without ever opening a
 * browser. That caller never renders the page. The status line is the entire
 * message it receives, and it reports what it read back to the student as
 * "you've been unsubscribed".
 *
 * Every outcome here used to be 200 — the bad token, the missing service
 * credentials, and the write that failed. So a student pressed Unsubscribe in
 * Gmail, Gmail said it was done, and the emails kept coming. There is no second
 * try: the client has no reason to repeat a request it was told succeeded, and
 * Gmail stops offering the control once it has. What the student reaches for
 * next is the Spam button, which costs the sending domain for everyone.
 *
 * So each page states its own status, and the only 2xx a POST can produce is
 * the one where `reminders_enabled` is now false. The failures are split
 * between a retryable 503 (nothing was attempted — the deployment is missing
 * credentials) and a 500 (the write was attempted and did not take), because
 * those are different things to a client that may try again.
 *
 * The human path is unaffected: a browser renders the body of a 4xx or a 5xx
 * exactly as it renders a 200, so the person who clicked the footer link still
 * reads a sentence rather than a status code.
 *
 * A page names its copy rather than holding it. Every sentence on this screen
 * used to be an English literal, in the one flow the product was most careful
 * to translate: lib/reminders.ts puts the whole email through the dictionaries
 * because it "is the message whose entire job is to bring someone back", and
 * then the link in its footer opened this. A Sinhala reader tapped
 * "සිහිකැඳවීම් අක්‍රිය කරන්න", read "Turn off study reminders?", pressed a
 * button they couldn't read, and got "Reminders off" back — which is the one
 * screen in the app where not understanding the answer means not knowing
 * whether the emails have stopped.
 */
export type UnsubPage = { status: number; titleKey: string; bodyKey: string };

/** The token didn't verify. Nothing was read and nothing was written. */
export const INVALID_LINK: UnsubPage = {
  status: 400,
  titleKey: "unsub.invalidTitle",
  bodyKey: "unsub.invalidBody",
};

/**
 * No service credentials, so the write was never attempted. 503 rather than
 * 500: this is a deployment that isn't configured, not a request that failed,
 * and a client that retries later may well find it working.
 */
export const UNAVAILABLE: UnsubPage = {
  status: 503,
  titleKey: "unsub.unavailableTitle",
  bodyKey: "unsub.unavailableBody",
};

/** The write was attempted and did not take. */
export const SAVE_FAILED: UnsubPage = {
  status: 500,
  titleKey: "unsub.failedTitle",
  bodyKey: "unsub.failedBody",
};

/** The only page a POST may answer 2xx with. */
export const TURNED_OFF: UnsubPage = {
  status: 200,
  titleKey: "unsub.offTitle",
  bodyKey: "unsub.offBody",
};

/** GET asks; this is the asking. Nothing has changed by the time it renders. */
export const CONFIRM: UnsubPage = {
  status: 200,
  titleKey: "unsub.confirmTitle",
  bodyKey: "unsub.confirmBody",
};

/** Every page this endpoint can answer with, for a test that wants all of them. */
export const UNSUB_PAGES: readonly UnsubPage[] = [
  INVALID_LINK,
  UNAVAILABLE,
  SAVE_FAILED,
  TURNED_OFF,
  CONFIRM,
];

/**
 * The unsubscribe link, as a path — the one place that knows it carries a
 * language.
 *
 * The URL was written out by hand in three places in lib/reminders.ts (the HTML
 * body, the plain-text body, and the `List-Unsubscribe` header) and a fourth
 * here, in the confirm form. Adding `&lang=` to three of four is the shape of
 * mistake this exists to make impossible: a student would then get a Sinhala
 * page from the footer link and an English one from Gmail's own button.
 *
 * A path rather than an absolute URL because the origin isn't agreed: this file
 * knows `SITE_ORIGIN` and lib/reminders.ts uses `NEXT_PUBLIC_APP_URL` when it's
 * set. Each caller prefixes its own.
 *
 * The locale rides in the query string rather than in the signed token so that
 * links already sitting in inboxes keep working — they simply arrive without a
 * `lang` and render in English, which is what they do today.
 */
export function unsubPath(token: string, locale: Locale): string {
  return `/api/reminders/unsubscribe?token=${encodeURIComponent(token)}&${LANG_PARAM}=${locale}`;
}

/** Just enough of `saveProfile` to be swapped for a failing one in a test. */
type Save = (
  client: SupabaseClient,
  userId: string,
  fields: Record<string, unknown>
) => Promise<{ error: { message: string } | null }>;

/**
 * Turn reminders off for a verified user id, and say what happened.
 *
 * `userId` is null when the token didn't verify — the caller has already asked,
 * and passing the answer in rather than the token keeps the one place that
 * knows how to read a token in lib/reminders.ts.
 *
 * `getAdmin` is a function rather than a client so that an unverified request
 * never causes service credentials to be read at all. It is also what lets a
 * test prove that: a bad token must not reach it.
 *
 * saveProfile, not a bare update, for the reason the reminder cron gives: an
 * UPDATE matching no rows is not an error. A student emailed before they ever
 * opened settings has no profile row, so a bare update wrote nothing, reported
 * success, and the next send went out exactly as before. Unsubscribing has to
 * actually take — which is the same sentence the status code is now telling the
 * truth about.
 */
export async function unsubscribe(
  userId: string | null,
  getAdmin: () => SupabaseClient | null,
  save: Save = saveProfile
): Promise<UnsubPage> {
  if (!userId) return INVALID_LINK;

  const admin = getAdmin();
  if (!admin) return UNAVAILABLE;

  const { error } = await save(admin, userId, { reminders_enabled: false });
  if (error) {
    console.error(`[unsubscribe] failed for ${userId}: ${error.message}`);
    return SAVE_FAILED;
  }
  return TURNED_OFF;
}

function escape(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

/**
 * The one-page site this endpoint is.
 *
 * `locale` is required and not defaulted, deliberately: a parameter with a
 * default is a parameter a call site can leave off, and leaving it off here is
 * exactly the bug — a page that renders in English for a reader who chose
 * something else, with nothing in the type to say so. There is one caller and
 * it has the locale in its hand.
 *
 * The dictionary is awaited before anything is translated. `translate` falls
 * back to English per key rather than waiting, so skipping the load is silent:
 * the page renders, in English, and nothing anywhere reports a failure.
 *
 * `confirmToken` is only ever a token the caller just minted itself, never the
 * request's — nothing from the URL is reflected into the markup. It is escaped
 * anyway, along with the copy, because "the only caller passes something safe"
 * is a property of today's callers.
 */
export async function renderUnsubPage(
  page: UnsubPage,
  locale: Locale,
  confirmToken?: string
): Promise<Response> {
  await loadDictionary(locale);
  const t = (key: string) => escape(translate(locale, key));
  const form = confirmToken
    ? `<form method="post" action="${escape(unsubPath(confirmToken, locale))}" style="margin-top:20px">
         <button type="submit" style="background:#10B981;color:#04120c;border:0;font:inherit;font-weight:700;font-size:15px;padding:13px 28px;border-radius:9999px;cursor:pointer">${t("email.unsubscribe")}</button>
       </form>`
    : "";
  return new Response(
    `<!doctype html><html lang="${locale}"><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${t(page.titleKey)}</title></head>
    <body style="margin:0;background:#0a0a0a;color:#fff;font-family:-apple-system,Segoe UI,Roboto,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center">
      <div style="text-align:center;padding:24px;max-width:360px">
        <div style="font-size:20px;font-weight:700;margin-bottom:8px">${t(page.titleKey)}</div>
        <div style="color:#a1a1aa;font-size:15px;line-height:1.5">${t(page.bodyKey)}</div>
        ${form}
        <a href="${SITE_ORIGIN}" style="display:inline-block;margin-top:20px;color:#10B981;text-decoration:none;font-weight:600">${t("unsub.back")}</a>
      </div>
    </body></html>`,
    {
      status: page.status,
      headers: { "content-type": "text/html; charset=utf-8", "x-robots-tag": "noindex" },
    }
  );
}
