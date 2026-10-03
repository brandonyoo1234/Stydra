# locale-landing-yearly — the nine locale landings never mention the year

Size S. Stage: cold visitor (landing pricing -> signup -> /upgrade).

## Problem (verified)
- English landing: app/landing-page.tsx:463 `yearly: landingYearly(t("landing.pricing.pricePro"))`, drawn :1321-1322 as a
  `<Link href={signupPath("/upgrade?plan=pro&billing=yearly")}>{t("common.orYearly", ...)}</Link>` under Pro's price (w39).
- components/LocalizedLanding.tsx (the /de, /si, /es ... landings) has no yearly at all: Plan (:188-290) has no slot; the Pro card's only
  link is `signupPath("/upgrade?plan=pro&billing=monthly")` (:676). Session 49 (c) wrongly says they "show the year with no link"; they show none.
- common.orYearly exists in all ten dictionaries; landingYearly(label) gives the right notation for every locale's Pro label
  (tests/landing-yearly.test.ts compares it to yearlyOffer per locale).
Who/cost: every non-English cold visitor (si, hi are a large share of effort and traffic) is offered only the month before checkout;
the owner's call is to lead with the year ($149.99, ~37% off).

## Fix
In components/LocalizedLanding.tsx (a server component — keep it one; no client imports):
- `import { landingYearly } from "@/lib/landing-yearly"` (it already pulls lib/checkout, which this file imports for DISCOUNT_PERCENT).
- `const proYearly = landingYearly(L.pricing.pricePro)` — check L.pricing.pricePro is the same label the English landing passes
  (the monthly Pro price label in the locale's notation).
- Add an optional `yearly?: { price: string; percent: number } | null` prop to Plan, rendered INSIDE the existing price `<div className="mt-4">`
  (:238-251; a sixth child breaks the subgrid's five rows), after the price and before/after the note as reads best:
  `<LangLink href={signupPath("/upgrade?plan=pro&billing=yearly")} locale={locale} className="tnum relative tap tap-tall mt-1.5 block w-fit text-sm underline underline-offset-4" style={{ color: S.prose }}>{translate(locale, "common.orYearly", { price, percent })}</LangLink>`.
  Mirror the English one. Only the Pro card passes it; Free and Max never do.
- Null (no variant configured) => card exactly as today.

## Owned files
components/LocalizedLanding.tsx, tests/landing-yearly.test.ts.

## Tests (must fail on main)
In tests/landing-yearly.test.ts, beside the English pin (:74-86): the localized source asks landingYearly of L.pricing.pricePro exactly once,
renders common.orYearly from it conditionally, links billing=yearly, types no 149, and imports neither YearlyAlt nor CheckoutLink.
Leave tests/demo-reachable.test.ts:173-177 (the monthly buttons) as they are — they must still pass.

## Reproduce / measure
- Local prod build with NEXT_PUBLIC_CHECKOUT_PRO_YEARLY set to a dummy id, fake Supabase, kill switch (never production in a browser; curl GET of prod is allowed):
  before `curl -s localhost:PORT/de | grep -c 'billing=yearly\|billing%3Dyearly'` = 0; after = 1 on each of the nine locale pages;
  price in locale notation (149,99 for de/es/fr/pt); with the variable unset the HTML is byte-identical in the pricing grid.
- 390x844, de and si: the link is >=44px tall (tap-tall), CLS does not regress, the three CTAs still align at sm+ (subgrid intact).
- Mutant (shasum backup/restore): delete the render; the new pin fails.

## Do not change
The monthly hrefs, the subgrid structure, app/landing-page.tsx, lib/landing-yearly.ts. Four AGENTS.md checks; heavy steps behind the flock.
