"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { loadSupabase } from "@/lib/supabase-lazy";
import { sharedGetUser } from "@/lib/shared-user";
import { S } from "@/lib/theme-tokens";
import { NavLogo } from "@/components/NavLogo";
import { useI18n } from "@/app/language-provider";
import { readProfile } from "@/lib/profile";
import {
  PLAN_CARDS, PLAN_PACK_QUOTA, PRICE_USD, PRICE_YEARLY_USD, listPriceUsd, planRank,
  yearlyPerMonthUsd, yearlySavingsPercent,
} from "@/lib/plan";
import {
  DISCOUNT_PERCENT, YEARLY_AVAILABLE, billingNamed, firstPaymentUsd, managePlanUrl, openingBilling, paidPlanNamed,
  type Billing, type PaidPlan,
} from "@/lib/checkout";
import { launchPriceLabel, priceLabel } from "@/lib/launch-price";
import { signupPath } from "@/lib/auth-intent";
import { signInHref } from "@/lib/safe-path";
import { CheckoutLink, CopyCheckoutLink } from "@/components/CheckoutLink";
import { CopyEmail } from "@/components/CopyEmail";
import { SUPPORT_EMAIL } from "./tap-sizes";
import { TrustLine } from "./trust-line";
import {
  BILLING_PREPAINT_CSS, billingPrepaintScript, showAskedBilling, signInPendingScript, showSignInPending,
} from "./billing-prepaint";
import { restampAuthMark } from "./auth-mark";
import { knownStranger } from "./known-stranger";
import LoadFailed from "@/components/LoadFailed";
import { NewTabLink } from "@/components/NewTabLink";
import { BillingHint } from "@/components/BillingHint";
import { isSessionOutage } from "@/lib/supabase-errors";
import { useCheckoutPlanRefresh } from "@/app/upgrade/use-checkout-plan";
import { useFunnelOnce } from "@/lib/use-funnel";
import { track } from "@/lib/pixel-boot";
import { Icon } from "@/components/Icon";
import { CHECKOUT_FAQ } from "@/lib/faq";
import { useAiDown } from "@/lib/use-ai-health";
import { useHeldStill } from "@/lib/hold-still";
import { AiDownNote } from "@/components/AiDownNote";

/**
 * Which offer these rows are about, on both halves of shown→checkout.
 *
 * This page is the one surface `path` already names on its own; the label is
 * here so that every row in the rate carries one and a group-by never has a
 * null bucket standing for "the pricing page". See the `surface` prop in
 * components/CheckoutLink.tsx.
 */
const SURFACE = "pricing_page";

const TINT = "color-mix(in srgb, var(--primary) 10%, transparent)";
const TINT_BORDER = "color-mix(in srgb, var(--primary) 35%, transparent)";
const LINE = `1px solid ${S.border}`;

/**
 * The two halves of the guess the server's HTML is drawn on, before anybody
 * has read the session.
 *
 * app/layout.tsx stamps `data-auth` on <html> before the first paint: "out"
 * when storage holds no session token, "in" when it does, nothing at all when
 * storage could not be read. ./billing-prepaint adds `data-auth-pending` when
 * the address is finishing a sign-in, for which "out" is about to stop being
 * true. A stranger's buy links are real links in the HTML, shown only on a
 * plain "out"; the sleeping silhouette is shown everywhere else, so exactly
 * one of the two stands. Literals, because Tailwind finds classes by reading
 * source; the same pattern app/share/[share_id]/first-paint.ts draws its doors
 * with. Once the session read settles, the branches below draw the truth and
 * neither of these is on the page.
 */
const GUESS_OUT = "[html[data-auth=in]_&]:hidden [html:not([data-auth])_&]:hidden [html[data-auth-pending]_&]:hidden";
const GUESS_IN = "[html[data-auth=out]:not([data-auth-pending])_&]:hidden";

/**
 * The store behind `?plan=`, read the way lib/use-campaign-carry.ts reads the
 * query string and for the same reasons.
 *
 * `useSearchParams` suspends, which would put the whole of this page — the
 * cards, the reason anybody opened it — behind a Suspense boundary waiting on
 * a parameter that is usually not there. An effect writing state would redraw
 * once for a value that never changes, which is what react-hooks/set-state-in-
 * effect is about. `useSyncExternalStore` is the primitive for reading a
 * browser fact in render: the third argument is what the prerender emitted and
 * what hydration has to agree with, and the real one is read on the pass after.
 * This page never rewrites its own URL, so nothing ever notifies.
 */
const neverChanges = () => () => {};
const planAsked = () => new URLSearchParams(window.location.search).get("plan");
// `?billing=`, from the same store: the period the reader was quoted, or chose,
// on the far side of signup. See `billingNamed` in lib/checkout.ts.
const billingAsked = () => new URLSearchParams(window.location.search).get("billing");
const nothingAskedYet = () => null;

/*
 * The first payment used to be worked out by a copy of `launchPriceLabel`
 * living here, byte for byte. It is one function in lib/launch-price.ts now,
 * because this page grew a second amount to write — the year, and what the
 * year comes to per month — and three copies of "swap the numeral inside the
 * translator's label" is how the landing page and this page end up disagreeing
 * about what a discount is. The rule, and why notation is the translator's and
 * the amount never is, is in that file's docblock;
 * tests/price-truth.test.ts holds both callers to it.
 */

/**
 * The in-app pricing page: where "how do I pay you?" has one answer.
 *
 * Before this page existed the only checkout links a signed-in student could
 * reach were a banner at the very bottom of the home screen, the buttons on the
 * locked toolkit cards, and the walls a quota refusal raises. Every one of them
 * requires either scrolling past the whole product or running into a limit —
 * the student who simply decided to pay had nowhere obvious to go, and the
 * owner's own run-through confirmed it. The nav's Upgrade button and the mobile
 * bottom-nav tab both land here.
 *
 * The cards reuse `landing.pricing.*` wholesale — names, prices, feature lists,
 * the risk-reversal line — so this table and the marketing table cannot drift
 * apart, and tests/price-truth.test.ts holds the numbers to PRICE_USD in every
 * locale exactly as it does on the landing page. What differs is the plumbing:
 * the CTAs are CheckoutLinks that carry the buyer's id, and the page knows
 * which plan is looking at it, so a subscriber sees their own card marked
 * rather than a button that would sell them what they already own.
 *
 * The phone is the screen this page is really built for. Nearly all the ad
 * traffic arrives through Instagram's in-app browser, which shows about
 * 375×600 of page, and a measurement at that size put "Get Pro" at y≈740 with
 * the refund promise at y≈1850 and the line naming who takes the card at
 * y≈2040 — every answer to "why should I trust this?" below every button that
 * asks for the trust. So on a phone each paid card reads price → button → the
 * refund and the payment line, and only then the feature list; the anchor
 * above the cards has already said what the money buys. From `sm` up the
 * cards go back to the landing table's shape, features above the button, and
 * the two lines simply sit under it.
 */
export default function UpgradePage() {
  const { t } = useI18n();
  const [userId, setUserId] = useState<string | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  // Null until the read answers — a failed read must not draw a checkout
  // button in front of somebody already subscribed. See components/PlanUnknown
  // for the reasoning; this page keeps its cards up while it waits (nothing on
  // them depends on the answer) and holds the buttons back instead.
  const [plan, setPlan] = useState<string | null>(null);
  const [portalUrl, setPortalUrl] = useState<string | null>(null);
  const [planFailed, setPlanFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  // Nobody is signed in — which is now a state this page has, rather than a
  // redirect it never came back from. See the effect below.
  const [signedOut, setSignedOut] = useState(false);
  // Pro is sold by the month and, where the store has a yearly variant, by the
  // year. The year leads when it exists — it is the cheaper of the two per
  // month and the one this page is trying to sell — and `YEARLY_AVAILABLE` is
  // false until somebody sets NEXT_PUBLIC_CHECKOUT_PRO_YEARLY, which leaves
  // every line below exactly as it was before the year existed.
  //
  // Unless the link said otherwise. A signed-out reader's buy button is a trip
  // through signup that ends back here, and the link carries the period that
  // was on screen when they pressed it (`&billing=`, below) — so whoever was
  // quoted $19.99 a month is not met by the year's total on their way to pay.
  // `chosen` is a press on the toggle and outranks the link; until there is
  // one, the page opens on what was asked for, and on the year when nothing
  // was. Like `?plan=`, the answer lands on the pass after hydration.
  const [chosen, setBilling] = useState<Billing | null>(null);
  const asked = billingNamed(useSyncExternalStore(neverChanges, billingAsked, nothingAskedYet));
  const billing: Billing = chosen ?? openingBilling(asked);
  // "The pass after" is a pass the reader can see: the year's card, painted,
  // and then the month's in its place. Until the store has answered, a mark on
  // <html> is what puts the month on screen — the inline script at the top of
  // the page sets it on a hard load, and this sets it on a client-side
  // navigation, where that script never runs. A layout effect, because it runs
  // after the router has moved the address and before the browser paints; the
  // store's own correction is a passive effect, which is after. It sets no
  // state. See ./billing-prepaint.
  useLayoutEffect(() => { showAskedBilling(asked); }, [asked]);
  // The other mark on <html> this page is drawn by, and the same gap: the
  // script that writes `data-auth` runs once per document, and the buyer
  // arrives here from /auth by the router, seconds after signing in, with
  // "out" still on the element. `.payer-reserve` below then holds no room and
  // the refund line jumps when the plan lands. Asked again on mount, before
  // the first paint of this screen; it sets no state. See ./auth-mark.
  useLayoutEffect(() => { restampAuthMark(); }, []);
  // Someone who pays in the checkout tab comes back to this one: the card
  // flips to "your current plan" instead of keeping a live buy button up.
  // Through useCheckoutPlanRefresh, so the hook's own first read — which can
  // beat this page's — is not taken for the purchase while `plan` is null.
  useCheckoutPlanRefresh(userId, plan, setPlan);

  useEffect(() => {
    let alive = true;
    void (async () => {
      // Nobody to ask about, so nobody is asked. A browser holding no session
      // token, on an address that is not finishing a sign-in, is a signed-out
      // reader by what is already on this device, and the buy buttons are
      // drawn on this pass instead of after the auth SDK has been downloaded
      // to say the same thing. Before anything is awaited: the client strips
      // a sign-in from the address once it has read it. Whenever the store
      // cannot be read, or holds a token, the question still goes to the
      // client below. See ./known-stranger.
      if (knownStranger()) {
        setSignedOut(true);
        return;
      }
      // The client is fetched here, after the prices are on the screen, not
      // imported at the top of the file: this is the page an advert, a share
      // and a mail land a stranger on, and the import put the whole auth SDK
      // (about 60 kB over the wire) in front of its first paint, for a
      // session most of them do not have. See lib/supabase-lazy.
      //
      // The fetch is a network request and can fail like one. A reader whose
      // client never arrived is one whose session nobody read, which is the
      // outage sentence below and not the signed-out one: no buy button for
      // somebody who may be subscribed, and a Try again (which, with a chunk
      // lost, reloads; components/LoadFailed).
      let supabase: Awaited<ReturnType<typeof loadSupabase>>;
      try {
        supabase = await loadSupabase();
      } catch (e) {
        if (!alive) return;
        console.error("[upgrade] couldn't load the Supabase client:", e);
        setPlanFailed(true);
        return;
      }
      if (!alive) return;
      const { data: userData, error: userError } = await sharedGetUser(supabase);
      if (!alive) return;
      // Signed out is a reader, not an error. This route left PROTECTED_ROUTES
      // (live#5): the one page in the app that names a price used to bounce
      // everyone without a session to /auth, so every ad, every share and every
      // "what does it cost?" landed on a sign-in form instead of on the prices.
      // The cards render for them; only the checkout links need an account, and
      // those become "create an account" links.
      //
      // A session read that *failed* is a different sentence — that reader may
      // well be subscribed, and a buy button in front of a subscriber is the
      // one thing this page must not draw. Offer the retry, not the offer.
      if (!userData.user) {
        if (isSessionOutage(userError)) {
          console.error("[upgrade] couldn't read the session:", userError);
          setPlanFailed(true);
        } else {
          setSignedOut(true);
        }
        return;
      }
      setSignedOut(false);
      setUserId(userData.user.id);
      setEmail(userData.user.email ?? null);
      const { row, error } = await readProfile<{ plan?: string; customer_portal_url?: string }>(
        supabase, userData.user.id, "plan, customer_portal_url");
      if (!alive) return;
      if (error) {
        console.error("[upgrade] couldn't read the plan:", error);
        setPlanFailed(true);
        return;
      }
      setPlanFailed(false);
      setPlan(row?.plan ?? "free");
      setPortalUrl(row?.customer_portal_url ?? null);
    })();
    return () => { alive = false; };
  }, [reloadKey]);

  // Which card the link they followed was about, from `?plan=`. A hint about
  // emphasis only: every card stays on the page and every button still does
  // exactly what it says, so a link naming a plan this build never heard of
  // costs nothing but the emphasis. The first paint is the page as it has
  // always looked; the emphasis lands on the pass after hydration.
  const wanted: PaidPlan | null = paidPlanNamed(
    useSyncExternalStore(neverChanges, planAsked, nothingAskedYet),
  );

  // The denominator for pricing-page→checkout. Only when an offer is actually
  // drawn: a subscriber looking at their own plan is not an upgrade nobody
  // took — same rule as components/UpgradeWall. A signed-out reader counts,
  // because since live#5 they are shown the same offer as a free account.
  useFunnelOnce("upgrade_shown", plan === "free" || signedOut, { userId: userId ?? undefined, refusalCode: SURFACE });

  // Asked once, on arrival, of a route the CDN answers from its cache: whether
  // the AI every plan on this page sells is answering. Only a "down" from the
  // route itself draws anything — see lib/use-ai-health.ts.
  const aiDown = useAiDown(true);
  // The line it draws, let in above the plan cards without moving them: see
  // the note where it is drawn.
  const cardsBox = useRef<HTMLDivElement | null>(null);
  const noteOn = useHeldStill(aiDown, cardsBox);

  // Guard shapes only — `plan === "pro" && …` — never a ternary on the name:
  // a ternary's else branch decides something about a tier this build has
  // never heard of, and tests/plan-unrecognised.test.ts is the story of why
  // that subscriber must not be padlocked, mislabelled, or sold a second
  // subscription. A name nobody recognises gets no pill and no buy button —
  // just the manage-subscription link at the foot of the page.
  //
  // `offering` is the state in which a buy button either stands or is about
  // to: the plan is still unread, or it is Free. It decides which cards carry
  // the discount line and the two lines under the button — a subscriber does
  // not need to be told about a first-payment discount or a refund window that
  // has closed.
  const paying = plan !== null && planRank(plan) > planRank("free");
  const offering = signedOut || plan === null || plan === "free";
  // Nothing has been heard from the session yet, and nothing has failed: the
  // pass the server's HTML is, where the buy links are drawn on the layout's
  // guess (GUESS_OUT above) beside the silhouette that stands for every other
  // reader.
  const unread = !signedOut && plan === null && !planFailed;
  // The pending mark the inline script puts up on a hard load, put up on a
  // client-side arrival too and taken off once the guess is over. See
  // ./billing-prepaint.
  useLayoutEffect(() => { showSignInPending(unread); }, [unread]);

  // Which of Pro's two prices this reader is being quoted. One boolean, read
  // by the price, the note under it, the discount line, the button's amount
  // and the checkout link — so there is no arrangement of them that quotes one
  // price and opens another.
  //
  // `offering` is in it because the monthly/yearly toggle is hidden from a
  // subscriber (see the note above billingChoice) while `billing` still starts
  // at "yearly". Without it, a reader already paying $19.99 a month read
  // "$12.50 / month, billed once a year at $149.99" on the card labelled as
  // their current plan — a period they are not on and cannot switch to here.
  const yearly = YEARLY_AVAILABLE && offering && billing === "yearly";
  const proLabel = t("landing.pricing.pricePro");
  /**
   * Everything Pro's card quotes, for one period — a function of the period
   * rather than a set of constants, because until the link has been read the
   * card is drawn for both (see `twin` below) and the two drawings have to be
   * the same arithmetic.
   */
  const proAt = (byYear: boolean) => ({
    // The per-month equivalent, in the translator's own notation, falling back
    // to the monthly label if this locale wrote one no numeral can be found in.
    price: (byYear ? priceLabel(yearlyPerMonthUsd(), proLabel) : null) ?? proLabel,
    usd: listPriceUsd("pro", byYear ? "yearly" : "monthly"),
    total: byYear ? priceLabel(PRICE_YEARLY_USD, proLabel) : null,
    firstKey: byYear ? "upgrade.firstYear" : "upgrade.firstMonth",
  });
  const pro = proAt(yearly);
  const proPrice = pro.price;
  // The month's copy of the quote, drawn hidden beside the year's while the
  // page is on the year only because nothing has been heard from the link: the
  // prerender, the hydration pass, and the first pass of a client-side
  // navigation. If the address turns out to say `billing=monthly`, this copy
  // is the one displayed until React draws the month itself — the reader never
  // sees the year first. `plan === null && !signedOut` ends it once the session
  // read lands, so a reader who asked for nothing does not carry a hidden
  // second price around the page. That read cannot beat the link's: `asked`
  // is read during render (useSyncExternalStore), and `plan` and `signedOut`
  // are only ever set from inside the effect above, so the first render that
  // sees either of them move is a render after the effects have run, and every
  // such render reads the address itself, not the server's null. (The store's
  // own catch-up after hydration, or after a client-side navigation, is
  // flushed with that same effect pass.) Hook order is what keeps it true.
  const twin = YEARLY_AVAILABLE && chosen === null && asked === null && plan === null && !signedOut
    ? proAt(false) : null;
  // And the one button that asks for the money says what it will take. The
  // discount is announced above it and then applied two screens away, on a
  // form most of this traffic reaches through an in-app browser; carrying the
  // amount onto the button is the one place it cannot be scrolled past.
  //
  // The sleeping button keeps the recurring price instead, and deliberately:
  // it is drawn while the plan is still unread, and the reader it is drawn for
  // may turn out to be a subscriber, for whom a first-payment discount is not
  // an offer at all. The standing price is true of everyone.
  const proFirst = launchPriceLabel(pro.usd, proLabel);
  const proCta = proFirst ? `${t("landing.pricing.proCta")} · ${proFirst}` : t("landing.pricing.proCta");
  // The same, for the month's copy of the card while `twin` stands.
  const twinFirst = twin && launchPriceLabel(twin.usd, proLabel);
  const twinCta = twinFirst ? `${t("landing.pricing.proCta")} · ${twinFirst}` : t("landing.pricing.proCta");
  // Max's card announces a first-month price too, so its button carries the
  // same number Pro's does. A discount stated on one card and withheld from
  // the button beside it reads as the smaller of the two offers.
  const maxLabel = t("landing.pricing.priceMax");
  const maxFirst = launchPriceLabel(PRICE_USD.max, maxLabel);
  const maxCta = maxFirst ? `${t("landing.pricing.maxCta")} · ${maxFirst}` : t("landing.pricing.maxCta");

  /**
   * Which card wears the highlighted panel: the one the link asked for, and
   * Pro when the link asked for nothing.
   *
   * Takes the card's own key rather than comparing `wanted` to a tier name.
   * That is the rule tests/plan-unrecognised.test.ts keeps — a screen may not
   * decide anything by the spelling of a plan — and it is the right shape
   * regardless: this is "is this the card they came for", asked once, of each
   * card in turn.
   */
  const featured = (key: string) => key === (wanted ?? "pro");

  /** The pill a card wears instead of a buy button, when the viewer owns it. */
  const currentPill = (
    <div className="mt-5 sm:mt-7 rounded-lg px-4 py-2.5 text-center text-sm font-medium"
      style={{ background: TINT, border: `1px solid ${TINT_BORDER}`, color: S.primary }}>
      {t("upgrade.currentPlan")}
    </div>
  );

  // One primary button on the page, and it is Pro's. A student arriving with
  // one pack and a quota in sight is choosing between Free and Pro; two
  // identical glowing buttons made Max look like a coin-flip rather than the
  // bigger plan, so Max wears the outline the landing page gives its secondary
  // actions and keeps the same size and position.
  //
  // `min-h-11` because the padding never reached 44px: `.btn-glow` and
  // `.btn-ghost` set `line-height: 1.2` in globals.css outside any layer, so
  // `text-sm` draws a 16.8px line here, and `py-2.5` around it came to 39px on
  // the button that takes the money. On the base, so Max keeps Pro's size.
  const ctaBase = "mt-5 sm:mt-7 flex min-h-11 items-center justify-center px-4 py-2.5 text-sm";
  const primaryClass = `${ctaBase} btn-glow`;
  const ghostClass = `${ctaBase} btn-ghost`;

  /**
   * The button that takes the money, for whoever is reading the page.
   *
   * A signed-out reader cannot be sent to the form: lib/checkout.ts hangs the
   * buyer's id on the URL and the webhook upgrades *that* account, so a
   * checkout opened by nobody is a payment that lands on nobody — the one
   * failure this whole funnel is built to avoid. They get the account first,
   * carrying the card they pressed, and come straight back here to press it
   * again with an id on them.
   *
   * The copy-link button stays behind `userId` for the same reason, one step
   * further along: the student under 18 and the person holding the card are
   * usually not the same person, and both buttons above take *this* device to
   * the form. A link with no id on it is a charge nobody receives, sent to a
   * phone we cannot take it back from.
   */
  const buy = (paid: PaidPlan, label: string, className: string) => (
    <>
      {signedOut ? (
        signupLink(paid, label, className, billing)
      ) : (
        <CheckoutLink plan={paid} userId={userId} email={email} billing={billing} surface={SURFACE} className={className}>
          {label}
        </CheckoutLink>
      )}
      {userId && (
        <CopyCheckoutLink plan={paid} userId={userId} email={email} billing={billing} surface={SURFACE}
          label={t("upgrade.payer.copy")} copied={t("upgrade.payer.copied")}
          failed={t("upgrade.payer.failed")} note={t("upgrade.payer.note")} />
      )}
    </>
  );

  /**
   * A signed-out reader's buy button: the account first, carrying the card and
   * the period that was on screen.
   *
   * `view` marks one of the two copies drawn while `twin` stands, so the
   * pre-paint stylesheet shows the one the address asked for.
   */
  const signupLink = (paid: PaidPlan, label: string, className: string, billing: Billing, view?: Billing) => (
        // The one press on this page that says "yes, that one, at that price",
        // and until now it produced no row at all: `initiate_checkout` is
        // fired inside CheckoutLink, which this branch never reaches, so the
        // strongest intent signal the product can generate was invisible on
        // the only page an advert would point at. `checkout_intent` is a name
        // Meta is never told, because a press is not a payment. It is dark
        // until db/funnel-events.sql is re-run — the row is refused and
        // dropped — and fire-and-forget either way: `track` swallows its own
        // failures, so a refused event cannot cost the visitor the signup they
        // just pressed towards.
        <Link
          href={signupPath(`/upgrade?plan=${paid}&billing=${billing}`)}
          className={className}
          data-billing-view={view}
          onClick={() => track("checkout_intent", { value: firstPaymentUsd(listPriceUsd(paid, billing)), currency: "USD", refusalCode: SURFACE })}
        >
          {label}
        </Link>
  );

  /**
   * The same links in the server's HTML, for the reader the layout's script
   * guessed has no account (GUESS_OUT): pressable from the first paint rather
   * than from the end of the session read, which on a slow phone is seconds
   * later. Drawn only on the unread pass and hidden for every other guess, so
   * a subscriber is never shown one; once the read settles, `buy` draws the
   * real answer in the same place. A press before hydration goes to signup
   * without its `checkout_intent` row: nothing is listening yet.
   *
   * Twice while `twin` stands, each copy carrying its own period, so a reader
   * who asked for the month is not sent off with the year.
   */
  const guessBuy = (paid: PaidPlan, label: string, monthly: string, className: string) => unread && (twin ? (
    <>
      {signupLink(paid, label, `${className} ${GUESS_OUT}`, "yearly", "yearly")}
      {signupLink(paid, monthly, `${className} ${GUESS_OUT}`, "monthly", "monthly")}
    </>
  ) : signupLink(paid, label, `${className} ${GUESS_OUT}`, billing));

  /**
   * Monthly or yearly, where there is a year to choose.
   *
   * Two buttons rather than a select or a switch: both options are on screen
   * with their prices one line below, which is the whole argument for the year.
   * `aria-pressed` because that is what a pair of toggles is — each one says
   * what it does and whether it is the one in force.
   *
   * Absent entirely when the store has no yearly variant, and when there is no
   * offer being made: a subscriber is not choosing a billing period on a
   * pricing page, they are changing one in the portal.
   */
  const billingChoice = (inForce: Billing) => YEARLY_AVAILABLE && offering ? (
    <div className="mt-4 inline-flex rounded-lg p-0.5" style={{ border: LINE }}>
      {(["yearly", "monthly"] as const).map((option) => (
        <button key={option} type="button" aria-pressed={inForce === option}
          onClick={() => setBilling(option)}
          className="tap relative rounded-md px-3 py-1.5 text-xs font-medium"
          style={inForce === option
            ? { background: TINT, border: `1px solid ${TINT_BORDER}`, color: S.primary }
            : { border: "1px solid transparent", color: S.muted }}>
          {t(option === "yearly" ? "upgrade.billingYearly" : "upgrade.billingMonthly")}
        </button>
      ))}
    </div>
  ) : null;

  // What the year actually costs, under the per-month figure it is being sold
  // as. Both numbers are the same one fact and the smaller one is the one that
  // sells, but a plan whose real charge is only in the checkout form is the
  // bait-and-switch this page's discount line was written to end.
  const yearlyNote = pro.total ? (
    <p className="tnum mt-1.5 text-xs" style={{ color: S.muted }}>
      {t("upgrade.yearlyNote", { total: pro.total, percent: yearlySavingsPercent() })}
    </p>
  ) : null;

  /**
   * The button's silhouette while the plan is still being read.
   *
   * The page used to be a bare "Loading…" through two Supabase round trips —
   * on the money page, on a phone, on a mobile connection. Nothing about the
   * cards depends on those reads, so they render at once; only the button has
   * to wait, because a live checkout link in front of an unread plan is the
   * one thing PlanUnknown exists to prevent. Not a button element: there is
   * nothing for it to do yet, and a disabled button that announces itself as
   * a button invites a tap that answers nothing. The price rides on it so the
   * silhouette still says what a tap will cost once it wakes.
   */
  const skeleton = (cta: string, price: string, primary: boolean, view?: Billing) => (
    <span role="button" aria-disabled="true" aria-busy={!planFailed || undefined} data-billing-view={view}
      className={`${primary ? primaryClass : ghostClass} opacity-60 select-none${unread ? ` ${GUESS_IN}` : ""}`}>
      {cta} · {price} {t("landing.pricing.perMonth")}
    </span>
  );

  /**
   * The room the copy-link block is about to take, held while the plan is read.
   *
   * `buy` draws CopyCheckoutLink under the button once there is an id to put
   * on the link, and the silhouette above had no such block: on a 390px phone
   * the refund promise under Get Pro stood at 403 and then at 520, and the Max
   * card went down the page with it, 117px, the moment the plan landed. That
   * is every signed-in free student on every visit to the page that takes the
   * money, and the line that jumped is the one about getting it back.
   *
   * So the same box is here first: the component's own button and sentence,
   * the same classes and the same two strings, which is what makes it wrap to
   * the same height in every language at every width. It is never seen and
   * never reached. `.payer-reserve` in app/globals.css is `display: none`, and
   * only `html[data-auth="in"]`, the mark app/layout.tsx sets before the first
   * paint when a session is stored, turns it into a hidden box that keeps its
   * room. A stranger is not about to be given the block, and holds nothing.
   * (That mark is asked for again when this page mounts, above: the buyer
   * comes here from /auth by the router, where the script does not run.)
   *
   * Once per paid card and not inside `skeleton`, because Pro draws that twice
   * while the month's copy stands beside the year's. And only while the read
   * is still out: when it fails the buttons stay asleep for good, and when the
   * student turns out to be subscribed or signed out there is no block coming,
   * so in none of those does the card keep an empty gap.
   *
   * The classes are CopyCheckoutLink's, repeated because that file is not this
   * page's to export from; tests/upgrade-payer-reserve.test.ts reads both and
   * fails when they part.
   */
  const payerReserve = !signedOut && plan === null && !planFailed && (
    <div className="payer-reserve" aria-hidden="true">
      <button
        type="button"
        disabled
        className="btn-ghost relative tap mt-3 w-full px-3 py-1.5 text-xs"
        style={{ minHeight: 40 }}
      >
        {t("upgrade.payer.copy")}
      </button>
      <p className="mt-1.5 text-xs leading-relaxed">{t("upgrade.payer.note")}</p>
    </div>
  );

  // Who takes the card, in one line, because the answer is not us. Every
  // button on this page opens lemonsqueezy.com, and a student who has never
  // heard the name meets it at the form — the moment a checkout is most often
  // abandoned. The Terms and Privacy links ride along the way
  // app/auth/page.tsx carries them: one translated sentence with two holes,
  // split here so each hole becomes a link in the reader's own word order.
  //
  // It also says taxes are calculated at checkout. The cards above state
  // PRICE_USD, which is what the store is configured with and not what every
  // reader is charged: Lemon Squeezy is merchant of record, and it adds or
  // extracts VAT/GST by billing country on the form itself. So the total a
  // European reader is asked for is the first number on this journey that
  // differs from the one that sold them, and the sentence has to be true
  // whichever way the store is set — "calculated at checkout" says where the
  // final number appears without claiming which direction it moves.
  // TRUST_LINK and SUPPORT_EMAIL (./tap-sizes) make these three links 44px
  // tall to a thumb without moving a word; ./trust-line keeps each link's words
  // answering for that link where the sentence wraps Terms over Privacy.
  const trustLine = (
    <TrustLine parts={t("upgrade.paymentTrust").split(/(\{terms\}|\{privacy\})/)}
      terms={t("auth.termsOfService")} privacy={t("auth.privacyPolicy")} color={S.muted} />
  );

  // The two answers that belong directly under a buy button: what happens if
  // it was a mistake, and who is handling the card. riskBody leads on the
  // refund and closes on the cancel promise, in that order: the thing standing
  // between a reader and this button is the money, and the cancel flow is what
  // reassures them once they have already decided the money is survivable. It
  // says "email us", so the address is right there — and one tap both opens a
  // composer and copies the address, because a good share of this app's traffic
  // arrives inside an in-app browser where `mailto:` can silently do nothing. A
  // promise with no way to act on it is a smaller promise than it reads. Same
  // words as the landing page, by the shared keys.
  const objections = (
    <>
      <p className="mt-3 text-xs leading-relaxed" style={{ color: S.muted }}>
        <span className="font-semibold" style={{ color: S.text }}>{t("landing.pricing.riskTitle")}</span>{" "}
        {t("landing.pricing.riskBody")}{" "}
        {/* The words a copy ends in, in the reader's own language: this page
            has a translator and components/CopyEmail.tsx does not — it is
            rendered by /terms and /privacy too, which are untranslated legal
            text. Same two strings as every other copy button in the app. */}
        <CopyEmail
          className={SUPPORT_EMAIL}
          style={{ color: S.accent }}
          words={{ ok: t("pack.copied"), failed: t("pack.copyFailed") }}
        />
      </p>
      <p className="mt-2 text-xs leading-relaxed" style={{ color: S.muted }}>{trustLine}</p>
    </>
  );

  // The launch discount, said out loud. lib/checkout.ts puts the code on
  // every checkout URL, so the form has always opened with a lower first
  // payment than the card above it stated, and nothing on this page said so —
  // a price that drops on the next screen reads as a bait-and-switch in
  // reverse, and a discount nobody is told about persuades nobody. One plain
  // sentence, with no deadline, because there is none. It is guarded by the
  // same constant that puts the code on the URL: retire the code and the
  // sentence goes with it, which tests/pricing-truth.test.ts holds.
  //
  // And it says the amount, not just the percentage. "30% off" is arithmetic
  // handed to the reader on the screen where they are deciding, in a currency
  // most of them do not think in; "$13.99" is the same fact already worked out,
  // and it is the strongest true sentence this product owns. The number is
  // computed here from the two tables that decide it — PRICE_USD and
  // DISCOUNT_PERCENT — and reaches the sentence through a hole, because a
  // literal typed into a dictionary is correct until the day a price moves and
  // then wrong in ten languages at once. tests/price-truth.test.ts holds this
  // computation to both tables.
  //
  // The same sentence runs for the year, with "month" changed to "year" and
  // nothing else: the code is one code, it comes off the first payment
  // whichever period that payment covers, and a discount line that said
  // "first month" over a charge covering twelve would be the thing this is
  // here to prevent.
  const discountLine = (usd: number, price: string, key = "upgrade.firstMonth") => {
    const first = launchPriceLabel(usd, price);
    if (!first) return null;
    return (
      <p className="tnum mt-1.5 text-xs" style={{ color: S.primary }}>
        {t(key, { first, percent: DISCOUNT_PERCENT })}
      </p>
    );
  };

  // The anchor line, for one price. Drawn twice while `twin` stands, like the
  // quote below it, because it argues the price the card is showing.
  const anchor = (price: string, view?: Billing) => (
    <p className="tnum mt-3 text-sm font-medium" style={{ color: S.text }} data-billing-view={view}>
      {t("upgrade.anchor", { cards: PLAN_CARDS.pro, price })}
    </p>
  );

  // What a card says it costs: the toggle where there is one, the price, what
  // the year really bills, and the first payment.
  const quote = (p: {
    usd: number; price: string; period: string; paid: boolean;
    switcher?: ReactNode; note?: ReactNode; firstKey?: string;
  }) => (
    <>
      {p.switcher}
      <p className="mt-4 flex items-baseline gap-1.5">
        <span className="font-display tnum text-3xl font-bold" style={{ color: S.text }}>{p.price}</span>
        <span className="text-sm whitespace-nowrap" style={{ color: S.muted }}>{p.period}</span>
      </p>
      {p.note}
      {p.paid && offering && discountLine(p.usd, p.price, p.firstKey)}
    </>
  );

  // `order` is the phone's reading order. The cards stack on a phone, and the
  // stack used to open on Free: a student who tapped Upgrade in the nav was
  // shown the plan they already had, at length, before the one they came for
  // scrolled into view — on the screen most of the ad traffic arrives on.
  // Pro leads on a phone, Max follows, and Free is not a card at all there but
  // the one-line strip after the grid; from `sm` up the row goes back to
  // Free → Pro → Max, the order the landing table uses, so the two tables
  // read the same when they sit side by side. Done as order classes rather
  // than by reordering the array, so the DOM — the tab order, and the order
  // the landing page keeps — does not move.
  //
  // `highlight` is the panel treatment, and `?plan=` moves it: a reader who
  // followed a link about Max should find Max looking like the card they came
  // for. The "Recommended" badge does not move with it — that is this
  // product's own answer to "which one?", and it is Pro's whatever anybody
  // clicked.
  const cards: {
    key: string; name: string; usd: number; price: string; period: string; desc: string;
    features: string[]; highlight: boolean; paid: boolean; cta: ReactNode; order: string; display: string;
    switcher?: ReactNode; note?: ReactNode; firstKey?: string;
    // The same card's quote for the month, while both are drawn. See `twin`.
    twin?: { usd: number; price: string; switcher: ReactNode; firstKey: string };
  }[] = [
    {
      key: "free", usd: PRICE_USD.free,
      name: t("landing.pricing.freeName"), price: t("landing.pricing.priceFree"),
      period: t("landing.pricing.forever"), desc: t("landing.pricing.freeDesc"),
      features: [t("landing.pricing.freeF1"), t("landing.pricing.freeF2"), t("landing.pricing.freeF3"), t("landing.pricing.freeF4"), t("landing.pricing.freeF5"), t("landing.pricing.freeF6"), t("landing.pricing.freeF7"), t("landing.pricing.freeF8")],
      highlight: false, paid: false,
      // The money page owes Free the same account of itself that "/" and
      // /terms give, or the reader discovers on the terms page that Free was
      // better than the page selling against it said. The first-pack rule
      // belongs here most of all: it is the one Free fact that argues for Pro.
      note: (
        <p className="tnum mt-1.5 text-xs" style={{ color: S.muted }}>
          {t("landing.pricing.freeFirstPack", { cards: PLAN_CARDS.pro })}
        </p>
      ),
      order: "order-3 sm:order-none", display: "hidden sm:flex",
      cta: <>{plan === "free" && currentPill}</>,
    },
    {
      key: "pro", usd: pro.usd,
      name: t("landing.pricing.proName"), price: proPrice,
      period: t("landing.pricing.perMonth"), desc: t("landing.pricing.proDesc"),
      features: [t("landing.pricing.proF1"), t("landing.pricing.proF2"), t("landing.pricing.proF3"), t("landing.pricing.proF4"), t("landing.pricing.proF5"), t("landing.pricing.proF6")],
      highlight: featured("pro"), paid: true,
      order: "order-1 sm:order-none", display: "flex",
      // The year is quoted per month, which is the number it is chosen on —
      // and the two lines under it say what is actually charged and when.
      switcher: billingChoice(billing), note: yearlyNote,
      firstKey: pro.firstKey,
      twin: twin ? { usd: twin.usd, price: twin.price, switcher: billingChoice("monthly"), firstKey: twin.firstKey } : undefined,
      cta: (
        <>
          {plan === "pro" && currentPill}
          {!signedOut && plan === null && skeleton(t("landing.pricing.proCta"), proPrice, true, twin ? "yearly" : undefined)}
          {twin && skeleton(t("landing.pricing.proCta"), twin.price, true, "monthly")}
          {guessBuy("pro", proCta, twinCta, primaryClass)}
          {payerReserve}
          {(signedOut || plan === "free") && buy("pro", proCta, primaryClass)}
          {offering && objections}
        </>
      ),
    },
    {
      key: "max", usd: PRICE_USD.max,
      name: t("landing.pricing.maxName"), price: t("landing.pricing.priceMax"),
      period: t("landing.pricing.perMonth"), desc: t("landing.pricing.maxDesc"),
      features: [t("landing.pricing.maxF1"), t("landing.pricing.maxF2"), t("landing.pricing.maxF3"), t("landing.pricing.maxF4"), t("landing.pricing.maxF5"), t("landing.pricing.maxF6"), t("landing.pricing.maxF7")],
      highlight: featured("max"), paid: true,
      order: "order-2 sm:order-none", display: "flex",
      cta: (
        <>
          {plan === "max" && currentPill}
          {!signedOut && plan === null && skeleton(t("landing.pricing.maxCta"), t("landing.pricing.priceMax"), false)}
          {guessBuy("max", maxCta, maxCta, ghostClass)}
          {payerReserve}
          {(signedOut || plan === "free") && buy("max", maxCta, ghostClass)}
          {/* Anybody already paying goes through the portal, which prorates
              what they've already paid — a second checkout charges twice for
              overlapping months. Same rule as the home toolkit and the walls.
              `planRank(plan) < planRank("max")` is false for an unrecognised
              tier too: Infinity outranks Max on purpose, so nothing is offered. */}
          {paying && plan !== null && planRank(plan) < planRank("max") && (
            <NewTabLink href={managePlanUrl(portalUrl)} className={ghostClass}>
              {t("upgradeWall.switchMax")}
            </NewTabLink>
          )}
          {offering && objections}
        </>
      ),
    },
  ];

  return (
    <div className="min-h-screen font-sans" style={{ background: S.bg, color: S.text }}>
      {/* Which copy of Pro's quote is displayed before React has read the
          link — see ./billing-prepaint. Above the cards, so the script has run
          before the first of them is parsed; and only where there is a year,
          because without one the page has a single period to open on. */}
      {YEARLY_AVAILABLE && <style dangerouslySetInnerHTML={{ __html: BILLING_PREPAINT_CSS }} />}
      {YEARLY_AVAILABLE && <script dangerouslySetInnerHTML={{ __html: billingPrepaintScript() }} />}
      {/* Whether the address is finishing a sign-in, before the guessed buy
          links below are painted: with or without a year. */}
      <script dangerouslySetInnerHTML={{ __html: signInPendingScript() }} />
      <nav className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 sm:px-6 py-4 sm:py-6">
        {/* The bar's height on a phone is the tallest thing in it, and the
            only thing in it in the server's HTML is this 36 px mark: the
            controls beside it arrive after hydration, at the 44 px every
            `.btn-ghost` is given under a coarse pointer (app/globals.css). So
            the bar grew 8 px when they landed and the whole page under it
            moved, on every phone, on every visit. The link holds those 44 px
            from the start; a mouse keeps the 36 it had, which its 35 px
            controls never exceeded. */}
        <Link href="/" className="relative tap flex min-w-[36px] shrink-[99] items-center pointer-coarse:min-h-11">
          <span className="flex h-[36px] min-w-0 flex-wrap items-center gap-x-2 overflow-hidden">
            <NavLogo size={36} />
            <span className="whitespace-nowrap font-display text-lg font-bold">Stydra</span>
          </span>
        </Link>
        {/* "My packs" is a promise, and since live#5 this page is read by
            people who have none — it names a route the gate would bounce them
            off. So the nav answers whoever is actually there: the app for a
            session, the sign-in form for a reader who hasn't got one — with
            this page carried on it, so signing in lands back on the prices
            rather than on the dashboard — and
            nothing at all while the read is still out, because a control that
            changes what it says under the reader's thumb is worse than one
            that arrives a tick late. tests/public-exits.test.ts carries the
            /dashboard link as a reviewed exception for exactly this branch. */}
        {userId && (
          <Link href="/dashboard" className="btn-ghost px-4 py-2 text-sm">
            {t("review.dashboardNav")}
          </Link>
        )}
        {/* This page's one nav action used to be "Sign in", which lands on
            "Welcome back" — written for somebody who has been here before.
            Since Wave 1 the reader may never have had an account, and the
            buttons below all send them to signup, so the nav agrees with them
            and keeps sign-in beside it for the returning payer.

            Each on one line from 360 px: "Iniciar sesión" and "Kostenlos
            registrieren" broke in two there, which made the bar 8 px taller
            and took the wordmark out of it, on the page that asks for a card.
            Not at 320, where the two labels side by side are wider than the
            screen in Spanish, French and German and wrapping is what keeps
            the page from scrolling sideways. The narrower padding on a phone
            is what gives the wordmark its room back in four of those cells. */}
        {/* And the same pair in the server's HTML, on the layout's guess, the
            way the cards' buy links are drawn (`guessBuy`). */}
        {(signedOut || unread) && (
          <>
            <Link href={signInHref("/upgrade")} className={`btn-ghost min-w-min px-4 py-2 text-sm max-sm:px-3 min-[360px]:whitespace-nowrap ${signedOut ? "" : GUESS_OUT}`}>
              {t("common.signIn")}
            </Link>
            <Link href={signupPath("/upgrade")} className={`btn-ghost min-w-min px-4 py-2 text-sm max-sm:px-3 min-[360px]:whitespace-nowrap ${signedOut ? "" : GUESS_OUT}`}>
              {t("share.signUpFree")}
            </Link>
          </>
        )}
      </nav>

      <main id="main" tabIndex={-1} className="mx-auto max-w-6xl px-4 sm:px-6 pb-24 pt-3 sm:pt-8">
        <div className="max-w-[var(--measure)]">
          <h1 className="font-display text-3xl sm:text-4xl font-bold" style={{ color: S.text }}>{t("upgrade.title")}</h1>
          {/* The subtitle's promise — one click either way — is repeated under
              every buy button now, so on a phone it gives its rows to the
              button it was delaying. */}
          <p className="hidden sm:block mt-4 max-w-[var(--measure)] text-base leading-relaxed" style={{ color: S.prose }}>{t("upgrade.subtitle")}</p>
          {/* The anchor. The heading says what the money buys and the
              subtitle says who it is for, and nothing said what the price is
              measured against — a number with nothing beside it reads as a
              cost. Built from the plan tables rather than typed: the card
              count is PLAN_CARDS's and the amount is the dictionary's own
              Pro price, the string tests/price-truth.test.ts already holds to
              PRICE_USD — so the sentence cannot say something the cards below
              it do not.

              Which is why it takes `proPrice` and not the monthly label: the
              billing toggle moves what the Pro card charges a month, and an
              anchor pinned to the monthly figure would argue $19.99 against a
              card reading $12.50 on the same screen. The sentence that compares
              the price to an hour of tutoring should compare the price the
              reader is actually looking at — and when they are looking at the
              year, that is the smaller, better number. What the year really
              bills, and when, is the line under the card.

              From `sm` up only. On a phone it is two to five lines between
              the heading and the card, and at 360x620 those lines were what
              pushed Get Pro under the tab bar: the reader saw a price and no
              button. There the same sentence follows the cards instead — see
              the copy after the grid, and tests/upgrade-buy-above-fold.test.ts. */}
          <div className="hidden sm:block">
            {anchor(proPrice, twin ? "yearly" : undefined)}
            {twin && anchor(twin.price, "monthly")}
          </div>
        </div>

        {/* A read that failed leaves the buttons asleep and says so here,
            above the cards rather than instead of them — the retry is the
            point, and it should not cost the reader the prices. */}
        {planFailed && (
          <LoadFailed onRetry={() => { setPlanFailed(false); setReloadKey((k) => k + 1); }} />
        )}

        {/* Said before the buttons and not instead of them. While the AI is
            down a plan bought here fails on its first Generate, and the first
            thing a new payer would write is a refund request; told first, it
            is their call, and the checkout below is untouched.

            In the flow, above the cards, and the cards do not move. The answer
            arrives after the first paint, and a paragraph written here pushed
            Get Pro down by its own height (88 to 151px on a phone) at the
            moment a thumb was on its way there. `noteOn` is `aiDown` with the
            page scrolled by exactly that push (lib/hold-still.ts), so the
            cards stand where they stood and the heading above gives way.

            Not pinned to the screen. A strip fixed to the top lay over this
            page's own top bar, Sign in and Dashboard with it, for as long as
            the outage lasted, and at the bottom there are the tab bar and the
            consent strip. This covers nothing and scrolls away with the page.
            No room is held for it on the days it is not drawn, which
            tests/upgrade-buy-above-fold.test.ts counts in rows. The padding is
            the wrapper's so that its height is the whole of the push. */}
        {noteOn && (
          <div className="pt-5">
            <AiDownNote text={t("upgrade.aiDownNote")} />
          </div>
        )}

        {/* `mt-6` on a phone, where the heading is all that stands above the
            cards now: at 320x568 in Sinhala the last 8px of it were what still
            put the bottom of Get Pro under the tab bar. */}
        <div className="mt-6 grid items-stretch gap-6 sm:mt-12 sm:grid-cols-3 lg:gap-8" ref={cardsBox}>
          {cards.map((p) => (
            <div key={p.key} className={`${p.highlight ? "panel " : ""}p-6 sm:p-7 ${p.display} h-full flex-col ${p.order}`}
              style={p.highlight ? { borderColor: TINT_BORDER } : { borderTop: LINE }}>
              {/* Fixed-height header block so feature lists start at the same Y across cards */}
              <div className="order-1 sm:min-h-[10.5rem]">
                <div className="flex items-baseline justify-between gap-3">
                  <h2 className="text-lg font-semibold" style={{ color: S.text }}>{p.name}</h2>
                  {p.key === "pro" && (
                    <span className="label" style={{ color: S.primary }}>{t("landing.pricing.mostPopular")}</span>
                  )}
                </div>
                {/* `contents`, so the wrapper is not a box and the quote lays
                    out exactly as it did without one. It is always here — a
                    toggle that was pressed must not be remounted under the
                    finger that pressed it — and is marked only while the
                    month's copy stands beside it. */}
                <div className="contents" data-billing-view={p.twin ? "yearly" : undefined}>
                  {quote(p)}
                </div>
                {p.twin && (
                  <div className="contents" data-billing-view="monthly">
                    {quote({ ...p, ...p.twin, note: null })}
                  </div>
                )}
                <p className="hidden sm:block mt-3 text-sm leading-relaxed" style={{ color: S.prose }}>{p.desc}</p>
              </div>
              {/* On a phone the description follows the button, as the list
                  does: the quote is what the button is pressed on, and the
                  sentence about who the plan is for was the last thing between
                  it and the tab bar. `order-3` like the list, and written
                  before it, so it reads first of the two. */}
              <p className="sm:hidden order-3 mt-5 text-sm leading-relaxed" style={{ color: S.prose }}>{p.desc}</p>
              {/* On a phone the list comes after the button — see the docblock. */}
              <ul className="order-3 sm:order-2 mt-5 flex-1 space-y-2.5 text-sm sm:mt-6" style={{ color: S.text }}>
                {p.features.map((f) => (
                  <li key={f} className="flex gap-2.5">
                    <Icon name="check" aria-hidden size={15} weight={2.25} color="var(--primary)" className="mt-0.5 shrink-0" />
                    {f}
                  </li>
                ))}
              </ul>
              <div className="order-2 sm:order-3">{p.cta}</div>
            </div>
          ))}

          {/* Free, on a phone: one line, and only for the student it is true
              of. The full card is six bullets of what they already have, which
              on a 600px-tall screen is a page of scrolling between Max and the
              end; what the line has to say is the quota they are up against,
              in the plan tables' own numbers. */}
          {/* The stranger gets the same line, in the third person. Wave 1
              opened this page to people with no account, and the two halves of
              the phone layout disagreed about them: the Free card is display-
              gated off below 640px because this strip was meant to cover it,
              but the strip only ever rendered for a signed-in free user. A
              signed-out phone got neither, and then read "Everything in Free,
              plus:" with no Free anywhere on the page. */}
          {(plan === "free" || signedOut) && (
            <p className="tnum sm:hidden order-3 rounded-lg px-4 py-3 text-center text-sm" style={{ border: LINE, color: S.muted }}>
              {signedOut
                ? t("upgrade.freeStripOut", { packs: PLAN_PACK_QUOTA.free, cards: PLAN_CARDS.free, first: PLAN_CARDS.pro })
                : t("upgrade.freeStrip", { packs: PLAN_PACK_QUOTA.free, cards: PLAN_CARDS.free })}
            </p>
          )}
        </div>

        {/* The anchor, on a phone: after the cards rather than above them, so
            the button is on the first screen and the sentence that weighs the
            price is still the next thing read. The same two calls as above,
            so the year's and the month's copies keep their `data-billing-view`
            and the prepaint stylesheet decides between them here too. */}
        <div className="sm:hidden mt-3">
          {anchor(proPrice, twin ? "yearly" : undefined)}
          {twin && anchor(twin.price, "monthly")}
        </div>

        {/* The cards above sell packs, tutoring and more as "Unlimited", and
            nothing on this page said what bounds it: the fair-use paragraph
            was in /terms with no link to it. One line, the whole sentence as the link, same tab —
            it is our own page, not a checkout. `min-h-11` makes the row the
            44px target; the text stays text-xs and centred in it.
            tests/unlimited-discloses-fair-use.test.ts. */}
        <p className="mt-4 text-center sm:mt-6">
          <Link
            href="/terms#fair-use"
            className="inline-flex min-h-11 items-center text-xs underline underline-offset-4"
            style={{ color: S.muted }}
          >
            {t("upgrade.fairUseNote")}
          </Link>
        </p>

        {/* The two questions a payment screen is actually holding, in the words
            the landing page already answers them with. This page carried none:
            three cards, an anchor line and two objection lines per button, and
            a reader who wanted to know whether they could get back out had to
            leave to find out. Mapped over the shared list rather than naming
            the keys — see lib/faq.ts, and "nobody has started a second FAQ
            list" in tests/faq.test.ts for what naming them costs.

            No testimonials, here or anywhere: there are no real users to quote
            and an invented quote is the first thing a sceptical student spots.
            app/landing-page.tsx says the same in its own words. */}
        <dl className="rows mx-auto mt-14 max-w-3xl" style={{ borderTop: LINE, borderBottom: LINE }}>
          {CHECKOUT_FAQ.map((f) => (
            <div key={f.n} className="grid gap-2 py-6 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] sm:gap-8">
              <dt className="text-base font-semibold" style={{ color: S.text }}>
                {t(f.qKey)}
              </dt>
              <dd className="text-[15px] leading-relaxed" style={{ color: S.prose }}>
                {t(f.aKey)}
              </dd>
            </div>
          ))}
        </dl>

        {paying && (
          <>
            <p className="mt-6 text-center text-sm" style={{ color: S.muted }}>
              <NewTabLink href={managePlanUrl(portalUrl)} className="font-medium underline underline-offset-4" style={{ color: S.text }}>
                {t("profile.manageSub")}
              </NewTabLink>
            </p>
            {/* What the press actually does, when the stored portal link has
                aged out — which is most days, because Lemon Squeezy signs it
                for about twenty-four hours and only a subscription webhook
                replaces one. The form it lands on asks for an email address
                and mails back a link, and a subscriber who was told "cancel
                any time" and then met a login form reads it as a wall. Said
                before the tap rather than after it. This is also the sentence
                the switch-to-Max button in the pricing card above is relying
                on — both render only for a subscriber, so the page says it
                once rather than under each link. */}
            <BillingHint portalUrl={portalUrl} className="mt-2 text-center text-xs" />
          </>
        )}
      </main>
    </div>
  );
}
