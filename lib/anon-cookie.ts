import { createHash, createHmac, randomUUID, timingSafeEqual } from "crypto";

/**
 * The demo cap's identity: an HttpOnly, signed cookie, and not an IP address.
 *
 * `anon_try_usage` counted one demo per hashed IP, which is correct on a
 * desktop and wrong on a phone. Mobile carriers put tens of thousands of
 * subscribers behind a handful of egress addresses, so on paid mobile traffic
 * the first click from a carrier gets the demo and every one after it is told
 * it has already used a pack it has never seen. That is the most expensive
 * sentence in this funnel: a click we paid for, refused at the door, by
 * something that reads to the visitor as a lie.
 *
 * **This is not `stydra_anon`.** lib/funnel.ts mints a JS-readable id for
 * counting, on purpose — the page needs to send it. This one is HttpOnly on
 * purpose, because an identity that decides who gets a paid model call must
 * not be one the browser can hand itself a fresh copy of. Two ids, two jobs,
 * and neither is ever used for the other's.
 *
 * **Inert without `ANON_COOKIE_SECRET`.** No secret means no cookie is read,
 * none is minted, no `Set-Cookie` is written, and the cap keys on the IP
 * exactly as it has always done. That is the same pattern `RESEND_API_KEY`
 * uses, and it is what makes this deployable before the owner sets anything.
 */

/** HttpOnly, and never read by any code in `app/` outside the try route. */
export const ANON_TRY_COOKIE = "stydra_try";

/**
 * Four hundred days, which is the longest a browser will keep it anyway.
 *
 * The cap is "one demo ever", so the ideal lifetime is forever and the real
 * one is however long Chrome's 400-day ceiling allows. A visitor who clears
 * cookies gets another demo; that is the same deal the IP-keyed version
 * offered anyone with a new address, and the velocity ceiling is what bounds
 * the abuse either way.
 */
const MAX_AGE_S = 400 * 24 * 60 * 60;

export function cookieSecret(): string | undefined {
  const secret = process.env.ANON_COOKIE_SECRET;
  return secret && secret.trim() ? secret : undefined;
}

/** Whether the cookie-keyed cap is switched on at all. */
export function anonCookieEnabled(): boolean {
  return cookieSecret() !== undefined;
}

/**
 * `<id>.<hmac>`, so a forged id is worth nothing.
 *
 * Without the signature the cookie is a number a visitor types, and the cap
 * becomes "one demo per value you feel like sending" — strictly worse than the
 * IP it replaces. The id is a uuid rather than something derived, so the
 * cookie holds no fact about the person carrying it.
 */
export function signAnonId(id: string, secret: string): string {
  return `${id}.${createHmac("sha256", secret).update(id).digest("base64url")}`;
}

/**
 * The id inside a cookie value, or null if the signature doesn't hold.
 *
 * **A bad signature is "no cookie", never an error.** The tempting reading is
 * that a forged cookie deserves a refusal, but the same branch catches every
 * cookie minted under a previous secret — so treating it as hostile would make
 * rotating `ANON_COOKIE_SECRET` a permanent refusal for every returning
 * visitor, silently, until they cleared their cookies. Reading it as absent
 * costs at most one extra demo per visitor per rotation, and the hourly IP
 * ceiling still holds. 503 stays reserved for state we genuinely cannot count.
 */
export function readAnonId(value: string | null | undefined, secret: string): string | null {
  if (!value) return null;
  const dot = value.lastIndexOf(".");
  if (dot <= 0) return null;
  const id = value.slice(0, dot);
  const mac = value.slice(dot + 1);
  const expected = createHmac("sha256", secret).update(id).digest("base64url");
  // Constant-time, and length-checked first because timingSafeEqual throws on
  // a length mismatch rather than answering false.
  const a = Buffer.from(mac, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return null;
  return timingSafeEqual(a, b) ? id : null;
}

/** One cookie out of a request's Cookie header. */
export function readCookieHeader(request: Request, name: string): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(eq + 1).trim());
    } catch {
      return null;
    }
  }
  return null;
}

export type AnonIdentity = {
  /** The id the cap counts on, or null when the cookie is switched off. */
  id: string | null;
  /** The `Set-Cookie` value to send back, or null when there is nothing new. */
  setCookie: string | null;
};

/**
 * The visitor's cap identity for this request: the one they arrived with, or a
 * fresh one, or none at all.
 *
 * A cookie is only re-sent when it is new. Re-stamping an unchanged cookie on
 * every request costs a header on a streaming response for nothing, and the
 * expiry it would refresh is already four hundred days out.
 */
export function anonIdentity(request: Request): AnonIdentity {
  const secret = cookieSecret();
  if (!secret) return { id: null, setCookie: null };

  const existing = readAnonId(readCookieHeader(request, ANON_TRY_COOKIE), secret);
  if (existing) return { id: existing, setCookie: null };

  const minted = randomUUID();
  return { id: minted, setCookie: anonCookieValue(signAnonId(minted, secret)) };
}

/**
 * The cap identity the visitor already holds, or null. Never mints one.
 *
 * For the callers that are not the demo itself — /api/generate folds an
 * anonymous pack into a new account, and it should use the cookie if there is
 * one to use, but a signed-in student generating for the first time has no
 * business being handed a demo cap cookie on the way past.
 */
export function existingAnonId(request: Request): string | null {
  const secret = cookieSecret();
  if (!secret) return null;
  return readAnonId(readCookieHeader(request, ANON_TRY_COOKIE), secret);
}

/**
 * The cookie, with the attributes that make it what it claims to be.
 *
 * HttpOnly so the page cannot read or replace it. SameSite=Lax so it survives
 * the top-level navigation an ad click is. Secure, because production is https
 * and a cap identity sent in the clear is one a network can copy — the one
 * exception is a plain-http origin, where Secure would mean the cookie is
 * never stored at all and the cap silently reverts to per-request.
 */
export function anonCookieValue(signed: string, secure = true): string {
  return [
    `${ANON_TRY_COOKIE}=${encodeURIComponent(signed)}`,
    "Path=/",
    `Max-Age=${MAX_AGE_S}`,
    "HttpOnly",
    "SameSite=Lax",
    ...(secure ? ["Secure"] : []),
  ].join("; ");
}

/**
 * The id as it goes into `funnel_events`, which is not the id itself.
 *
 * The refusal rows are the cap's own dashboard and they live in a table the
 * runbook queries by hand. Writing the raw cap id there would put the value of
 * an HttpOnly cookie into a table alongside a JS-readable one, where the next
 * person to write a query could join them and hand the browser back the thing
 * it was never allowed to see. The prefix is what stops it being mistaken for
 * a `stydra_anon` id in a column that holds both.
 */
export function capIdForLog(id: string | null): string | null {
  if (!id) return null;
  return `cap:${createHash("sha256").update(id).digest("hex").slice(0, 32)}`;
}
