import { createECDH, hkdfSync } from "crypto";

import { SITE_ORIGIN } from "./public-pages";

/**
 * The VAPID identity this app pushes under — server-only.
 *
 * Web push needs a stable P-256 key pair. The browser is handed the public
 * half at subscribe time and bakes it into the subscription; the private half
 * signs the JWT every send carries. The pair therefore has to be the same on
 * every deploy, for the life of every subscription: rotate it and every
 * subscription already stored stops being deliverable, silently, because the
 * push service refuses a token signed by a key the subscription was not
 * created with.
 *
 * Environment variables would be the obvious home, and they are honoured
 * first. But this wave cannot set one — the owner is away and env vars are
 * theirs alone — and a return channel that ships switched off until somebody
 * pastes two keys is a return channel that does not exist. So with none set,
 * the pair is *derived* from `CRON_SECRET`, which is already in production
 * because app/api/cron/reminders/route.ts refuses to run without it. Same
 * secret, same keys, every deploy; nothing to paste, and push works the day it
 * lands.
 *
 * `CRON_SECRET` and not `SUPABASE_SERVICE_ROLE_KEY`: a database master key is
 * not a key-derivation input, and the whole point of lib/reminders.ts dropping
 * it from the unsubscribe signing list was to stop that reuse spreading.
 *
 * The trade is written down in .claude/million/owner-items.md: setting
 * `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY` *after* students have subscribed
 * invalidates their subscriptions, so it is a set-once decision. The client
 * survives it — lib/push-client.ts re-subscribes when the served key stops
 * matching the one it stored — but only on a device that opens the app again.
 */
export type VapidKeys = {
  /** base64url, 65 bytes uncompressed (0x04 ‖ X ‖ Y) — what the browser is given. */
  publicKey: string;
  /** base64url, the 32-byte scalar. */
  privateKey: string;
  /** `mailto:` or an https origin. Push services reject a token without one. */
  subject: string;
};

/** HKDF info strings, so a future change of scheme can coexist with this one. */
const SALT = "stydra/vapid";
const INFO = "stydra/vapid/v1#";

/**
 * A P-256 private scalar from a secret, and the public point that goes with it.
 *
 * Not every 32-byte string is a valid scalar: it has to be in [1, n-1], and
 * `setPrivateKey` is what says so — it throws on anything outside. The odds of
 * a miss are about 2^-32, so the counter almost never turns, but "almost
 * never" on a value derived once per deployment is exactly the kind of number
 * that eventually happens to somebody and takes push down for that one
 * environment with an unhandled throw at import time.
 */
function derive(secret: string): { publicKey: Buffer; privateKey: Buffer } | null {
  for (let n = 0; n < 8; n++) {
    const scalar = Buffer.from(hkdfSync("sha256", secret, SALT, `${INFO}${n}`, 32));
    try {
      const ecdh = createECDH("prime256v1");
      ecdh.setPrivateKey(scalar);
      return { publicKey: ecdh.getPublicKey(), privateKey: scalar };
    } catch {
      /* not a valid scalar — next counter */
    }
  }
  return null;
}

/**
 * Where a push service can reach a human about this sender.
 *
 * Push services require it and some of them check the shape. The site's own
 * origin is a valid `aud`-free subject and needs nobody to set anything.
 */
function vapidSubject(): string {
  const set = process.env.VAPID_SUBJECT?.trim();
  return set && /^(mailto:|https:\/\/)/.test(set) ? set : SITE_ORIGIN;
}

/** Computed once per warm function — the derivation is cheap but not free. */
let memo: VapidKeys | null | undefined;

/**
 * The key pair, or null when this deployment cannot push at all.
 *
 * Null is a real answer and every caller has to have one: /api/push/key
 * reports it as `{ key: null }` so the browser hides the offer rather than
 * subscribing against nothing, and the cron's send half does no work.
 */
export function vapidKeys(): VapidKeys | null {
  if (memo !== undefined) return memo;
  memo = computeKeys();
  return memo;
}

function computeKeys(): VapidKeys | null {
  const subject = vapidSubject();
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  // Both or neither. One of the two set is a half-configured deploy whose
  // subscriptions would be signed by a key nobody holds, and falling back to
  // the derived pair there would quietly ignore what somebody typed.
  if (publicKey && privateKey) return { publicKey, privateKey, subject };
  if (publicKey || privateKey) {
    console.error("[push] VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY must both be set; push is off");
    return null;
  }

  const secret = process.env.CRON_SECRET;
  if (!secret) return null;
  const pair = derive(secret);
  if (!pair) {
    console.error("[push] could not derive a VAPID key pair from CRON_SECRET; push is off");
    return null;
  }
  return {
    publicKey: pair.publicKey.toString("base64url"),
    privateKey: pair.privateKey.toString("base64url"),
    subject,
  };
}

/** Test seam: the memo is per-process, and a test changes the environment. */
export function resetVapidKeys(): void {
  memo = undefined;
}
