# one-noun-for-a-pack — es, fr, pt, de and zh call a pack one thing on every screen (dictionaries, M)

## Problem (mechanical pass by the auditor over the flattened dictionaries; spot-check and recount first)
Keys whose en value says "pack" (not "deck") where the locale uses its minority noun: es 41 (majority "pack" 203; "paquete" 20, "mazo" 23), fr 41 ("pack" 203 vs "paquet" 41), pt 30 ("pacote" 198 vs "pack" 30), de 21 ("Paket" 195 vs "Set/Lernset" 21), zh 31 ("学习包" 196 vs "卡包" 31), ja 1 stray (upload.errQuotaFree). The drift is by namespace, so by screen: share.* (9 each), invite.* (5), tutor.packsLoaded/suggestSummarize, nudge.heading, example.*, half of pack.*.
Pairs: pt.ts:283 pricing "3 packs de estudo por mês / 10 flashcards por pack" vs pt.ts:421 cap wall "Você usou os {quota} pacotes grátis" and :445 "Meus pacotes"; es.ts:675/685 share page "Mazo de estudio compartido / Guardar en mis mazos" inside an app titled "Mis packs" (es.ts:445) whose pack page says "Borrar paquete", "Crear nuevo mazo"; de.ts:675/681 "Geteiltes Lernset / In meinen Sets speichern" vs :445 "Meine Pakete"; zh.ts:646/652 "卡包" vs :434 "我的学习包".
Shots: scratchpad/w50-lang/shots/one-pt-in_upgrade-360.png, one-es-out_share_sh4r3id0-360.png (session 4f05facd).

## Who / cost
Every es/fr/pt/de/zh reader on the two surfaces that decide money: the shared/invited pack (called something the app never calls it again) and the Free limit ("3 packs por mês", then "you used your pacotes"). Reads as machine translation where trust is asked for.

## Fix
Dictionary values only, no key added or removed. Rewrite the minority-noun values to the locale's majority noun: es -> "pack", fr -> "pack", pt -> "pacote", de -> "Paket"/"Lernpaket", zh -> "学习包", ja the one stray. Fix gender, article, plural and adjective agreement on each line by hand ("este mazo" -> "este pack", "dieses Set" -> "dieses Paket", "In meinen Sets" -> "In meinen Paketen"; fr "ce paquet" -> "ce pack"). Leave lines where the en value says "deck" on purpose, and nouns for other things (card, set of questions). Placeholders byte-identical. Watch lengths on buttons and the pricing card at 320.
Add tests/one-noun-for-a-pack.test.ts: per locale, a banned-noun list; fail naming the key when a key whose en value contains "pack" (word-bounded, case-insensitive, not "deck") uses a banned noun. Keep the allowlist of real exceptions short and explained.

## Owned files
- lib/i18n/dictionaries/es.ts, fr.ts, pt.ts, de.ts, zh.ts, ja.ts
- tests/one-noun-for-a-pack.test.ts (new)

## Reproduce before / measure after
Before: the new test lists about es 41 / fr 41 / pt 30 / de 21 / zh 31 / ja 1. After: 0. Green: tsc, tests/i18n.test.ts (parity, placeholders), tests/fallback-grammar.test.ts (plural counts), tests/pro-has-no-pack-limit.test.ts (:74 already expects pt "pacotes"), tests/cap-button-sells-the-plan.test.ts, and any test that greps these locales for the old nouns (`grep -rn "mazo\|paquete\|paquet\|Lernset\|卡包" tests`): if one pins an old noun, report it to the integrator with the exact line rather than rewriting a test file another item owns. Visual (optional, local build + fake): /upgrade in pt shows one noun on the Pro card; /share/<id> in es and de uses the dashboard's noun; no overflow at 320.

## Tests that must fail on main
tests/one-noun-for-a-pack.test.ts for the five locales. Mutation: put "mazo" back into es share.saveToMyPacks and it fails naming that key.

## Do not change
en.ts, ko.ts (owned by ko-register), hi.ts, si.ts. Key set, key order, placeholders. HANDOFF-CONVERSION.md's key count is unchanged (no new leaves).

## Rules
Own worktree; touch only the owned files. Iterate with `npx tsc --noEmit` and single test files (`npx tsx --test tests/<name>.test.ts`); the integrator runs the full gate. ESLint baseline is silence. Mutation-test with a shasum backup and restore byte for byte. Never push. Never call /api/generate, /api/try, the reminder cron, a push or an email; no live Anthropic call; .env.local Supabase is PRODUCTION, so any harness answers every Supabase request from a fake with a kill switch on all non-local requests, headless Chrome with its own --user-data-dir. Never print secrets.
