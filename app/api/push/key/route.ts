import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-api";
import { vapidKeys } from "@/lib/push-keys";

/**
 * The VAPID public key the browser needs to subscribe with.
 *
 * Node runtime, not edge: lib/push-keys.ts derives the pair with
 * `crypto.createECDH`, which the edge runtime does not have.
 *
 * `{ key: null }` with a 200 is a real answer, not an error — it means this
 * deployment has no key pair (no `VAPID_*` and no `CRON_SECRET`), so the client
 * hides the reminder offer instead of subscribing against nothing. A 503 here
 * would make the completion screen look broken over a feature the student was
 * never shown.
 *
 * Behind `requireAuth` even though the key is public information. Only a signed
 * in student is ever offered push, and keeping it authenticated means the
 * route needs no entry in the PUBLIC table of tests/route-auth.test.ts —
 * that table is a list of doors that face the internet, and this is not one.
 *
 * `no-store` because the answer changes the moment the owner sets `VAPID_*`,
 * and a cached old key would have clients subscribing to a pair the server has
 * stopped signing with.
 */

export const runtime = "nodejs";

export async function GET(req: Request) {
  const { errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;

  const keys = vapidKeys();
  return NextResponse.json(
    { key: keys?.publicKey ?? null },
    { headers: { "Cache-Control": "no-store" } },
  );
}
