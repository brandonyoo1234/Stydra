"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { supabase } from "@/lib/supabase";
import { S } from "@/lib/theme-tokens";
import { NavLogo } from "@/components/NavLogo";
import { useI18n } from "@/app/language-provider";
import { readProfile } from "@/lib/profile";
import { PLAN_CARDS, PLAN_PACK_QUOTA, PRICE_USD, planRank } from "@/lib/plan";
import { DISCOUNT_PERCENT, managePlanUrl } from "@/lib/checkout";
import { CheckoutLink, CopyCheckoutLink } from "@/components/CheckoutLink";
import { CopyEmail } from "@/components/CopyEmail";
import LoadFailed from "@/components/LoadFailed";
import { NewTabLink } from "@/components/NewTabLink";
import { isSessionOutage } from "@/lib/supabase-errors";
import { usePlanRefresh } from "@/lib/use-plan-refresh";
import { useFunnelOnce } from "@/lib/use-funnel";
import { Icon } from "@/components/Icon";

const TINT = "color-mix(in srgb, var(--primary) 10%, transparent)";
const TINT_BORDER = "color-mix(in srgb, var(--primary) 35%, transparent)";

/**
 * What the buyer's first payment actually comes to, written the way this
 * locale writes the price above it.
 *
 * Two things had to stay where they already live. The *amount* belongs to
 * lib/plan.ts and lib/checkout.ts — PRICE_USD times whatever DISCOUNT_PERCENT
 * is on the day, so retiring LAUNCH30 retires the sentence with it and moving
 * a price moves this number in ten languages at once. The *notation* belongs
 * to the translator: "$7.99", "7,99 $" and "US$ 7,99" are all correct in the
 * language that wrote them, and tests/price-truth.test.ts exists precisely
 * because Intl's own currency format matches none of the three in half these
 * locales. So this does not format a price at all — it takes the localised
 * label the card is already showing and swaps the numeral inside it, which
 * keeps the symbol, its side, the spacing and the decimal mark that locale
 * chose, and changes only the digits.
 *
 * Rounded to the nearest cent, which is the same figure the store reaches:
 * Lemon Squeezy takes the percentage off the amount in cents and rounds there,
 * so 30% of 799 is 240 and the form opens at 559 — the number this prints.
 *
 * Null, not a fallback string, in the three cases where there is nothing true
 * to say: no discount configured, a free plan, or a label whose price is not
 * written in digits. The caller renders nothing rather than a sentence it
 * cannot stand behind.
 */
function firstPayment(usd: number, label: string): string | null {
  if (DISCOUNT_PERCENT <= 0 || usd <= 0) return null;
  const written = label.match(/\d+(?:[.,]\d+)?/);
  if (!written) return null;
  const mark = written[0].includes(",") ? "," : ".";
  const discounted = Math.round(usd * (100 - DISCOUNT_PERCENT)) / 100;
  return label.replace(written[0], discounted.toFixed(2).replace(".", mark));
}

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
  // Someone who pays in the checkout tab comes back to this one: the card
  // flips to "your current plan" instead of keeping a live buy button up.
  usePlanRefresh(userId, plan, setPlan);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (!alive) return;
      // Signed out is handled globally: this route is in PROTECTED_ROUTES and
      // the gate in app/loading-wrapper.tsx sends it to /auth. A session read
      // that failed is a different sentence — offer the retry, not the wall.
      if (!userData.user) {
        if (isSessionOutage(userError)) {
          console.error("[upgrade] couldn't read the session:", userError);
          setPlanFailed(true);
        }
        return;
      }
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

  // The denominator for pricing-page→checkout. Only when an offer is actually
  // drawn: a subscriber looking at their own plan is not an upgrade nobody
  // took — same rule as components/UpgradeWall.
  useFunnelOnce("upgrade_shown", plan === "free", { userId: userId ?? undefined });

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
  const offering = plan === null || plan === "free";

  /** The pill a card wears instead of a buy button, when the viewer owns it. */
  const currentPill = (
    <div className="mt-5 sm:mt-7 rounded-full px-6 py-3 text-sm text-center font-medium"
      style={{ background: TINT, border: `1px solid ${TINT_BORDER}`, color: S.primary }}>
      {t("upgrade.currentPlan")}
    </div>
  );

  // One primary button on the page, and it is Pro's. A student arriving with
  // one pack and a quota in sight is choosing between Free and Pro; two
  // identical glowing buttons made Max look like a coin-flip rather than the
  // bigger plan, so Max wears the outline the landing page gives its secondary
  // actions and keeps the same size and position.
  const ctaBase = "mt-5 sm:mt-7 rounded-full px-6 py-3 text-sm text-center block transition";
  const primaryClass = `${ctaBase} btn-glow`;
  const primaryStyle = { background: S.primary, color: S.primaryDark, fontWeight: 600 } as const;
  const ghostClass = `${ctaBase} btn-ghost`;
  const ghostStyle = { fontWeight: 600 } as const;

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
  const skeleton = (cta: string, price: string, primary: boolean) => (
    <span role="button" aria-disabled="true" aria-busy={!planFailed || undefined}
      className={`${ctaBase} opacity-60 select-none`}
      style={primary ? primaryStyle : { border: `1px solid ${S.border}`, color: S.accent, ...ghostStyle }}>
      {cta} · {price} {t("landing.pricing.perMonth")}
    </span>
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
  const trustLine = t("upgrade.paymentTrust").split(/(\{terms\}|\{privacy\})/).map((part, i) =>
    part === "{terms}" ? (
      <Link key={i} href="/terms" className="underline transition hover:opacity-70" style={{ color: S.muted }}>{t("auth.termsOfService")}</Link>
    ) : part === "{privacy}" ? (
      <Link key={i} href="/privacy" className="underline transition hover:opacity-70" style={{ color: S.muted }}>{t("auth.privacyPolicy")}</Link>
    ) : (
      <span key={i}>{part}</span>
    ),
  );

  // The two answers that belong directly under a buy button: what happens if
  // it was a mistake, and who is handling the card. riskBody leads on the
  // refund and closes on the cancel promise, in that order: the thing standing
  // between a reader and this button is the money, and the cancel flow is what
  // reassures them once they have already decided the money is survivable. It
  // says "email us", so the address is right there, one tap to copy — a
  // promise with no way to act on it is a smaller promise than it reads. Same
  // words as the landing page, by the shared keys.
  const objections = (
    <>
      <p className="mt-3 text-xs leading-relaxed" style={{ color: S.muted }}>
        <span style={{ color: S.text, fontWeight: 600 }}>{t("landing.pricing.riskTitle")}</span>{" "}
        {t("landing.pricing.riskBody")}{" "}
        <CopyEmail className="relative tap text-xs" style={{ color: S.accent }} />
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
  // most of them do not think in; "$5.59" is the same fact already worked out,
  // and it is the strongest true sentence this product owns. The number is
  // computed here from the two tables that decide it — PRICE_USD and
  // DISCOUNT_PERCENT — and reaches the sentence through a hole, because a
  // literal typed into a dictionary is correct until the day a price moves and
  // then wrong in ten languages at once. tests/price-truth.test.ts holds this
  // computation to both tables.
  const discountLine = (usd: number, price: string) => {
    const first = firstPayment(usd, price);
    if (!first) return null;
    return (
      <p className="mt-1.5 text-xs" style={{ color: S.primary }}>
        {t("upgrade.firstMonth", { first, percent: DISCOUNT_PERCENT })}
      </p>
    );
  };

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
  const cards: {
    key: string; name: string; usd: number; price: string; period: string; desc: string;
    features: string[]; highlight: boolean; paid: boolean; cta: ReactNode; order: string; display: string;
  }[] = [
    {
      key: "free", usd: PRICE_USD.free,
      name: t("landing.pricing.freeName"), price: t("landing.pricing.priceFree"),
      period: t("landing.pricing.forever"), desc: t("landing.pricing.freeDesc"),
      features: [t("landing.pricing.freeF1"), t("landing.pricing.freeF2"), t("landing.pricing.freeF3"), t("landing.pricing.freeF4"), t("landing.pricing.freeF5"), t("landing.pricing.freeF6")],
      highlight: false, paid: false,
      order: "order-3 sm:order-none", display: "hidden sm:flex",
      cta: <>{plan === "free" && currentPill}</>,
    },
    {
      key: "pro", usd: PRICE_USD.pro,
      name: t("landing.pricing.proName"), price: t("landing.pricing.pricePro"),
      period: t("landing.pricing.perMonth"), desc: t("landing.pricing.proDesc"),
      features: [t("landing.pricing.proF1"), t("landing.pricing.proF2"), t("landing.pricing.proF3"), t("landing.pricing.proF4"), t("landing.pricing.proF5"), t("landing.pricing.proF6")],
      highlight: true, paid: true,
      order: "order-1 sm:order-none", display: "flex",
      cta: (
        <>
          {plan === "pro" && currentPill}
          {plan === null && skeleton(t("landing.pricing.proCta"), t("landing.pricing.pricePro"), true)}
          {plan === "free" && (
            <>
              <CheckoutLink plan="pro" userId={userId} email={email} className={primaryClass} style={primaryStyle}>
                {t("landing.pricing.proCta")}
              </CheckoutLink>
              {/* The student under 18 and the person holding the card are
                  usually not the same person, and until now this page had
                  no way to get one to the other: both buttons above take
                  *this* device to the form. The link already works from
                  someone else’s phone — lib/checkout.ts attaches the
                  buyer’s id to it and the webhook upgrades that account —
                  so this exposes a capability rather than adding one.
                  Only once the id is read: a payment link without it is a
                  charge that lands on nobody, and it would leave the
                  device in a message we cannot take back. */}
              {userId && (
                <CopyCheckoutLink plan="pro" userId={userId} email={email}
                  label={t("upgrade.payer.copy")} copied={t("upgrade.payer.copied")}
                  failed={t("upgrade.payer.failed")} note={t("upgrade.payer.note")} />
              )}
            </>
          )}
          {offering && objections}
        </>
      ),
    },
    {
      key: "max", usd: PRICE_USD.max,
      name: t("landing.pricing.maxName"), price: t("landing.pricing.priceMax"),
      period: t("landing.pricing.perMonth"), desc: t("landing.pricing.maxDesc"),
      features: [t("landing.pricing.maxF1"), t("landing.pricing.maxF2"), t("landing.pricing.maxF3"), t("landing.pricing.maxF4"), t("landing.pricing.maxF5"), t("landing.pricing.maxF6"), t("landing.pricing.maxF7")],
      highlight: false, paid: true,
      order: "order-2 sm:order-none", display: "flex",
      cta: (
        <>
          {plan === "max" && currentPill}
          {plan === null && skeleton(t("landing.pricing.maxCta"), t("landing.pricing.priceMax"), false)}
          {plan === "free" && (
            <>
              <CheckoutLink plan="max" userId={userId} email={email} className={ghostClass} style={ghostStyle}>
                {t("landing.pricing.maxCta")}
              </CheckoutLink>
              {/* The student under 18 and the person holding the card are
                  usually not the same person, and until now this page had
                  no way to get one to the other: both buttons above take
                  *this* device to the form. The link already works from
                  someone else’s phone — lib/checkout.ts attaches the
                  buyer’s id to it and the webhook upgrades that account —
                  so this exposes a capability rather than adding one.
                  Only once the id is read: a payment link without it is a
                  charge that lands on nobody, and it would leave the
                  device in a message we cannot take back. */}
              {userId && (
                <CopyCheckoutLink plan="max" userId={userId} email={email}
                  label={t("upgrade.payer.copy")} copied={t("upgrade.payer.copied")}
                  failed={t("upgrade.payer.failed")} note={t("upgrade.payer.note")} />
              )}
            </>
          )}
          {/* Anybody already paying goes through the portal, which prorates
              what they've already paid — a second checkout charges twice for
              overlapping months. Same rule as the home toolkit and the walls.
              `planRank(plan) < planRank("max")` is false for an unrecognised
              tier too: Infinity outranks Max on purpose, so nothing is offered. */}
          {paying && plan !== null && planRank(plan) < planRank("max") && (
            <NewTabLink href={managePlanUrl(portalUrl)} className={ghostClass} style={ghostStyle}>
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
      <nav className="mx-auto flex max-w-6xl items-center justify-between px-4 sm:px-6 py-4 sm:py-6">
        <Link href="/" className="flex items-center gap-2">
          <NavLogo size={36} />
          <span className="text-lg sm:text-xl font-semibold tracking-tight">Stydra</span>
        </Link>
        <Link href="/dashboard" className="rounded-full px-3 sm:px-4 py-2 text-sm font-medium transition"
          style={{ border: `1px solid ${S.border}`, color: S.accent }}>{t("review.dashboardNav")}</Link>
      </nav>

      <main id="main" tabIndex={-1} className="mx-auto max-w-6xl px-4 sm:px-6 pb-24 pt-3 sm:pt-8">
        <div className="text-center mb-4">
          <p className="text-xs font-medium uppercase tracking-[0.2em] mb-2 sm:mb-4" style={{ color: S.primary }}>{t("landing.pricing.eyebrow")}</p>
          <h1 className="font-display text-3xl sm:text-5xl font-bold text-balance" style={{ color: S.text }}>{t("upgrade.title")}</h1>
          {/* The subtitle's promise — one click either way — is repeated under
              every buy button now, so on a phone it gives its rows to the
              button it was delaying. */}
          <p className="hidden sm:block mt-4 text-sm sm:text-base max-w-xl mx-auto leading-relaxed" style={{ color: S.muted }}>{t("upgrade.subtitle")}</p>
          {/* The anchor. The heading says what the money buys and the
              subtitle says who it is for, and nothing said what the price is
              measured against — a number with nothing beside it reads as a
              cost. Built from the plan tables rather than typed: the card
              count is PLAN_CARDS's and the amount is the dictionary's own
              Pro price, the string tests/price-truth.test.ts already holds to
              PRICE_USD — so the sentence cannot say something the cards below
              it do not. */}
          <p className="mt-3 text-sm max-w-xl mx-auto" style={{ color: S.accent }}>
            {t("upgrade.anchor", { cards: PLAN_CARDS.pro, price: t("landing.pricing.pricePro") })}
          </p>
        </div>

        {/* A read that failed leaves the buttons asleep and says so here,
            above the cards rather than instead of them — the retry is the
            point, and it should not cost the reader the prices. */}
        {planFailed && (
          <LoadFailed onRetry={() => { setPlanFailed(false); setReloadKey((k) => k + 1); }} />
        )}

        <div className="mt-6 sm:mt-10 grid gap-5 sm:grid-cols-3 items-stretch">
          {cards.map((p) => (
            <div key={p.key} className={`rounded-2xl p-5 sm:p-7 ${p.display} flex-col h-full relative ${p.order}`}
              style={{
                background: S.surface,
                border: `1px solid ${p.highlight ? "var(--primary)" : S.border}`,
                boxShadow: p.highlight ? "0 0 56px -18px color-mix(in srgb, var(--primary) 45%, transparent)" : undefined,
              }}>
              {p.highlight && (
                <div className="absolute -top-3 left-1/2 -translate-x-1/2 rounded-full px-3 py-1 text-xs whitespace-nowrap"
                  style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>{t("landing.pricing.mostPopular")}</div>
              )}
              {/* Fixed-height header block so feature lists start at the same Y across cards */}
              <div className="order-1 sm:min-h-[10.5rem]">
                <h2 className="text-base font-semibold" style={{ color: S.text }}>{p.name}</h2>
                <div className="mt-3 flex items-end gap-1.5">
                  <span className="font-display text-4xl font-bold" style={{ color: p.highlight ? S.primary : S.text }}>{p.price}</span>
                  <span className="text-sm mb-1 whitespace-nowrap" style={{ color: S.muted }}>{p.period}</span>
                </div>
                {p.paid && offering && discountLine(p.usd, p.price)}
                <p className="mt-2 text-sm leading-relaxed" style={{ color: S.muted }}>{p.desc}</p>
              </div>
              {/* On a phone the list comes after the button — see the docblock. */}
              <ul className="order-3 sm:order-2 mt-5 sm:mt-6 space-y-2.5 flex-1">
                {p.features.map((f) => (
                  <li key={f} className="flex items-start gap-2.5 text-sm" style={{ color: S.accent }}>
                    <Icon name="check" weight={2.25} aria-hidden size={15} color="var(--primary)" className="mt-0.5 shrink-0" /> {f}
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
          {plan === "free" && (
            <p className="sm:hidden order-3 rounded-2xl px-5 py-3 text-sm text-center" style={{ border: `1px solid ${S.border}`, color: S.muted }}>
              {t("upgrade.freeStrip", { packs: PLAN_PACK_QUOTA.free, cards: PLAN_CARDS.free })}
            </p>
          )}
        </div>

        {paying && (
          <p className="mt-6 text-center text-sm" style={{ color: S.muted }}>
            <NewTabLink href={managePlanUrl(portalUrl)} className="underline" style={{ color: S.accent }}>
              {t("profile.manageSub")}
            </NewTabLink>
          </p>
        )}
      </main>
    </div>
  );
}
