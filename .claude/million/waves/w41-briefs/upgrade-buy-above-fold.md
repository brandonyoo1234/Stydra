# upgrade-buy-above-fold — /upgrade's Get Pro above the tab bar on a budget phone

## Problem (verified in code on main; auditor measured)
app/upgrade/page.tsx: above the Pro card's buy button on a phone sit the h1 (:674), the anchor
sentence `{anchor(proPrice, ...)}` and its twin (:695-696, ~5 lines at 320), then inside the card
the name row, the Yearly/Monthly quote block (:720-727), `p.desc` (:728) and only then `p.cta`
(:739, `order-2 sm:order-3`; the feature list is already moved after the button on phones,
`order-3 sm:order-2`). The subtitle (:678) is already `hidden sm:block` for this reason.
Auditor (local prod build of c180c8b, fake Supabase, signed-in free profile, dummy
NEXT_PUBLIC_CHECKOUT_PRO_YEARLY so the toggle shows; harness scratchpad/w41mob): Get Pro box vs
fixed bottom-nav top — 320x568 en 615-659 / si 635-679 / ko 599-643 vs nav 503; 360x620 en/si
599-643, ko 579-623 vs nav 555. 0 px visible on arrival. 360x740 fine.

## Who / cost
Every free user opening /upgrade (Upgrade tab, the walls) on a 360 dp phone with <=~680 px of
viewport — common in the es/pt/hi/si advert markets. They see a price and no buy button. Last
step before revenue.

## Fix
Phones only (below `sm`); desktop layout and copy unchanged:
1. Render the anchor sentence(s) below the cards grid instead of above it. Do it with order/
   visibility classes or by rendering the block in two places with `hidden sm:block` /
   `sm:hidden` (display:none copies are not read out) — keep `data-billing-view` behaviour of the
   anchor intact, and keep the anchor's text exactly as is (tests/price-truth.test.ts etc.).
2. Inside the card, place `p.cta` above `p.desc` on phones (desc gets `order-` after the button),
   as the feature list already is. The quote block (price + yearly toggle) stays above the button.
Target: whole 44 px Get Pro above nav top at 360x620 (en, si, ko, yearly toggle on), ideally also
at 320x568. Measure; if 320x568 still misses, report by how much rather than hiding more copy.

## Owned files
app/upgrade/page.tsx, new tests/upgrade-buy-above-fold.test.ts.

## Tests that must fail on main
Source pins in the style of the `hidden sm:block` subtitle pin: on phones the anchor is not
rendered before the cards grid (the pre-grid anchor is `hidden sm:block` and a `sm:hidden` copy
follows the grid, or equivalent), and in the card `p.desc` is ordered after `p.cta` below sm.
Mutation-check each. Existing upgrade tests (price-truth, pricing-truth, tap-target,
upgrade-link-tap-size, checkout-plan-refresh, funnel-wiring) stay green.

## Reproduce / measure (heavy steps under the flock lock)
Build with a fake NEXT_PUBLIC_SUPABASE_URL and a dummy https NEXT_PUBLIC_CHECKOUT_PRO_YEARLY
(never real values; never print env). Seed a signed-in free profile; kill switch before Chrome.
/upgrade at 320x568, 360x620, 360x740 in en, si, ko; Monthly and Yearly. Before/after: Get Pro
rect vs nav top; anchor present below on phones; 1024 desktop screenshot unchanged; CLS 0.
Do not click through to checkout (never touch Lemon Squeezy).

## Must not change
Prices, anchor text, checkout hrefs, the yearly toggle's no-remount behaviour, the Free strip,
signed-out layout beyond the same reordering, desktop.
