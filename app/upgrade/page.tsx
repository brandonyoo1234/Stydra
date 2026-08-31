"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { supabase } from "@/lib/supabase";
import { S } from "@/lib/theme-tokens";
import { NavLogo } from "@/components/NavLogo";
import { useI18n } from "@/app/language-provider";
import { readProfile } from "@/lib/profile";
import { planRank } from "@/lib/plan";
import { managePlanUrl } from "@/lib/checkout";
import { CheckoutLink } from "@/components/CheckoutLink";
import { NewTabLink } from "@/components/NewTabLink";
import PlanUnknown from "@/components/PlanUnknown";
import { isSessionOutage } from "@/lib/supabase-errors";
import { usePlanRefresh } from "@/lib/use-plan-refresh";
import { useFunnelOnce } from "@/lib/use-funnel";
import { Icon } from "@/components/Icon";

const TINT = "color-mix(in srgb, var(--primary) 10%, transparent)";
const TINT_BORDER = "color-mix(in srgb, var(--primary) 35%, transparent)";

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
 */
export default function UpgradePage() {
  const { t } = useI18n();
  const [userId, setUserId] = useState<string | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  // Null until the read answers — a failed read must not draw a checkout
  // button in front of somebody already subscribed. See components/PlanUnknown.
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

  if (plan === null) {
    return (
      <PlanUnknown
        failed={planFailed}
        onRetry={() => { setPlanFailed(false); setReloadKey((k) => k + 1); }}
      />
    );
  }

  const rank = planRank(plan);
  const paying = rank > planRank("free");

  /** The pill a card wears instead of a buy button, when the viewer owns it. */
  const currentPill = (
    <div className="mt-7 rounded-full px-6 py-3 text-sm text-center font-medium"
      style={{ background: TINT, border: `1px solid ${TINT_BORDER}`, color: S.primary }}>
      {t("upgrade.currentPlan")}
    </div>
  );

  const ctaClass = "mt-7 rounded-full px-6 py-3 text-sm text-center block btn-glow transition";
  const ctaStyle = { background: S.primary, color: S.primaryDark, fontWeight: 600 } as const;

  // Guard shapes only — `plan === "pro" && …` — never a ternary on the name:
  // a ternary's else branch decides something about a tier this build has
  // never heard of, and tests/plan-unrecognised.test.ts is the story of why
  // that subscriber must not be padlocked, mislabelled, or sold a second
  // subscription. A name nobody recognises gets no pill and no buy button —
  // just the manage-subscription link at the foot of the page.
  const cards: {
    key: string; name: string; price: string; period: string; desc: string;
    features: string[]; highlight: boolean; cta: ReactNode;
  }[] = [
    {
      key: "free",
      name: t("landing.pricing.freeName"), price: t("landing.pricing.priceFree"),
      period: t("landing.pricing.forever"), desc: t("landing.pricing.freeDesc"),
      features: [t("landing.pricing.freeF1"), t("landing.pricing.freeF2"), t("landing.pricing.freeF3"), t("landing.pricing.freeF4"), t("landing.pricing.freeF5"), t("landing.pricing.freeF6")],
      highlight: false,
      cta: <>{plan === "free" && currentPill}</>,
    },
    {
      key: "pro",
      name: t("landing.pricing.proName"), price: t("landing.pricing.pricePro"),
      period: t("landing.pricing.perMonth"), desc: t("landing.pricing.proDesc"),
      features: [t("landing.pricing.proF1"), t("landing.pricing.proF2"), t("landing.pricing.proF3"), t("landing.pricing.proF4"), t("landing.pricing.proF5"), t("landing.pricing.proF6")],
      highlight: true,
      cta: (
        <>
          {plan === "pro" && currentPill}
          {rank === planRank("free") && (
            <CheckoutLink plan="pro" userId={userId} email={email} className={ctaClass} style={ctaStyle}>
              {t("landing.pricing.proCta")}
            </CheckoutLink>
          )}
        </>
      ),
    },
    {
      key: "max",
      name: t("landing.pricing.maxName"), price: t("landing.pricing.priceMax"),
      period: t("landing.pricing.perMonth"), desc: t("landing.pricing.maxDesc"),
      features: [t("landing.pricing.maxF1"), t("landing.pricing.maxF2"), t("landing.pricing.maxF3"), t("landing.pricing.maxF4"), t("landing.pricing.maxF5"), t("landing.pricing.maxF6"), t("landing.pricing.maxF7")],
      highlight: false,
      cta: (
        <>
          {plan === "max" && currentPill}
          {rank === planRank("free") && (
            <CheckoutLink plan="max" userId={userId} email={email} className={ctaClass} style={ctaStyle}>
              {t("landing.pricing.maxCta")}
            </CheckoutLink>
          )}
          {/* Anybody already paying goes through the portal, which prorates
              what they've already paid — a second checkout charges twice for
              overlapping months. Same rule as the home toolkit and the walls.
              `rank < planRank("max")` is false for an unrecognised tier too:
              Infinity outranks Max on purpose, so nothing is offered. */}
          {paying && rank < planRank("max") && (
            <NewTabLink href={managePlanUrl(portalUrl)} className={ctaClass} style={ctaStyle}>
              {t("upgradeWall.switchMax")}
            </NewTabLink>
          )}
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

      <main id="main" tabIndex={-1} className="mx-auto max-w-6xl px-4 sm:px-6 pb-24 pt-4 sm:pt-8">
        <div className="text-center mb-4">
          <p className="text-xs font-medium uppercase tracking-[0.2em] mb-4" style={{ color: S.primary }}>{t("landing.pricing.eyebrow")}</p>
          <h1 className="font-display text-3xl sm:text-5xl font-bold text-balance" style={{ color: S.text }}>{t("upgrade.title")}</h1>
          <p className="mt-4 text-sm sm:text-base max-w-xl mx-auto leading-relaxed" style={{ color: S.muted }}>{t("upgrade.subtitle")}</p>
        </div>

        <div className="mt-10 grid gap-5 sm:grid-cols-3 items-stretch">
          {cards.map((p) => (
            <div key={p.key} className="rounded-2xl p-7 flex flex-col h-full relative"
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
              <div className="sm:min-h-[9.5rem]">
                <h2 className="text-base font-semibold" style={{ color: S.text }}>{p.name}</h2>
                <div className="mt-3 flex items-end gap-1.5">
                  <span className="font-display text-4xl font-bold" style={{ color: p.highlight ? S.primary : S.text }}>{p.price}</span>
                  <span className="text-sm mb-1 whitespace-nowrap" style={{ color: S.muted }}>{p.period}</span>
                </div>
                <p className="mt-2 text-sm leading-relaxed" style={{ color: S.muted }}>{p.desc}</p>
              </div>
              <ul className="mt-6 space-y-2.5 flex-1">
                {p.features.map((f) => (
                  <li key={f} className="flex items-start gap-2.5 text-sm" style={{ color: S.accent }}>
                    <Icon name="check" weight={2.25} aria-hidden size={15} color="var(--primary)" className="mt-0.5 shrink-0" /> {f}
                  </li>
                ))}
              </ul>
              {p.cta}
            </div>
          ))}
        </div>

        {/* Risk reversal — the same promise the landing page makes, held to the
            same words by the shared keys. */}
        <div className="mt-6 rounded-2xl px-6 py-5 flex flex-col sm:flex-row items-center gap-4 text-center sm:text-left"
          style={{ border: `1px solid ${S.border}` }}>
          <Icon name="shield" aria-hidden size={26} color="var(--primary)" className="shrink-0" />
          <p className="text-sm leading-relaxed flex-1" style={{ color: S.muted }}>
            <span style={{ color: S.text, fontWeight: 600 }}>{t("landing.pricing.riskTitle")}</span>{" "}
            {t("landing.pricing.riskBody")}
          </p>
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
