# continue-fits-phone — /continue: no tab bar on the handoff screen, a tighter panel on phones, the address's domain kept

## Problem (verified on main 37208a07)
- `lib/bottom-nav.ts:18` `NO_BOTTOM_NAV = ["/", ...OWNS_SCREEN]` (OWNS_SCREEN = /auth, /onboarding), so a signed-in
  `/continue` draws the 65 px phone tab bar (app/loading-wrapper.tsx:217 `showsBottomNav`, reserve at :902).
- `app/continue/page.tsx:104` nav `px-6 py-6`; panels `panel mt-12 p-8` at :120, :132, :220; the address row
  (:228-232) is one `<p className="mt-2 min-w-0 truncate text-sm">{email}</p>`, so a long address is cut AT THE DOMAIN.
- Session 72 (c) owner call: in de at 360x620 with a review day + reminder ask, Continue sits 540-584, mostly under the bar.
  The auditor's replica (production shell + .next CSS, ten locales): at 360x620 with a day, pt +46, de +29, es/fr +3 px past
  the bar top; at 320x568 most locales overflow with or without a day. Compacting alone does not fix 320x568; removing the
  bar alone does not either; both together fit every locale on both calendar rows (worst pt/de -11 px at 320x568 iPhone).

## Who / cost
Every student pressing "Open in Safari/Chrome" from the Instagram/TikTok in-app browser (the ad path) lands here. The one
action, Continue, is under a tab bar whose Home/Library cells duplicate it. ~33 visitors/week: no funnel claim.

## Fix
(a) `lib/bottom-nav.ts`: `NO_BOTTOM_NAV = ["/", "/continue", ...OWNS_SCREEN]` — the literal, NOT an import of HANDOFF_PATH
    from lib/handoff (that would pull the handoff module into the wrapper's first scripts). Do NOT add it to OWNS_SCREEN
    (that also drops the tutor/theme chrome). Update the file's doc comment to name the handoff screen.
(b) `app/continue/page.tsx`: nav `px-6 py-4 sm:py-6`; all three panels `panel mt-6 p-6 sm:mt-12 sm:p-8`. Leave the
    PushAsk / calendar / Continue spacing as is. Desktop (>=640) unchanged.
(c) Address row as a flex line split at the LAST "@": local part `min-w-0 truncate`, `@domain` in a
    `min-w-0 max-w-[70%] shrink-0 truncate` span; keep `data-account`, `dir="ltr"`, `title={email}`, muted colour, mt-2.
    An address without "@" renders as today. No new copy, no dictionary key.

## Owned files
lib/bottom-nav.ts, app/continue/page.tsx, tests/handoff.test.ts (the address-row pin at ~:483-498), tests/bottom-nav-reserve.test.ts
(only if needed; `NO_BOTTOM_NAV.length >= 3` still holds; check the "wrapper spells no route" loop still passes).

## Reproduce before / measure after
Local `next build && next start` with the fake Supabase (handoff verifyOtp + getUser answered by the fake; kill switch on
every non-local request before Chrome starts; own --user-data-dir). Open `/continue#<fake handoff>` signed in, with and
without a review day, at 360x620 and 320x568, locales en/pt/de/es/fr/ja/si at least, default UA and an iPhone UA (Apple
calendar row, min-h-11). Record `[data-continue]` getBoundingClientRect().bottom vs innerHeight (and innerHeight-65 before).
Before: Continue below innerHeight-65 in pt/de/es/fr 360x620 with a day. After: no `nav.bottom-nav` in the DOM on /continue,
Continue.bottom <= innerHeight in every case; at 1280 the panel is pixel-identical to main. Address
`student.with.a.long.name+stydra@university-example.edu` at 360: `@university-example.edu` fully visible, local ellipsized.
Also check another signed-in screen (/dashboard) still draws the bar.

## Tests that must fail on main
- bottom-nav: `showsBottomNav(true, "/continue") === false`.
- handoff/continue: the address row draws the domain in its own non-shrinking span (source or renderToStaticMarkup pin).
Mutation-test each (shasum backup, restore byte-for-byte).

## Do not change
lib/handoff.ts, the Arrival shape, OWNS_SCREEN, loading-wrapper.tsx, any copy or dictionary. Never load production in a browser.
