# home-momentum-truth (S) — home's Momentum rail stops contradicting itself on day 0
See _common.md. Owned: app/signed-in-home.tsx, lib/own-pack-count.ts, tests/home-momentum-truth.test.ts (new),
ten dictionaries (one key). Do NOT edit app/dashboard/page.tsx or lib/daily.ts.

## 1. "packs built 0 / cards created 16" for the student who only has the sample
app/signed-in-home.tsx:497 `setPacksCount(ownPackCount(...))` leaves the ready-made sample out (lib/own-pack-count.ts,
known by title via isSamplePackTitle); :500 `setTotalCards(packs.reduce(... storedCardCount ...))` sums every owned
pack, sample included; both are drawn side by side at :1339-1343. Walk (en 390x844, sample-only seed): "packs built 0"
directly above "cards created 16" beside the hero button "Create your first pack"; with one own 12-card pack:
"1 / 28". Who: every signup who takes the sample first, the majority path (3 of 4 new packs in 14 days were samples),
on the screen trying to get the first own pack made.
Fix: export the "one they made" predicate from lib/own-pack-count.ts (ownPackCount keeps its behaviour and uses it)
and count "cards created" over the same rows. `totalCards` also feeds the level/XP bar (:607, :1366-1375): keep XP on
the whole library (studying the sample earned it) by holding two numbers; only the "cards created" row changes. Both
stay null (a dash) when the library was not read whole.

## 2. "Today already counts" and "Nothing reviewed yet today" on one screen
:571 takes reviewedToday from localStorage (this browser only); `studiedToday` (:611) is the server's study_sessions
record. :1324 prints t("home.nothingReviewed") whenever the local counter is 0. Walk (study_sessions row for today,
empty localStorage: the state Chrome/Safari is in right after the one-press handoff out of the Instagram webview, or a
second device): the hero says "Today already counts, so your 1-day streak is safe" (w47) and the rail under it says
"Nothing reviewed yet today". `dayDoneElsewhere` (:625) already reasons this way but only when nothing is scheduled.
Fix: at :1324, when `studiedToday && reviewedToday === 0`, print new key `home.studiedToday` (add directly after
home.nothingReviewed in all ten dictionaries; e.g. "You studied today") instead. No count is claimed, because this
browser never saw one. When the study-day read failed (studiedDates null) keep today's line. Do not change the ring,
the goal fraction or the hero.

## Tests that must fail on main (tests/home-momentum-truth.test.ts)
Pure: the exported predicate over [sample, own, shared] rows; a small pure function for the rail line
(reviewedToday, studiedToday) -> key, covering 0/false, 0/true, 3/true, and unknown. Source pins: "cards created" is
computed over the own-pack predicate, XP over the whole library, and the rail line comes from the function.
Keep green: tests/own-pack*, home*, signed-in-home*, daily*, i18n, docs (HANDOFF count per _common.md).
## Measure (harness, en/ko/si, 320x568 and 390x844)
Sample-only seed: 0 packs / 0 cards (XP unchanged from before). Sample + 12-card pack: 1 / 12. Study row today with
empty localStorage and one card due: hero unchanged, rail says the new line; no study row: "Nothing reviewed yet
today". No overflow, CLS 0, one browser auth/v1/user on a hard load as before.
