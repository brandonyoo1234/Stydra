import { localDateKey, dayKey } from "@/lib/dates";
import { parseAttribution, attributionPayload } from "@/lib/attribution";
import { scopedKey } from "@/lib/user-scope";
import { currentPath } from "@/lib/funnel";
import { track } from "@/lib/pixel-boot";

/**
 * "They came back" — one row per signed-in student per day they return.
 *
 * This is the event the whole of Wave 2 is aimed at. The diagnosis behind the
 * retention work is that people build a pack and are never seen again, and
 * until now the log could not see a return at all: `page_view` fires for
 * everybody on every page, so "came back" had to be reconstructed by grouping
 * a month of page views by account and day, which is a query nobody runs and
 * a number nobody watches. One row a day per returning student is small enough
 * to look at directly and is the denominator every push, reminder and streak
 * change in this wave will be judged on.
 *
 * WHAT COUNTS AS A RETURN
 *
 * A visit that starts on a later local day than the previous visit — not
 * merely a second visit, and not a second page in the same session. So the
 * hour a new student spends signing up, building a pack and studying it is one
 * day and zero returns; opening the app the next morning is the first return.
 * That is the definition the retention question is asked in, and it is also the
 * one the streak already uses, so the two numbers move together.
 *
 * The previous visit is remembered per browser, which makes the mark a local
 * day key rather than a flag. The first visit on a *new* device has no mark to
 * compare against, and the account's sign-up day stands in for it: someone who
 * registered three weeks ago and opens the app on a new phone today is
 * returning, whatever this browser remembers. A brand-new account on a
 * brand-new browser has neither a mark nor an earlier sign-up day, so it is
 * silently recorded and reported tomorrow.
 *
 * WHY THE CAMPAIGN FIELDS ARE SPELLED OUT
 *
 * `trackFunnel` fills every event's utm columns from `firstTouch()` — the
 * advert that brought this browser here originally — and for every other event
 * in the taxonomy that is right: a conversion belongs to the click that bought
 * it. For this one it is precisely wrong. The question a return asks is what
 * brought them back *today*: a push notification, a reminder link, the
 * home-screen icon, or nothing. Left to the default, every return by every
 * student the campaign ever bought would be reported under that campaign
 * forever, and the reminder channel this wave is building would measure zero
 * no matter how well it worked.
 *
 * So all seven campaign fields are passed explicitly, from *this* URL's query
 * and no other. `trackFunnel` spreads `extra` after the first touch, and
 * `eventBody` drops undefined keys, so an untagged return reads as direct
 * rather than as the advert from six weeks ago.
 *
 * Consent, the anon id and the webview flag are inherited from `trackFunnel`
 * like everything else; an unconsented visitor produces nothing here.
 */

/** Where the previous visit's local day key is kept, per account. */
export const RETURN_VISIT_KEY = "stydra-last-visit";

/**
 * Record this visit, and report it as a return if it is one.
 *
 * `search` is passed in rather than read here because the caller reads it
 * synchronously at the top of its effect, before an await that a client-side
 * redirect can outrun — see app/loading-wrapper.tsx. Never throws.
 */
export function trackReturnVisit(
  user: { id: string; created_at?: string },
  search: string,
  today: string = localDateKey(),
): void {
  const key = scopedKey(RETURN_VISIT_KEY, user.id);
  if (!key) return;

  let lastSeen = "";
  try {
    lastSeen = dayKey(localStorage.getItem(key));
    // Already counted today. The mark is rewritten below only when it changes,
    // so this is also what keeps a student who opens twenty pages to one row.
    if (lastSeen === today) return;
    localStorage.setItem(key, today);
  } catch {
    // Private mode or a partitioned webview store: there is no mark to read and
    // none to write. The sign-up day below is then the only baseline, which
    // gives one row per page view for a returning student rather than one per
    // day. A duplicate in a daily count is a smaller wrong than a blind spot in
    // exactly the browser this funnel lives in.
  }

  // The previous visit if this browser remembers one, otherwise the day the
  // account was created. Local, not UTC: `created_at` is an ISO instant, and
  // taking its leading date would put a student nine hours east of UTC on the
  // "wrong" side of their own midnight and report their sign-up hour as a
  // return.
  const previous = lastSeen || signupDay(user.created_at);
  // No baseline at all, or a clock that has gone backwards. Nothing to claim.
  if (!previous || previous >= today) return;

  const here = attributionPayload(
    parseAttribution(search, currentPath() ?? "/", new Date().toISOString()),
  );
  track("return_visit", {
    userId: user.id,
    // All seven, always, undefined included: that is what overrides the first
    // touch rather than merging with it. See the note above.
    utmSource: here.utmSource,
    utmMedium: here.utmMedium,
    utmCampaign: here.utmCampaign,
    utmContent: here.utmContent,
    utmTerm: here.utmTerm,
    fbclid: here.fbclid,
    fbclidSeenAt: here.fbclidSeenAt,
  });
}

/** The local day an account was created on, or "" if it can't be known. */
function signupDay(createdAt: string | undefined): string {
  if (!createdAt) return "";
  const ms = Date.parse(createdAt);
  if (!Number.isFinite(ms)) return "";
  return localDateKey(new Date(ms));
}
