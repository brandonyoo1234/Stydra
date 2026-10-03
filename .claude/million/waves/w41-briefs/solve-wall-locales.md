# solve-wall-locales — "40 a month" on the /solve wall reads as solves in es, pt, de

## Problem (verified on main)
w40's 6370616 fixed errors.quotaSolveFree in en, si, hi only. Still bare on main:
- lib/i18n/dictionaries/de.ts:709 "... Mit Pro sind es {pro} im Monat — ..."
- lib/i18n/dictionaries/es.ts:713 "... Pasa a Pro para tener {pro} al mes: ..."
- lib/i18n/dictionaries/pt.ts:713 "... Assine o Pro e tenha {pro} por mês — ..."
With {pro}=40 these read like a price ("40 a month") right above UpgradePrompt's $13.99 button.
fr/ja/zh/ko already carry a noun or counter; leave them. tests/plan-quota.test.ts:413-432 pins only
en/si/hi. Session 50 (d)4 lists this open, plus stale quotes of the old English sentence at
tests/api-response.test.ts:75 and the comment at app/solve/page.tsx:163-164.

## Who / cost
Free students in Spanish/Portuguese (advertised: /try?lang=es, pt) and German who use their 5
solves: on the one screen selling Pro for solving they see a third, higher "price". Certain defect,
three strings.

## Fix
Put the noun next to the number, keep both placeholders ({quota}, {pro}) and the rest of the
sentence's meaning (packs and progress stay as they are):
- es: "... Pro te da {pro} resoluciones al mes: tus packs y tu progreso se quedan tal cual."
- pt: "... O Pro te dá {pro} resoluções por mês — seus pacotes e seu progresso continuam exatamente como estão."
- de: "... Mit Pro bekommst du {pro} Aufgabenlösungen im Monat — deine Pakete und dein Fortschritt bleiben genau so, wie sie sind."
(Wording may be polished; the noun must sit directly after {pro}.)
Update tests/api-response.test.ts:75's English fixture to the current route sentence ("Pro gives
you ... solves a month" — copy it from lib/rate-limit.ts, don't invent) and the comment at
app/solve/page.tsx:163-164 to quote the new English sentence. Comment-only in page.tsx.

## Owned files
lib/i18n/dictionaries/es.ts, pt.ts, de.ts (this key only), tests/plan-quota.test.ts,
tests/api-response.test.ts, app/solve/page.tsx (comment only).

## Tests that must fail on main
Extend "Pro's allowance on the /solve wall reads as solves, not as a price"
(tests/plan-quota.test.ts:413): rendered es includes `${pro} resoluciones`, pt `${pro} resoluções`,
de `${pro} Aufgabenlösungen`. Better: a generic guard over all ten locales that the character run
right after {pro} is not only a month word (al mes / por mês / im Monat / a month) — only if it
stays simple. Run it on main first and confirm it fails for es/pt/de.

## Reproduce / measure
Before: `npx tsx --test tests/plan-quota.test.ts` with the extended test fails on es/pt/de.
After: passes. i18n placeholder parity (tests/i18n.test.ts) green. Copy-only: no browser run
required. All four checks.

## Must not change
lib/rate-limit.ts, the code/vars the route sends, en/si/hi/fr sentences, any other key.
