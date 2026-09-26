import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-api";
import { adminClient } from "@/lib/supabase-admin";
import { enforceRateLimit, refundRateLimit } from "@/lib/rate-limit";
import { handoffDay, handoffNext, handoffUrl, HANDOFF_DEFAULT_NEXT } from "@/lib/handoff";

/**
 * POST /api/handoff: a one-time sign-in link for the caller's own account,
 * so the "Open in Chrome/Safari" press in an app's in-app browser lands them in
 * their real browser still signed in. The whole flow is described in
 * lib/handoff.ts.
 *
 * Bearer only. The account is the one `requireAuth` verified, and nothing in
 * the body can name another: the body carries where to go next and the review
 * day, and the email the token is minted for is the verified user's, read back
 * from GoTrue by `requireAuth`. The answer is checked against that user too.
 *
 * Three things `auth.admin.generateLink({ type: "magiclink" })` does that this
 * route depends on, read from the installed @supabase/auth-js (GoTrueAdminApi
 * `generateLink` → POST /admin/generate_link) and GoTrue's admin handler:
 *
 *  - **The verify type is `email`.** The token in `properties.hashed_token` is
 *    redeemed with `verifyOtp({ token_hash, type: "email" })` on /continue.
 *    auth-js marks `"magiclink"` as a deprecated EmailOtpType; `"email"` is
 *    the one that matches both a confirmation and a recovery token.
 *  - **It sends no mail.** The admin endpoint returns the link and its parts to
 *    the caller and nothing else; delivery is ours to do, and here the only
 *    delivery is this response to the account's own bearer.
 *  - **It overwrites outstanding tokens.** For an existing, confirmed user the
 *    magic link is stored as the user's recovery token: `recovery_token` and
 *    `recovery_sent_at` are replaced, so a password-reset link sent earlier
 *    stops working. For an unconfirmed user it replaces the confirmation token
 *    the same way. That is why this is rate-limited per account (LIMITS.handoff)
 *    rather than left open to a script with a valid session.
 *
 * Never logged: the token, the link, the email. A failure logs GoTrue's status
 * and error name only.
 */
export const runtime = "nodejs";

const MAX_BODY_CHARS = 2_000;

const BAD = (message: string) =>
  NextResponse.json({ error: message, code: "bad_request" }, { status: 400 });

const UNAVAILABLE = () =>
  NextResponse.json(
    { error: "Couldn't make a sign-in link right now", code: "server_error" },
    { status: 503 },
  );

/** The answer carries a live sign-in link: never cached, never a Referer. */
const PRIVATE = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };

async function readBody(req: Request): Promise<Record<string, unknown> | null> {
  const text = await req.text();
  if (text.length > MAX_BODY_CHARS) return null;
  if (!text) return {};
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export async function POST(req: Request) {
  const { user, errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;

  const body = await readBody(req);
  if (!body) return BAD("Couldn't read that request");

  const next = body.next === undefined ? HANDOFF_DEFAULT_NEXT : handoffNext(body.next);
  if (!next) return BAD("That isn't a page on this site");

  const email = user.email;
  const admin = adminClient("handoff");
  if (!email || !admin) return UNAVAILABLE();

  const limited = await enforceRateLimit(req, user.id, "handoff");
  if (limited) return limited;

  try {
    const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
    const token = data?.properties?.hashed_token;
    if (error || !token || data.user?.id !== user.id) {
      console.error("[handoff] couldn't mint a link:", error?.name ?? "no token", error?.status ?? "");
      await refundRateLimit(user.id, "handoff");
      return UNAVAILABLE();
    }

    const url = handoffUrl(new URL(req.url).origin, { token, userId: user.id, next, day: handoffDay(body.day) });
    if (!url) {
      await refundRateLimit(user.id, "handoff");
      return UNAVAILABLE();
    }
    return NextResponse.json({ url }, { headers: PRIVATE });
  } catch (error) {
    console.error("[handoff] minting threw:", error instanceof Error ? error.name : typeof error);
    await refundRateLimit(user.id, "handoff");
    return UNAVAILABLE();
  }
}
