import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-api";
import { adminClient } from "@/lib/supabase-admin";
import { allowedPushEndpoint, MAX_ENDPOINT_CHARS, normalizeTimeZone } from "@/lib/push-endpoint";
import { saveSub, type PushSub } from "@/lib/push-store";

/**
 * A student turning reminders on.
 *
 * Node runtime: the store writes through the service-role client and the key
 * derivation next door needs `node:crypto`.
 *
 * The interesting validation is the endpoint allowlist in lib/push-endpoint.ts.
 * Everything else here is ordinary size checking; that one is a security
 * boundary, because whatever URL this route stores is a URL the nightly cron
 * will POST an encrypted payload to, from inside our own infrastructure. An
 * unchecked endpoint is a server-side request forgery with a scheduler behind
 * it, and the attacker supplies it through an authenticated route any account
 * can reach.
 *
 * No new error codes. A malformed body is `bad_request` and a store that will
 * not write is `server_error`, both of which the client already translates.
 */

export const runtime = "nodejs";

/**
 * Characters, not bytes — the count `text.length` actually produces.
 *
 * Named for what it measures on purpose: a constant called BYTES compared
 * against a string's length is wrong by up to a factor of three in the
 * direction that accepts, and nothing in the sentence it raises would say so.
 * The real subscription is ~600 characters of base64url and URL, so this is
 * comfortably above it and far below a parse worth worrying about either way.
 */
const MAX_BODY_CHARS = 4_000;

const BAD = (message: string) =>
  NextResponse.json({ error: message, code: "bad_request" }, { status: 400 });

const UNAVAILABLE = () =>
  NextResponse.json(
    { error: "Reminders are unavailable right now", code: "server_error" },
    { status: 503 },
  );

/** base64url, with padding tolerated — browsers differ on whether they emit it. */
const B64URL = /^[A-Za-z0-9_-]+={0,2}$/;

async function readBody(req: Request): Promise<Record<string, unknown> | null> {
  const text = await req.text();
  if (!text || text.length > MAX_BODY_CHARS) return null;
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
  if (!body) return BAD("Couldn't read that subscription");

  const endpoint = typeof body.endpoint === "string" ? body.endpoint.trim() : "";
  if (!endpoint || endpoint.length > MAX_ENDPOINT_CHARS || !allowedPushEndpoint(endpoint)) {
    return BAD("That isn't a push endpoint we can send to");
  }

  const keys = (body.keys ?? {}) as Record<string, unknown>;
  const p256dh = typeof keys.p256dh === "string" ? keys.p256dh : "";
  const auth = typeof keys.auth === "string" ? keys.auth : "";
  if (!p256dh || p256dh.length > 200 || !B64URL.test(p256dh)) return BAD("Missing encryption key");
  if (!auth || auth.length > 50 || !B64URL.test(auth)) return BAD("Missing encryption key");

  const sub: PushSub = {
    endpoint,
    p256dh,
    auth,
    // A zone we cannot parse is stored as null rather than refused: the
    // subscription is still perfectly deliverable, we just send it on the
    // run's own schedule instead of the student's evening.
    tz: normalizeTimeZone(body.tz),
    at: new Date().toISOString(),
  };

  const admin = adminClient("push-subscribe");
  if (!admin) return UNAVAILABLE();
  const saved = await saveSub(admin, user.id, sub);
  if (!saved) return UNAVAILABLE();

  return new Response(null, { status: 204 });
}
