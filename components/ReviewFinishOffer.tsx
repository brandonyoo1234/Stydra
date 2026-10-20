"use client";

import { useEffect, useRef, useState } from "react";
import { S } from "@/lib/theme-tokens";
import { useI18n } from "@/app/language-provider";
import { CheckoutLink } from "@/components/CheckoutLink";
import { YearlyAlt } from "@/components/YearlyAlt";
import { DISCOUNT_PERCENT } from "@/lib/checkout";
import { firstPaymentOf } from "@/lib/launch-price";
import { PLAN_CARDS } from "@/lib/plan";
import { useFunnelOnce } from "@/lib/use-funnel";
import { useOfferVerdict } from "@/lib/use-ai-health";

/** The offer's label in checkout_intent and upgrade_shown rows. */
export const SURFACE = "review_finish";

/**
 * One Pro offer at the bottom of the daily review's finish.
 *
 * Every reminder sends a returning student to /review, so a free student who
 * finishes a second session there is the strongest buy signal this app gets,
 * and that screen named no price. This is the one line it now carries: what
 * Pro adds (the numbers from PLAN_CARDS, never typed), the Pro button and the
 * year under it. The page decides who is offered it (a free plan read, no
 * purchase pending); ReviewSession decides when (a finish with ratings kept,
 * never a pause), and draws it under the way back so nothing above moves.
 *
 * Drawn on `clear`, counted on `counted`, as the pack page's ProOffer: the
 * health route asked only now that it would be drawn, and nothing on screen
 * until it has answered or the patience has run out. The impression is
 * counted once, when the line has been on screen, with the same 80px bottom
 * margin ProOffer uses; never on mount below the fold.
 */
export function ReviewFinishOffer({ userId, email }: { userId: string; email: string | null }) {
  const { t } = useI18n();
  const price = t("landing.pricing.pricePro");
  const first = firstPaymentOf("pro", price);
  const { clear, counted } = useOfferVerdict(true);
  const box = useRef<HTMLElement | null>(null);
  const [seen, setSeen] = useState(false);
  // No IntersectionObserver (an old browser, a test renderer): counted once
  // the verdict is in rather than never, as on the pack page.
  const noObserver = typeof IntersectionObserver === "undefined";
  useFunnelOnce("upgrade_shown", seen || (counted && noObserver),
    { userId, email: email ?? undefined, refusalCode: SURFACE });

  useEffect(() => {
    const el = box.current;
    if (!el || !counted || noObserver) return;
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      io.disconnect();
      setSeen(true);
    }, { rootMargin: "0px 0px -80px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [counted, noObserver]);

  if (!clear) return null;

  return (
    <section ref={box} data-review-finish-offer className="mx-auto mt-8 max-w-sm border-t pt-6 text-center"
      style={{ borderColor: S.border }}>
      <p className="text-sm leading-relaxed" style={{ color: S.muted }}>
        {t("review.finishOffer", { cards: PLAN_CARDS.pro, free: PLAN_CARDS.free })}
      </p>
      <CheckoutLink plan="pro" userId={userId} email={email} surface={SURFACE}
        className="btn-ghost mt-3 inline-flex min-h-11 items-center justify-center px-5 py-2.5 text-sm">
        {first ? t("pack.offer.ctaFirst", { first }) : t("pack.offer.cta", { price })}
      </CheckoutLink>
      <YearlyAlt surface={SURFACE} userId={userId} email={email}
        className="mx-auto mt-2 flex min-h-11 w-fit items-center text-sm underline underline-offset-4" />
      {first && (
        <p className="tnum mt-1.5 text-xs leading-relaxed" style={{ color: S.primary }}>
          {t("upgrade.discountThen", { percent: DISCOUNT_PERCENT, price })}
        </p>
      )}
    </section>
  );
}
