# landing-billing-monthly — the English landing's Get Pro / Get Max open the month they quote (S)

## Problem (verified at bb11c0e)
app/landing-page.tsx:464 `href: signupPath("/upgrade?plan=pro")` and :483
`signupPath("/upgrade?plan=max")` carry no `billing`. Both cards quote the
month (`price` pricePro/priceMax, `period` perMonth, :457-458, :479-480) and Pro
carries the first-month discount note (:460). lib/checkout.ts:270-273
`openingBilling(null)` opens /upgrade on the YEAR when a yearly variant exists
(it does in production: curl GET /upgrade shows 149.99). lib/checkout.ts:244-250
describes this exact bug ("read '$19.99 / month' ... met a card billed once at
$149.99"); it was fixed for the nine locale landings
(components/LocalizedLanding.tsx:676/686 `&billing=monthly`) and left on
English, pinned by tests/demo-reachable.test.ts:169-170 (Session 48 (d)4).
The Max card has no yearly line at all (`yearly: null`, :482), yet lands on Max
yearly.
Who: every English visitor who presses the highlighted Get Pro / Get Max —
the largest share of paid intent, at the last step before the first sale
(there is none yet). Cost: a price 7.5x what they chose at checkout -> abandon.

## Fix
- :464 -> `signupPath("/upgrade?plan=pro&billing=monthly")`;
  :483 -> `signupPath("/upgrade?plan=max&billing=monthly")`.
- Keep the year offered, as its own door: the "or $X/year, save N%" line under
  Pro (render at ~:1308-1312, `p.yearly`) becomes a Link to
  `signupPath("/upgrade?plan=pro&billing=yearly")`, styled as today's text with
  underline and a >=44 px tap height. No new i18n key (reuses common.orYearly).
- /upgrade itself still opens on the year for a link that names nothing (the
  owner's "lead with the year" stays: lib/checkout.ts openingBilling is not
  touched). Note this in the commit as an owner-visible change.
Do NOT touch lib/checkout.ts, components/LocalizedLanding.tsx, the landing's
auth/session code (~:640-660, `startHomeSession`), or app/loading-wrapper.tsx.
Do not import YearlyAlt/checkout into the landing bundle (lib/landing-yearly.ts
explains why).

## Owned files
app/landing-page.tsx, tests/demo-reachable.test.ts,
tests/billing-through-signup.test.ts.

## Tests (must fail on main)
- demo-reachable.test.ts:169-170: pin the two hrefs with `&billing=monthly`.
- billing-through-signup.test.ts: a case like the locale one (~:140-150) for
  app/landing-page.tsx: the cards quote perMonth, the plan links are
  `[pro&billing=monthly, max&billing=monthly]`, the yearly line's link is
  `pro&billing=yearly`, and `arrivesAt(signupPath(link)).get("billing")`
  matches for each.

## Reproduce / measure
Local prod build with a dummy NEXT_PUBLIC_CHECKOUT_PRO_YEARLY (https placeholder)
and your fake Supabase, kill switch. Before: English `/` Get Pro href ends
`next=/upgrade?plan=pro`; signed in, that /upgrade opens on 149.99. After: href
carries billing=monthly, /upgrade opens on 19.99 Monthly from the first frame;
the yearly line's link opens on 149.99. Without the yearly env the line is not
drawn and the card is otherwise unchanged. Signed-out LCP of `/` unchanged.
Full gate.
