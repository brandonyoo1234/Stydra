/**
 * What counts as a push endpoint we are willing to POST to.
 *
 * This is a security boundary, not a typo check. The endpoint arrives in a
 * request body, is stored, and is then fetched by the nightly cron from inside
 * our own infrastructure with the service role in the environment — so an
 * unfiltered endpoint is server-side request forgery on a timer, reachable by
 * anyone who can make an account. `http://169.254.169.254/...` is the shape
 * that matters: the cloud metadata address, which from a serverless function
 * can answer with credentials.
 *
 * An allowlist rather than a denylist, because the set of real push services
 * is four companies long and the set of dangerous hosts is unbounded. The cost
 * is that a browser shipping a new push service stops being able to subscribe
 * until this list learns about it — a visible, fixable failure, unlike the
 * alternative.
 */
import { isTimeZone } from "@/lib/i18n/format";

/** Longest endpoint any of these services issues is a few hundred characters. */
export const MAX_ENDPOINT_CHARS = 1_000;

/**
 * Hosts, exact or as a suffix under a named parent.
 *
 * The suffix entries are written with a leading dot and matched as a real
 * suffix, so `evil-push.services.mozilla.com.attacker.test` does not pass —
 * the naive `endsWith("push.services.mozilla.com")` would have let it.
 */
const EXACT = new Set([
  "fcm.googleapis.com", // Chrome, Edge (Chromium), Brave, Opera
  "updates.push.services.mozilla.com", // Firefox
  "web.push.apple.com", // Safari (macOS and iOS PWAs)
]);

const SUFFIXES = [
  ".push.services.mozilla.com", // Firefox autopush shards
  ".push.apple.com", // Apple regional shards
  ".notify.windows.com", // WNS, e.g. wns2-par02p.notify.windows.com
];

/** True when this string is an https URL at a push service we send to. */
export function allowedPushEndpoint(endpoint: string): boolean {
  if (endpoint.length > MAX_ENDPOINT_CHARS) return false;
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  // https only. Every real push service is https, and plain http would send
  // the encrypted payload's headers over the wire in the clear.
  if (url.protocol !== "https:") return false;
  // Credentials in the URL would be sent by the cron's fetch; no push service
  // uses them, and they are a classic way to make a host look like another.
  if (url.username || url.password) return false;
  if (url.port) return false;
  const host = url.hostname.toLowerCase();
  if (EXACT.has(host)) return true;
  return SUFFIXES.some((suffix) => host.endsWith(suffix) && host.length > suffix.length);
}

/**
 * The browser's IANA time zone, or null when it sent something we can't use.
 *
 * `isTimeZone` is the only honest validator — the list of zones is the
 * runtime's, not ours. Null is not a failure: it only means this subscription
 * is sent on the cron run's own clock rather than the student's evening.
 */
export function normalizeTimeZone(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const tz = value.trim();
  if (!tz || tz.length > 64) return null;
  return isTimeZone(tz) ? tz : null;
}
