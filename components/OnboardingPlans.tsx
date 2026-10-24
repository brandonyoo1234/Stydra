"use client";

import type { ReactNode } from "react";
import { S } from "@/lib/theme-tokens";
import { useI18n } from "@/app/language-provider";
import { CheckoutLink } from "@/components/CheckoutLink";
import { CheckoutTrust } from "@/components/CheckoutTrust";
import { YearlyAlt } from "@/components/YearlyAlt";
import { AiDownNote } from "@/components/AiDownNote";
import { Icon } from "@/components/Icon";
import { DISCOUNT_PERCENT, type PaidPlan } from "@/lib/checkout";
import { launchPriceLabel, PRICE_KEY } from "@/lib/launch-price";
import { PLAN_CARDS, PRICE_USD } from "@/lib/plan";
import { useFunnelOnce } from "@/lib/use-funnel";
import { useAiDown, useOfferVerdict } from "@/lib/use-ai-health";

/**
 * The surface label, on the impression and on every checkout this panel opens,
 * so onboarding's plans step is told apart from the home's and the walls' in
 * `funnel_events.refusal_code`.
 */
export const SURFACE = "onboarding_plans";

const TINT = "color-mix(in srgb, var(--primary) 10%, transparent)";
const TINT_BORDER = "color-mix(in srgb, var(--primary) 35%, transparent)";

/**
 * What the parts of a card that sell are drawn as, on what the panel has been
 * told so far.
 *
 * - "draw": the offer is clear. The buttons are there and work.
 * - "hold": nothing is known yet. Every account reaching this step for the
 *   first time in its tab is here until /api/health/ai answers or
 *   OFFER_PATIENCE_MS runs out, since only /try asks the route earlier and the
 *   kept answer is per tab. The parts are laid out but invisible and inert, so
 *   the answer moves nothing: on a phone the cards stack Pro, Max, Free, and
 *   Pro's button, yearly line and trust block arriving late pushed both cards
 *   under it down by their height. Inert, so nothing in the hold can be
 *   pressed, focused or read out.
 * - "none": the AI is down. The buy parts go and the cards and the outage
 *   note stay; that one change of height is the outage being said.
 */
export type OfferShape = "draw" | "hold" | "none";

export function offerShape(clear: boolean, aiDown: boolean): OfferShape {
  if (clear) return "draw";
  return aiDown ? "none" : "hold";
}

/**
 * One wrapper for every selling part, so the hold and the outage are decided
 * in one place. The wrapper is drawn in "draw" too, so the parts keep the same
 * element from hold to draw and are not mounted twice.
 */
export function Offer({ shape, children }: { shape: OfferShape; children: ReactNode }) {
  if (shape === "none") return null;
  const held = shape === "hold";
  return (
    <div data-offer={shape} inert={held} aria-hidden={held || undefined} className={held ? "invisible" : undefined}>
      {children}
    </div>
  );
}

/**
 * The plans, once, between a new account saving its name and its first pack.
 *
 * Before this, a new account went from the name form to step 2 (or to the pack
 * /claim saved for it) without a price anywhere on its way: the home waits for
 * a pack before it sells, /upload hides its offer on the first free pack, and
 * the pack page counts its offer only once it scrolls into view. Most accounts
 * stop at one pack, so most never saw what Pro is.
 *
 * Three cards and a way past them. Free is the plan they are on and says what
 * it keeps, the first pack at Pro's size included, so staying free never reads
 * as a loss. The buy buttons are CheckoutLinks with the account attached and
 * go when the AI is down (a plan bought today would open on failing
 * features), and until the health check answers they are held in place,
 * unseen (`offerShape`); the cards and "Continue with Free" stay. Every figure comes from
 * the price tables through the translator's own label: none is typed here.
 *
 * "Continue with Free" is small but plainly a button, 44px tall, and sits in a
 * bar pinned to the bottom of the screen, so it is on screen at any height
 * without scrolling for it.
 */
export default function OnboardingPlans({
  userId,
  email,
  onContinue,
}: {
  userId: string;
  email?: string | null;
  onContinue: () => void;
}) {
  const { t } = useI18n();
  const { clear, counted } = useOfferVerdict(true);
  const aiDown = useAiDown(true);
  const shape = offerShape(clear, aiDown);
  useFunnelOnce("upgrade_shown", counted, { userId, email: email ?? undefined, refusalCode: "onboarding_plans" });

  const firstLine = (usd: number, plan: PaidPlan) => {
    const first = launchPriceLabel(usd, t(PRICE_KEY[plan]));
    if (!first) return null;
    return (
      <p className="tnum mt-1 text-xs" style={{ color: S.primary }}>
        {t("upgrade.firstMonth", { first, percent: DISCOUNT_PERCENT })}
      </p>
    );
  };

  const features = (lines: string[]) => (
    <ul className="mt-3 space-y-1.5 text-sm" style={{ color: S.prose }}>
      {lines.map((line) => (
        <li key={line} className="flex items-start gap-2">
          <Icon name="check" size={16} aria-hidden style={{ color: S.primary, flexShrink: 0, marginTop: 2 }} />
          <span>{line}</span>
        </li>
      ))}
    </ul>
  );

  const pill = (text: string) => (
    <span className="rounded-full px-2.5 py-0.5 text-xs font-medium"
      style={{ background: TINT, border: `1px solid ${TINT_BORDER}`, color: S.primary }}>
      {text}
    </span>
  );

  const price = (label: string, period: string) => (
    <p className="mt-2 flex items-baseline gap-1.5">
      <span className="font-display tnum text-2xl font-bold" style={{ color: S.text }}>{label}</span>
      <span className="text-sm whitespace-nowrap" style={{ color: S.muted }}>{period}</span>
    </p>
  );

  return (
    <main id="main" tabIndex={-1} data-onboarding-plans
      className="min-h-[100dvh] font-sans flex flex-col"
      style={{ background: S.bg, color: S.text }}>
      <div className="mx-auto w-full max-w-4xl flex-1 px-4 pt-6 pb-4 sm:px-6 sm:pt-10">
        <div className="flex items-center justify-center gap-2 mb-4">
          <div className="h-1.5 w-8 rounded-full" style={{ background: S.primary }} />
          <div className="h-1.5 w-8 rounded-full" style={{ background: S.border }} />
        </div>
        <h1 className="text-center font-display text-2xl sm:text-4xl font-bold" style={{ color: S.text }}>
          {t("onboarding.plansHeading")}
        </h1>
        <p className="mx-auto mt-2 max-w-[var(--measure)] text-center text-sm sm:text-base leading-relaxed" style={{ color: S.prose }}>
          {t("onboarding.plansSub")}
        </p>

        {aiDown && <AiDownNote className="mx-auto mt-4 max-w-[var(--measure)] text-center" text={t("upgrade.aiDownNote")} />}

        <div className="mt-5 grid gap-3 sm:grid-cols-3 sm:gap-4">
          {/* Pro first on a phone: it is the card the step is for, and the
              one that has to be on the first screen. Free closes the list. */}
          <section className="panel order-3 p-4 sm:order-none sm:p-5" aria-labelledby="plans-free">
            <div className="flex items-center justify-between gap-2">
              <h2 id="plans-free" className="font-display text-lg font-bold">{t("landing.pricing.freeName")}</h2>
              {pill(t("upgrade.currentPlan"))}
            </div>
            {price(t("landing.pricing.priceFree"), t("landing.pricing.forever"))}
            <p className="tnum mt-1 text-xs" style={{ color: S.muted }}>
              {t("landing.pricing.freeFirstPack", { cards: PLAN_CARDS.pro })}
            </p>
            {features([t("landing.pricing.freeF1"), t("landing.pricing.freeF2"), t("landing.pricing.freeF3")])}
          </section>

          <section className="panel order-1 p-4 sm:order-none sm:p-5" aria-labelledby="plans-pro"
            style={{ borderColor: TINT_BORDER, boxShadow: `0 0 0 1px ${TINT_BORDER}` }}>
            <div className="flex items-center justify-between gap-2">
              <h2 id="plans-pro" className="font-display text-lg font-bold">{t("landing.pricing.proName")}</h2>
              {pill(t("landing.pricing.mostPopular"))}
            </div>
            {price(t(PRICE_KEY.pro), t("landing.pricing.perMonth"))}
            <Offer shape={shape}>{firstLine(PRICE_USD.pro, "pro")}</Offer>
            {features([t("landing.pricing.proF3"), t("landing.pricing.proF2"), t("landing.pricing.proF5")])}
            <Offer shape={shape}>
              <CheckoutLink plan="pro" userId={userId} email={email} surface={SURFACE}
                className="btn-glow mt-4 flex w-full min-h-11 items-center justify-center px-4 py-2.5 text-sm">
                {t("landing.pricing.proCta")}
              </CheckoutLink>
              <YearlyAlt surface={SURFACE} userId={userId} email={email}
                className="mt-3 flex min-h-11 w-full items-center justify-center text-center text-sm underline underline-offset-4" />
              <CheckoutTrust plan="pro" className="mt-3" />
            </Offer>
          </section>

          <section className="panel order-2 p-4 sm:order-none sm:p-5" aria-labelledby="plans-max">
            <h2 id="plans-max" className="font-display text-lg font-bold">{t("landing.pricing.maxName")}</h2>
            {price(t(PRICE_KEY.max), t("landing.pricing.perMonth"))}
            <Offer shape={shape}>{firstLine(PRICE_USD.max, "max")}</Offer>
            {features([t("landing.pricing.maxF2"), t("landing.pricing.maxF3"), t("landing.pricing.maxF4")])}
            <Offer shape={shape}>
              <CheckoutLink plan="max" userId={userId} email={email} surface={SURFACE}
                className="btn-ghost mt-4 flex w-full min-h-11 items-center justify-center px-4 py-2.5 text-sm">
                {t("landing.pricing.maxCta")}
              </CheckoutLink>
            </Offer>
          </section>
        </div>
      </div>

      {/* Pinned, so the way past the prices is on screen at any height and in
          any language without scrolling to find it. Small and plain: a text
          button, not a second call to action, but labelled for what it does. */}
      <div className="sticky bottom-0 border-t px-4 pt-2.5 text-center"
        style={{ background: S.bg, borderColor: S.border, paddingBottom: "calc(10px + var(--safe-bottom))" }}>
        <button type="button" data-stay-free onClick={onContinue}
          className="btn-ghost mx-auto min-h-11 w-full max-w-sm px-4 text-sm font-medium"
          style={{ color: S.text }}>
          {t("onboarding.plansStayFree")}
        </button>
      </div>
    </main>
  );
}
