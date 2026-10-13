# offers-counted-on-answer — upgrade_shown is counted on an answer from the health route, not on the 2.5 s patience; and the home tiles stop splitting German and French words

## A. The phantom impression (main 8725da3e)
- lib/use-ai-health.ts: `OFFER_PATIENCE_MS = 2_500` (:61). `watchAiVerdict` (:~225-247) says `"unknown"` when nothing has been heard by the
  patience, and seeds from `lastKnown()` (up to LAST_KNOWN_MS = 6 h old). `offerClear` treats anything but "down" as clear; its own comment
  concedes "The card is then drawn and taken back once". `useOfferClear(when)` returns that boolean.
- The same boolean fires the event: app/signed-in-home.tsx:885-889 `useFunnelOnce("upgrade_shown", offersUpgrade && clear, …)`;
  components/UpgradeNudge.tsx:170,187 `shows && clear && !reported`. useFunnelOnce latches (lib/use-funnel.ts), so a later "down" removes the links and the row stays.
- Session 68 (c), measured on the merged tree: home's 4 checkout links drawn at 2.5 s with `upgrade_shown:home` fired, then removed when a
  3 s check answered 503. Second path, same fault: a 10-minute-old stored "ok" draws and counts at once, then the fresh request says "down".
Who / cost: production's AI is down now, so the first visit of every free account in a new tab is this case when the check is slow. Each writes
an upgrade_shown for an offer that was taken back, into the denominator the owner will judge $19.99 / $39.99 by, at ~5 visitors a day.
Session 68 left "not firing until the answer" as the owner's call; this takes the counting half only and leaves the drawing as shipped.

Fix (drawing unchanged; only the count waits):
- `watchAiVerdict` passes its listener a second argument, `settled: boolean`: true for an answer the route gave in this mount, and for a stored
  answer still inside AI_HEALTH_TTL_MS (the two-minute one `aiHealth()` itself would serve without a request); false for the patience "unknown"
  and for a `lastKnown` older than the TTL. The route's own "unknown" (failed or hung to DEADLINE_MS) is settled.
- New `useOfferVerdict(when): { clear: boolean; counted: boolean }`, `counted = clear && settled`. `useOfferClear` stays, returning `.clear`, so the
  pack page and every other caller are untouched.
- Home and UpgradeNudge pass `counted` (not `clear`) to useFunnelOnce; they keep drawing on `clear`.
- Stated cost, put it in the comment: a visitor who leaves between 2.5 s and the answer is drawn an offer and not counted.

## B. Home "Your tools" tiles (app/signed-in-home.tsx:1419-1430)
`grid grid-cols-2 sm:grid-cols-4 gap-3`, each tile `flex items-center gap-3 rounded-xl p-3.5`, label `min-w-0 break-words text-sm`. At 320 a tile
is 130 px, ~72 px for text: auditor found "Wiederholung", "Schwachstellen" (de, 320 and 360) and "quotidienne" (fr, 320) cut mid-word
(scratchpad/w59of/shots/top.home.de.320.png). Fix, classes only: `gap-2 p-3 sm:gap-3 sm:p-3.5` on the tile and `hyphens-auto` on the label
(check <html lang> is the locale; if a word still cannot fit it must break at a syllable with a hyphen, not at an arbitrary letter).

## Owned files
lib/use-ai-health.ts · app/signed-in-home.tsx · components/UpgradeNudge.tsx · tests/home-outage-offers.test.ts · tests/ai-health-last-known.test.ts (+ one new test file if cleaner)

## Reproduce before / measure after (local build, fake Supabase, /api/health/ai answered by your harness)
- Health delayed 3 s answering 503, empty sessionStorage, free account with a pack: before, one `upgrade_shown` POST (home) to the events route; after, none.
  Health 200 at 3 s: links at 2.5 s, exactly one upgrade_shown at ~3 s. Health 200 fast: one, as today. Same three on /dashboard for the nudge.
- Stored "ok" 10 minutes old then 503: drawn, then withdrawn, never counted. Stored "ok" 30 s old: counted at once, no wait.
- Tiles: de and fr at 320x568 and 360x740: Range.getClientRects on each label word = 1 rect or a hyphenated syllable break; tiles >= 44 px, equal height per row; si, hi, en unchanged; scrollWidth == innerWidth.

## Tests that must fail on main
Unit on `watchAiVerdict` with fake timers and a fake sessionStorage/fetch: nothing stored + "down" at 3 s → heard("unknown", false) at 2.5 s then ("down", true),
counted never true; "ok" at 3 s → counted true only at 3 s; stored "ok" 10 min old → (ok,false) then route's answer; stored 30 s old → (ok,true).
Source pins: home and UpgradeNudge hand useFunnelOnce the counted value. Mutants (shasum backup, restore byte-for-byte): treat patience as settled; treat
lastKnown beyond the TTL as settled; pass `clear` to useFunnelOnce — each must fail.

## Do not change
OFFER_PATIENCE_MS, when anything is drawn, `useAiDown`, the event taxonomy (lib/funnel.ts), app/pack/[id]/page.tsx (another item owns it; its ProOffer keeps
using `useOfferClear`), the home's layout above the tiles (Start review must stay on a 320 px first screen, Session 66/67). No dictionary change.
Lean wave: tsc + your test files + eslint on touched files. Hard rules: fake Supabase only, kill switch on, no live model call, never push.
