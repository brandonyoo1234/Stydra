import type { SupabaseClient } from "@supabase/supabase-js";
import { saveProfile } from "./profile";
import { SITE_ORIGIN } from "./public-pages";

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
 */
export type UnsubPage = { status: number; title: string; body: string };

/** The token didn't verify. Nothing was read and nothing was written. */
export const INVALID_LINK: UnsubPage = {
  status: 400,
  title: "Invalid link",
  body: "This unsubscribe link is invalid or expired.",
};

/**
 * No service credentials, so the write was never attempted. 503 rather than
 * 500: this is a deployment that isn't configured, not a request that failed,
 * and a client that retries later may well find it working.
 */
export const UNAVAILABLE: UnsubPage = {
  status: 503,
  title: "Unavailable",
  body: "Reminders aren't configured right now. Try again in a few minutes.",
};

/** The write was attempted and did not take. */
export const SAVE_FAILED: UnsubPage = {
  status: 500,
  title: "Something went wrong",
  body: "Couldn't update your preferences. Try again later.",
};

/** The only page a POST may answer 2xx with. */
export const TURNED_OFF: UnsubPage = {
  status: 200,
  title: "Reminders off",
  body: "You won't get study reminder emails anymore.",
};

/** GET asks; this is the asking. Nothing has changed by the time it renders. */
export const CONFIRM: UnsubPage = {
  status: 200,
  title: "Turn off study reminders?",
  body: "You'll stop getting emails about cards that are due. You can turn them back on any time in Settings.",
};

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
 * `confirmToken` is only ever a token the caller just minted itself, never the
 * request's — nothing from the URL is reflected into the markup. It is escaped
 * anyway, along with the copy, because "the only caller passes something safe"
 * is a property of today's callers.
 */
export function renderUnsubPage(page: UnsubPage, confirmToken?: string): Response {
  const form = confirmToken
    ? `<form method="post" action="/api/reminders/unsubscribe?token=${escape(confirmToken)}" style="margin-top:20px">
         <button type="submit" style="background:#10B981;color:#04120c;border:0;font:inherit;font-weight:700;font-size:15px;padding:13px 28px;border-radius:9999px;cursor:pointer">Turn off reminders</button>
       </form>`
    : "";
  return new Response(
    `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${escape(page.title)}</title></head>
    <body style="margin:0;background:#0a0a0a;color:#fff;font-family:-apple-system,Segoe UI,Roboto,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center">
      <div style="text-align:center;padding:24px;max-width:360px">
        <div style="font-size:20px;font-weight:700;margin-bottom:8px">${escape(page.title)}</div>
        <div style="color:#a1a1aa;font-size:15px;line-height:1.5">${escape(page.body)}</div>
        ${form}
        <a href="${SITE_ORIGIN}" style="display:inline-block;margin-top:20px;color:#10B981;text-decoration:none;font-weight:600">Back to Stydra →</a>
      </div>
    </body></html>`,
    {
      status: page.status,
      headers: { "content-type": "text/html; charset=utf-8", "x-robots-tag": "noindex" },
    }
  );
}
