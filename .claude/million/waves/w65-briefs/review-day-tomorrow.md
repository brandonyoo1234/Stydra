# w65 · review-day-tomorrow — say "tomorrow" / "today" for the next review day

## Problem (verified on main f6790d88)
`reviewDayLabel` in lib/next-review.ts:136-139 always formats
`{ weekday: "short", month: "short", day: "numeric" }`. After a first session
medium/hard cards come back 1 day out (lib/spaced-repetition.ts), so on
2026-10-20 the finish panel and the same-day home both read "Next review:
Wed, Oct 21 (6 cards)". The student has to work out that this is tomorrow.
The label feeds every return cue: components/SessionNextSteps.tsx:157,
components/ReviewSession.tsx:1004, app/signed-in-home.tsx:1169,
app/dashboard/page.tsx:117, app/review/page.tsx:449. All of them put it after
"Next review:" (pack.nextReviewCards, home.nextReviewOn, review.emptyNextOn),
so a bare "tomorrow"/"today" reads correctly in every locale.

## Who / cost
Every student who finishes a session — including app-browser readers who can
get no push and no calendar link; this line is the one return cue that
reaches all of them.

## Fix (lib/next-review.ts only)
`reviewDayLabel(locale, day, today = localDateKey())`:
- diff 0 → the locale's "today", diff 1 → "tomorrow", via
  `new Intl.RelativeTimeFormat(bcp47(locale), { numeric: "auto" }).format(n, "day")`
  — cached like lib/i18n/format.ts caches its formatters, wrapped so a throw
  falls back to the weekday format.
- Any other diff (past, or 2+ days) → today's weekday format, unchanged.
- **Sinhala**: desktop Chrome has no `si` ICU data (lib/i18n/format.ts:55-70
  documents it; Intl silently resolves to English). Check
  `Intl.RelativeTimeFormat.supportedLocalesOf([tag]).length`; when it is 0 for
  si use a two-word table copied from Node 24's own output for si-LK
  (expected අද / හෙට — confirm by running it) and pin the table against
  Node's Intl in the test, the way tests/si-intl-fallback.test.ts does. Any
  other locale without data → the weekday format, never English words.
- Day diff from the two keys through lib/dates.ts (`dateFromKey`, or
  `dayAfterKey(today) === day`), never `new Date(key)` (UTC trap).
- Lower-case is what Intl gives ("tomorrow"); keep it — it follows a colon.
Callers keep passing two arguments; all of them draw this only after client
reads, so there is no server render to disagree with. If you find a caller
that renders it on the server, stop and say so rather than editing it.

## Owned files
- lib/next-review.ts
- tests/next-review.test.ts (extend)

## Do not change
The call sites, the dictionaries, lib/i18n/format.ts, the calendar links
(they take the day key, not the label). tests/review-empty.test.ts:236-255
calls `reviewDayLabel(locale, "2026-10-11")` (a past day) and must keep
passing unchanged — past days keep the weekday format.

## Tests that must fail on main (tests/next-review.test.ts)
- For all ten LOCALES: `reviewDayLabel(l, "2026-10-21", "2026-10-20")` equals
  Intl's own `numeric:"auto"` +1 day string (si: the table where the runtime
  lacks data); `+0` likewise; neither contains a digit.
- en: "tomorrow" / "today" exactly; `+3` days and `-2` days equal the old
  weekday format.
- Month/year rollover: "2026-11-01" from "2026-10-31" and "2027-01-01" from
  "2026-12-31" are tomorrow.
- Simulated no-si runtime (stub supportedLocalesOf → []) gives the table, not
  "tomorrow".
- `pack.nextReviewCards` with the label has no `{`/`}` left in any locale.
Mutation-check each branch (shasum backup, restore byte-for-byte).

## Reproduce before / measure after
Harness per wave rules: new account's first pack, rate all "Got it" except
one Forgot, at 360x740 in en, si, hi. Before: "Next review: Wed, Oct 21 …".
After: "Next review: tomorrow (N cards)" on the finish panel and the
same-day home; a day 3+ out still shows the weekday. Also read the desktop
Chrome si render (no si ICU) — Sinhala word, not English.

## Checks
tsc, eslint (silent), `npx tsx --test tests/next-review.test.ts
tests/review-empty.test.ts tests/session-next-steps.test.ts
tests/dashboard-return.test.ts`; integrator runs build + suite.
