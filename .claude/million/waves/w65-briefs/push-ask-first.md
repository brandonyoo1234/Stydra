# w65 · push-ask-first — the reminder ask straight under the next-review day

## Problem (verified on main f6790d88)
`components/SessionNextSteps.tsx` draws, in order: the "Next review: {date}"
line (~line 154), the BrowserHint return strip (~176), the exam-date button
row (~189), the calendar links (~221), and only then `<PushAsk userId={userId}
className="mt-3" />` (~257), then the iOS hint. PushAsk is the only
reminder that reaches an Android Chrome student (lib/reminder-queue.ts notes
Gmail refused 65 of 66 reminder emails; 0 of 106 accounts ever subscribed,
SESSIONS.md ~4704). Auditor walk (local build, fake Supabase, Android Chrome
UA, new account, 6-card first pack, all "Got it"), 360x740: Remind me top 704,
height 44, bottom 748 > 740 — below the fold, under two secondary actions,
in en, si and hi. 390x844: top 688.

## Who / cost
Every student who finishes a pack session in a browser with push
(Android Chrome, desktop) — i.e. the people who can get a reminder at all.
At ~1 signup/week and 1 in 7 back on day two, an unseen opt-in is a lost
returner.

## Fix (SessionNextSteps.tsx only)
1. Move the PushAsk to directly after the BrowserHint return strip and before
   the exam-date row. Order becomes: date line → BrowserHint → PushAsk →
   exam-date row → calendar links → iOS hint. BrowserHint must stay first
   under the date (tests/session-next-steps.test.ts:328-337 pins it; keep that
   passing). PushAsk draws nothing in app browsers, iOS tabs, after a no or a
   grant, so nothing changes for those readers.
2. Hold its height once pressed so "Not now" / the grant does not pull the
   exam-date button up under the finger: wrap it the way `ReminderAsk` in
   app/signed-in-home.tsx:125-137 does (lazy `offered = pushSupport()==="ready"
   && !pushDismissed(userId)`, `onClickCapture` pins minHeight to the measured
   height). Copy the pattern locally; do not import from the home, do not edit
   app/signed-in-home.tsx or components/PushAsk.tsx. If `userId` is null, draw
   no wrapper (no empty gap).
3. Keep the PushAsk's ghost styling (PushAsk.tsx is not yours). Rewrite the
   comment above it (currently says "under the calendar links").
4. The sample summary still draws PushAsk (test line ~385 must keep passing).

## Owned files
- components/SessionNextSteps.tsx
- tests/session-next-steps.test.ts (extend)

## Do not change
PushAsk.tsx, BrowserHint.tsx, lib/push-client.ts, the pack page, ReviewSession
(another item owns it), any dictionary, the calendar/exam logic.

## Tests that must fail on main
In tests/session-next-steps.test.ts (source-scan, comments stripped, as the
file already does):
- `<PushAsk` (or the wrapper) appears after `<BrowserHint` and before
  `t("pack.setExamPrompt")` and before the first `<NewTabLink`.
- The wrapper carries an `onClickCapture` that sets a held height and a
  `minHeight` style, and is gated on the push-ready/not-dismissed check.
Mutation-check: put PushAsk back at the bottom → test fails; drop the
onClickCapture → test fails. Back up with shasum, restore byte-for-byte.

## Reproduce before / measure after
Harness per the wave rules (fake Supabase, kill switch, headless Chrome own
profile, /api/generate|try intercepted). New account, first pack, rate all
"Got it", at 360x740 and 390x844, en/si/hi, Android Chrome UA (push
reported ready; stub `Notification.permission="default"` if needed).
Before: Remind me bottom 748 > 740. After: its bottom <= innerHeight with no
scroll, and it is above "Set exam date". Press "Not now": the exam button's
top does not move. TikTok/Instagram UA: the escape strip is still the first
item under the date and no Remind me is drawn. No horizontal scroll at 320.

## Checks
tsc, eslint (silent), `npx tsx --test tests/session-next-steps.test.ts`;
the integrator runs build + full suite.
