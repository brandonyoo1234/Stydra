import { readConsent } from "./funnel";

// Single source of truth for Lemon Squeezy checkout links.
// Change them here and every upgrade button in the app follows.
// Pro and Max are two VARIANTS of one product, so existing subscribers can
// switch plans (with prorated credit) from the customer portal.
//
// The bases are deliberately NOT exported. A checkout URL without
// `checkout[custom][user_id]` is money we cannot apply: the webhook matches a
// purchase to an account by that field alone, and when it's missing it logs
// `unmatched` and answers 200 (app/api/webhooks/lemonsqueezy/route.ts). The
// buyer is charged and stays on the free plan. Every call site used to be
// written `userId ? checkoutWithUser(...) : CHECKOUT_PRO`, so the failure was
// one falsy id away at eight different buttons — and on /upload the branch that
// shows those buttons was precisely the branch that never learned the id.
//
// Making the base unreachable is the fix. `checkoutUrl` needs an id, so the
// unattributed link can't be written by accident; components/CheckoutLink.tsx
// owns the case where the id isn't known yet.
const CHECKOUT_BASE: Record<PaidPlan, string> = {
  pro: "https://stydra.lemonsqueezy.com/checkout/buy/863b1269-a3fc-429b-8c0d-90c2b0049fc5",
  max: "https://stydra.lemonsqueezy.com/checkout/buy/45142fc4-e687-4842-aafb-43ed379d5d96",
};

/**
 * Pro paid once a year — the fourth link, and the only one that may not exist.
 *
 * Yearly is a separate Lemon Squeezy variant with its own checkout URL, and a
 * variant is created in a dashboard rather than in a deploy. So the code ships
 * before the store does, and the whole feature hangs off this one variable:
 * unset, `YEARLY_AVAILABLE` is false and no yearly option is drawn anywhere,
 * no toggle, no second price, nothing to explain. Set, /upgrade offers the
 * year first. A buy button pointing at a variant nobody created is a 404 on
 * the money page, which is worse than not offering the year at all.
 *
 * Read as the whole `process.env.NEXT_PUBLIC_…` expression, for the reason
 * lib/pixel-boot.ts gives: that literal form is what Next substitutes into the
 * bundle at build time, and anything assembled is a runtime lookup that finds
 * nothing in a browser.
 *
 * Only an https URL counts as configured. An empty string, or a bare variant
 * id somebody pasted without the host, has to read as "no yearly plan" rather
 * than as a link that opens nothing.
 */
const PRO_YEARLY_BASE = (process.env.NEXT_PUBLIC_CHECKOUT_PRO_YEARLY ?? "").trim();

/**
 * The yearly link each plan has, which today is Pro's and only when it was
 * configured.
 *
 * A table rather than `plan === "pro"`, because "Max has no yearly variant" is
 * a fact about the store and not about the word "max": the day the owner
 * creates one, the fix is a second entry here and nothing else. It also keeps
 * this module out of the plan-name business — tests/pricing-truth.test.ts
 * attributes any lib/ module that compares a plan to a tier name to every
 * screen importing it, and every buy button in the app imports this one.
 */
const YEARLY_BASE: Partial<Record<PaidPlan, string>> =
  PRO_YEARLY_BASE.startsWith("https://") ? { pro: PRO_YEARLY_BASE } : {};

/** Whether there is a yearly checkout to send anybody to. */
export const YEARLY_AVAILABLE: boolean = Boolean(YEARLY_BASE.pro);

/**
 * How a subscription is paid for. Pro can be either; Max is monthly only, and
 * asking for a yearly Max falls back to its monthly link rather than inventing
 * a variant — see `checkoutUrl`.
 */
export type Billing = "monthly" | "yearly";

/**
 * The period a checkout can actually be opened for, which is not always the
 * one that was asked for.
 *
 * One rule, in one place, because two things read it: the URL below, and the
 * price components/CheckoutLink.tsx reports to Meta when that URL is opened. A
 * yearly link with a monthly value on it — or the reverse — is the mismatched
 * pair the docblock in that file spent a paragraph fixing, and it would come
 * straight back the first time a deploy had the yearly variable unset.
 */
export function billingFor(plan: PaidPlan, billing: Billing = "monthly"): Billing {
  return billing === "yearly" && YEARLY_BASE[plan] ? "yearly" : "monthly";
}

/**
 * The order-lookup page, and a distant second best. It knows nothing about who
 * is looking at it: it asks for an email address and mails back a signed link,
 * so the student ends up finishing in their inbox rather than in the tab they
 * were standing in. Use managePlanUrl, not this.
 */
export const MANAGE_SUBSCRIPTION = "https://app.lemonsqueezy.com/my-orders";

/**
 * How close to its own expiry a signed portal link stops being offered.
 *
 * The link is validated by Lemon Squeezy when it opens, not when it is
 * rendered, and between those two moments sit a tap, a page load and whatever
 * the phone's clock is wrong by. A link with thirty seconds left is a link
 * that fails on arrival, and failing on arrival is worse than the form:
 * the form works.
 */
const PORTAL_EXPIRY_MARGIN_MS = 60_000;

/**
 * The moment a stored portal link stops working, in ms, or null when the link
 * does not say.
 *
 * Lemon Squeezy's `urls.customer_portal` is a pre-signed URL and it carries
 * its own window in the query string — `?expires=<unix seconds>&signature=…`,
 * the shape both this file's tests and tests/plan-refresh.ts have always used
 * for it. So the link can be dated from the link, with no column to read and
 * no clock of our own to trust.
 *
 * Three answers, and the middle one is the interesting one:
 *
 *   null   the URL is unparseable, or carries no `expires` at all. Undatable,
 *          and served as before — refusing every link we cannot date would
 *          quietly retire the one-click portal for everyone on the strength of
 *          a guess about a URL shape.
 *   0      it carries an `expires` nobody can read. An unreadable expiry is
 *          not a working link; this suite already says so about invite links
 *          (tests/pack-invite.test.ts), and the epoch is how that is spelled.
 *   number the moment itself.
 *
 * Seconds, because that is what a signed URL is stamped in. A value that were
 * somehow already in milliseconds reads as a date tens of thousands of years
 * out, which is the behaviour this function replaced — served unconditionally
 * — so the worst that misreading can do is nothing.
 */
function portalExpiresAt(portalUrl: string): number | null {
  let raw: string | null;
  try {
    raw = new URL(portalUrl).searchParams.get("expires");
  } catch {
    return null;
  }
  if (raw === null) return null;
  const seconds = Number(raw.trim());
  if (!Number.isFinite(seconds) || seconds <= 0) return 0;
  return seconds * 1_000;
}

/**
 * Where to send somebody who already pays us and wants to change that.
 *
 * `customer_portal_url` is Lemon Squeezy's signed, per-subscription link. The
 * webhook stores it on the profile row the moment a subscription is created
 * (app/api/webhooks/lemonsqueezy/route.ts), and it opens directly on that
 * subscription with the plan switch right there — prorated against what they
 * have already paid, which is the whole reason a Pro subscriber is sent to a
 * portal instead of a second checkout.
 *
 * What that link is not is durable, and this docblock used to say it was.
 * Lemon Squeezy signs it for twenty-four hours from the request that produced
 * it, and the only thing that ever replaces the stored copy is the next
 * applied subscription webhook — once a month, at renewal. So for twenty-nine
 * days out of thirty, the "cancel any time from your account" sentence and the
 * only Pro-to-Max path in the app both pointed at a URL Lemon Squeezy refuses.
 * The column keeps serving it; nothing here has to.
 *
 * The link is dated from the link. `expires` is in the signature's own query
 * string, so there is no new column for six screens to read and no
 * server-side API key for anyone to configure — see portalExpiresAt. Past that
 * moment, less the margin, this hands back the form instead. A slower working
 * link beats a fast dead one, and the fallback below is only slower.
 *
 * `now` is a parameter so a test can stand at a chosen moment; every call site
 * passes one argument and gets the clock. Nothing renders a portal link before
 * the profile read answers — all six screens start `portalUrl` at null — so
 * this is never consulted during a server render and there is no hydration
 * mismatch in reading a clock here.
 *
 * The fallback also exists for rows written before the webhook stored the URL
 * and for plans set by hand. It is not a neutral default: two paywalls used to
 * use it unconditionally — the Max wall on /podcast and the paid-cap prompt on
 * /solve, which are the two highest-intent upgrade moments in the app — so a
 * subscriber who had a working one-click link was handed a form instead.
 *
 * `||` rather than `??`, because an empty string is a stored value that
 * navigates nowhere.
 */
export function managePlanUrl(
  portalUrl: string | null | undefined,
  now: number = Date.now(),
): string {
  if (!portalUrl) return MANAGE_SUBSCRIPTION;
  const expiresAt = portalExpiresAt(portalUrl);
  if (expiresAt !== null && expiresAt - PORTAL_EXPIRY_MARGIN_MS <= now) return MANAGE_SUBSCRIPTION;
  return portalUrl;
}

/**
 * Whether the link above is the lookup form rather than this subscriber's own
 * portal — i.e. whether pressing "Manage subscription" ends in their inbox.
 *
 * A screen cannot answer this by comparing the href to the fallback: naming the
 * lookup form outside this file is what tests/checkout.test.ts forbids, on the
 * grounds that a screen able to name the second-best URL is a screen able to
 * quietly prefer it. So the question is asked here, of the same call the href
 * was built from, and comes back as a boolean nothing can navigate to.
 *
 * It exists because the fallback is silent. `customer_portal_url` is signed for
 * about twenty-four hours and rewritten only by the next subscription webhook,
 * so for roughly twenty-nine days in thirty this returns true — and the screens
 * went on promising "cancel any time from your account" and then handing over a
 * form that asks for an email address and mails back a link. The promise is
 * softened in the dictionaries; this is what lets a screen say the other half
 * out loud at the moment of the press.
 *
 * `now` is a parameter for the same reason it is one on managePlanUrl, and
 * every caller passes none and gets the clock. Both are read on the client,
 * after the profile read has answered — a null portal reads as the fallback,
 * which is what it is.
 */
export function managePlanIsFallback(
  portalUrl: string | null | undefined,
  now: number = Date.now(),
): boolean {
  return managePlanUrl(portalUrl, now) === MANAGE_SUBSCRIPTION;
}

/** The two things anyone can buy. */
export type PaidPlan = "pro" | "max";

/**
 * The plan a link named, when a link named one — `/upgrade?plan=pro`.
 *
 * A lookup in the table of things that have a checkout, rather than a pair of
 * `=== "pro"` comparisons on the page reading it. Two reasons, and neither is
 * style: a screen that compares a plan string to a tier name is the shape
 * tests/plan-unrecognised.test.ts exists to keep out of app/ and components/,
 * and a query parameter is a stranger's typing — the only safe answer to
 * `?plan=ultra` is the same as the answer to `?plan=`, which is "they didn't
 * say", not a plan this build would then try to price.
 */
export function paidPlanNamed(value: string | null | undefined): PaidPlan | null {
  return value && Object.hasOwn(CHECKOUT_BASE, value) ? (value as PaidPlan) : null;
}

/**
 * The billing period a link named, when a link named one —
 * `/upgrade?plan=pro&billing=monthly`.
 *
 * A signed-out reader cannot open a checkout, so every paid button they press
 * is a link through signup that lands them back on the pricing page. The link
 * used to say which plan and nothing else, and the page opens on the year: a
 * visitor who read "$19.99 / month" on a locale landing, or pressed Monthly on
 * /upgrade itself, made an account and met a card billed once at $149.99 —
 * seven and a half times the payment they had agreed to. This is the other
 * half of that link.
 *
 * Read like `paidPlanNamed` and for the same reason: a query parameter is a
 * stranger's typing, and the only safe answer to `?billing=weekly` is the
 * answer to `?billing=` — "they didn't say".
 */
export function billingNamed(value: string | null | undefined): Billing | null {
  return value === "monthly" || value === "yearly" ? value : null;
}

/**
 * The period the pricing page opens on.
 *
 * What the link asked for, when it asked; the year when it said nothing,
 * because the year is the cheaper of the two per month and the one the page is
 * there to sell (the owner's call, and not this function's to change); and the
 * month whatever was asked on a build with no yearly checkout, where the
 * toggle is not drawn and a "yearly" nobody can switch away from would price a
 * button that `billingFor` then opens as monthly.
 */
export function openingBilling(asked: Billing | null, yearlyAvailable: boolean = YEARLY_AVAILABLE): Billing {
  if (!yearlyAvailable) return "monthly";
  return asked ?? "yearly";
}

/**
 * The checkout URL for a plan, with the buyer attached.
 *
 * The user_id rides along as Lemon Squeezy custom data and comes back in the
 * webhook, letting the server upgrade the right profile automatically. The
 * email is a convenience — it prefills the form — and is the only optional
 * part, because a purchase can still be matched without it.
 */
/**
 * Meta's two browser cookies, carried through the checkout.
 *
 * Optional, and absent by default: with no pixel configured neither cookie
 * exists, `metaCookies` below reads nothing, and the URL this builds is the
 * same string it has always built. That is the property the test pins.
 *
 * Why they travel at all: the Purchase is reported by the Lemon Squeezy
 * webhook (lib/purchase.ts), which is a request from a payments company's
 * servers. It has no cookies, no user agent worth sending and an IP address
 * that belongs to Lemon Squeezy — so without these, the one event that carries
 * actual revenue is the one event Meta cannot attribute to the ad that caused
 * it. Reading them at click time and letting them ride through the checkout is
 * the only moment they are available to us.
 */
export type CheckoutMeta = { fbp?: string | null; fbc?: string | null; ua?: string | null };

/**
 * The longest user agent worth carrying. Real ones run 100–250 characters;
 * the cap is there so a hostile or broken browser cannot turn the checkout
 * URL into something Lemon Squeezy refuses to open.
 */
const UA_MAX_CHARS = 400;

/**
 * The launch discount, pre-applied on every checkout this app opens.
 *
 * `LAUNCH30` is a live code in the Lemon Squeezy store — 30% off the first
 * payment, every product — and until this line it was wired to nothing. The
 * ads runbook quoted it and the store honoured it, and not one button in the
 * app carried it, so a student who came in from an ad met the full price at
 * the form and a code they had no way of knowing. `checkout[discount_code]`
 * is Lemon Squeezy's URL prefill for exactly this: the discount is already on
 * the order when the page opens, drawn as its own line, and the buyer can
 * take it off — nothing is hidden and nothing is invented.
 *
 * The code lives in the marketing and in the checkout, never in app copy.
 * That is the rule MONETIZATION-DECISION.md set for it: the pricing table
 * sells the plan at its real price, the checkout applies whatever is running,
 * and retiring the code is an environment change rather than a hunt through
 * ten locales for every sentence that quoted it.
 *
 * Read as a whole `process.env.NEXT_PUBLIC_…` expression, for the reason
 * lib/pixel-boot.ts gives: that literal form is what Next substitutes at
 * build time, and anything else is a runtime lookup that finds nothing in a
 * browser. `??` and not `||`: an empty string set on purpose is how a deploy
 * turns the discount off, and the default is on — the code is live today,
 * not on the day somebody remembers to configure it.
 */
export const DISCOUNT_CODE = process.env.NEXT_PUBLIC_LS_DISCOUNT_CODE ?? "LAUNCH30";

/**
 * What the code above takes off the first payment, as a whole number of
 * percent, so a page can say so before the buyer reaches the form. Zero when
 * the code is off, whatever the percent env says: the sentence and the
 * discount must switch off together or the pricing table lies.
 */
export const DISCOUNT_PERCENT = DISCOUNT_CODE
  ? Math.max(0, Math.floor(Number(process.env.NEXT_PUBLIC_LS_DISCOUNT_PERCENT ?? "30")) || 0)
  : 0;

/**
 * What a first payment actually settles at, in dollars.
 *
 * The discount above is on every checkout this app opens, so the list price is
 * not what anybody pays on day one — and the Purchase reported to Meta was the
 * list price, which made every return-on-ad-spend figure the campaign is
 * judged by read 43% high. An inflated ROAS is not a cosmetic error: it is the
 * number the decision to spend more is made on.
 *
 * Rounded to the nearest cent, which is where Lemon Squeezy rounds too — it
 * takes the percentage off the amount in cents, so 30% of 799 is 240 and the
 * form opens at 559. `app/upgrade/page.tsx` prints that same figure from the
 * same arithmetic; this is the one a server can call, where there is no label
 * to rewrite.
 *
 * Zero percent gives the list price back unchanged, which is what a deploy
 * with the code switched off should report.
 */
export function firstPaymentUsd(listUsd: number): number {
  if (!(listUsd > 0) || DISCOUNT_PERCENT <= 0) return listUsd;
  return Math.round(listUsd * (100 - DISCOUNT_PERCENT)) / 100;
}

/**
 * The checkout is where an opt-out was leaking, so it is re-read here.
 *
 * Everything else this app sends to Meta asks again at the moment of sending —
 * `logEvent` and `trackFunnel` in lib/funnel.ts, the head script, and
 * app/api/events/route.ts from the request's own cookies. The purchase did
 * not. It could not: the report is written by the Lemon Squeezy webhook,
 * hours or days later, from a server that has never met this browser and has
 * nothing to ask. So the answer has to travel — this is the last moment
 * anything on the buyer's side is running, and `checkout[custom][…]` is the
 * only channel that survives into the webhook payload.
 *
 * Two things happen when the answer is not yes. The three match keys are
 * withheld, which is what §COOKIES promises about `_fbp` and `_fbc` — "never
 * for anyone who has opted out or whose browser sends GPC". And the answer
 * itself is written down, so `reportPurchase` can refuse to relay at all
 * rather than send Meta the address and the account id, which are the two
 * strongest keys and the ones no cookie setting withholds.
 *
 * On a server `readConsent()` is "granted" by construction, so the URL this
 * builds during a server render is the URL it has always built, byte for byte.
 * The click happens in a browser, where the answer is real.
 */
export function checkoutUrl(
  plan: PaidPlan,
  userId: string,
  email?: string | null,
  meta?: CheckoutMeta,
  billing: Billing = "monthly",
): string {
  const params = new URLSearchParams();
  params.set("checkout[custom][user_id]", userId);
  if (email) params.set("checkout[email]", email);

  const consent = readConsent();
  if (consent !== "granted") {
    // Written down rather than merely acted on, because the half that matters
    // is enforced at the other end of the webhook. See lib/purchase.ts.
    params.set("checkout[custom][consent]", consent);
  } else {
    if (meta?.fbp) params.set("checkout[custom][fbp]", meta.fbp);
    if (meta?.fbc) params.set("checkout[custom][fbc]", meta.fbc);
    // The browser's user agent, for the same reason as the two cookies: Meta
    // treats it as required on a website event, and the webhook that reports
    // the Purchase has only Lemon Squeezy's. It rides through with them.
    const ua = meta?.ua?.trim();
    if (ua) params.set("checkout[custom][ua]", ua.slice(0, UA_MAX_CHARS));
  }
  // Last, and independent of the buyer: the discount belongs to the checkout,
  // not to whoever is opening it.
  if (DISCOUNT_CODE) params.set("checkout[discount_code]", DISCOUNT_CODE);
  // Yearly only where there is a yearly variant to buy: Pro, on a deploy that
  // configured one. Everything else — Max, an unconfigured store, a caller
  // that asked for the year out of habit — gets the monthly link it would
  // have got before, with the same id, email and discount on it.
  const yearly = billingFor(plan, billing) === "yearly";
  const base = (yearly ? YEARLY_BASE[plan] : undefined) ?? CHECKOUT_BASE[plan];
  return `${base}?${params.toString()}`;
}
