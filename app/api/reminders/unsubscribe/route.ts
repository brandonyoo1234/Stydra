import { adminClient } from "@/lib/supabase-admin";
import { saveProfile } from "@/lib/profile";
import { makeUnsubToken, verifyUnsubToken } from "@/lib/reminders";
import { SITE_ORIGIN } from "@/lib/public-pages";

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
 * token still in the query string, without ever rendering the page.
 */

export const dynamic = "force-dynamic";

function page(title: string, body: string, confirmToken?: string): Response {
  // Only ever a token this route just minted itself, never the request's — so
  // nothing from the URL is reflected into the markup.
  const form = confirmToken
    ? `<form method="post" action="/api/reminders/unsubscribe?token=${confirmToken}" style="margin-top:20px">
         <button type="submit" style="background:#10B981;color:#04120c;border:0;font:inherit;font-weight:700;font-size:15px;padding:13px 28px;border-radius:9999px;cursor:pointer">Turn off reminders</button>
       </form>`
    : "";
  return new Response(
    `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title></head>
    <body style="margin:0;background:#0a0a0a;color:#fff;font-family:-apple-system,Segoe UI,Roboto,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center">
      <div style="text-align:center;padding:24px;max-width:360px">
        <div style="font-size:20px;font-weight:700;margin-bottom:8px">${title}</div>
        <div style="color:#a1a1aa;font-size:15px;line-height:1.5">${body}</div>
        ${form}
        <a href="${SITE_ORIGIN}" style="display:inline-block;margin-top:20px;color:#10B981;text-decoration:none;font-weight:600">Back to Stydra →</a>
      </div>
    </body></html>`,
    { headers: { "content-type": "text/html; charset=utf-8", "x-robots-tag": "noindex" } }
  );
}

const invalid = () => page("Invalid link", "This unsubscribe link is invalid or expired.");

/** Asks. A fetch of this URL must not change anything. */
export async function GET(req: Request) {
  const userId = verifyUnsubToken(new URL(req.url).searchParams.get("token") || "");
  if (!userId) return invalid();
  return page(
    "Turn off study reminders?",
    "You'll stop getting emails about cards that are due. You can turn them back on any time in Settings.",
    makeUnsubToken(userId)
  );
}

/** Acts. Reached from the form above, or directly by a one-click client. */
export async function POST(req: Request) {
  // The query string is where RFC 8058 clients leave the token, and the
  // confirmation form posts to that same URL — so one place to read it covers
  // both callers.
  const userId = verifyUnsubToken(new URL(req.url).searchParams.get("token") || "");
  if (!userId) return invalid();

  const admin = adminClient("unsubscribe");
  if (!admin) return page("Unavailable", "Reminders aren't configured right now.");

  // saveProfile, not a bare update, for the same reason the reminder cron uses
  // it: an UPDATE matching no rows is not an error. A user who was emailed
  // before ever opening settings has no profile row, so the bare update wrote
  // nothing, returned success, and this page said "Reminders off" while the
  // next send went out exactly as before. Unsubscribing has to actually take.
  const { error } = await saveProfile(admin, userId, { reminders_enabled: false });
  if (error) {
    console.error(`[unsubscribe] failed for ${userId}: ${error.message}`);
    return page("Something went wrong", "Couldn't update your preferences. Try again later.");
  }

  return page("Reminders off", "You won't get study reminder emails anymore.");
}
