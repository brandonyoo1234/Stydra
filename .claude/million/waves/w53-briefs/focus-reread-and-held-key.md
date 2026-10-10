# focus-reread-and-held-key (M) — home, dashboard and /review after another device; a held key on the review card

Main: d75ac8f3. Two parts that share components/ReviewSession.tsx, so one owner.

## A. Screens stay on this morning's numbers after the queue is cleared elsewhere
Evidence: lib/use-new-day.ts:38-56 — `newDayCheck` calls back only when the local date key changed ("the same day does
nothing"). It is the only focus re-read these screens have: app/signed-in-home.tsx:613 `useNewDay(retry)`,
app/dashboard/page.tsx:794 (own callback), app/review/page.tsx:313 `useNewDay(retry)`. The audit walked it with two
contexts (en 390x844, ko 320x568): device B clears 14 due cards; device A's dashboard, home and /review, brought to the
front twice, still say "14 cards ready for review… protect your streak" and /review still asks card 1 of 14. Only a
reload fixes it. Re-rating those 14 overwrites the spacing earned minutes ago.
Who: anyone with a laptop tab and a phone (or an installed app left open). Cost: the app looks like it lost the session.
Fix:
- In lib/use-new-day.ts add a second, separate trigger beside the date change: remember when the page went away
  (`visibilitychange` to hidden, and window `blur`), and when it comes back the same day after being away >= 30 s call a
  second callback (`onReturn`), not `onNewDay`. Pure and clock-injected like `newDayCheck` (take `now: () => number`). A
  date change still calls `onNewDay` exactly once and never also `onReturn`. Skip the same-day call when
  `navigator.onLine === false` (a re-read offline would put a load-failed panel over a working screen).
- Home: pass `retry` (it keeps the screen up while it reads). Dashboard: a same-day re-read that does not blank the
  screen or clear a real error wrongly; read its new-day callback at :788-800 first and reuse its reload-key bump.
- /review: same-day re-deal ONLY when this session is untouched (no card rated since the queue was dealt) — a session in
  progress is never reshuffled. The page needs that fact from the session: add one optional prop to ReviewSession
  (e.g. `onRated?: () => void`, called on the first rating) and hold a ref in the page, reset on each deal.
  The new-day behaviour on /review stays exactly as it is (an open owner call, SESSIONS.md:10110) — do not change it.

## B. A held Enter or Space flips the review card back and forth
Evidence: components/ReviewSession.tsx:1069 the card is a `<button onClick={() => setSession(flipCard)}>` and flipCard
toggles. w52's effect :623-627 moves focus onto it when Show answer is pressed from the keyboard, so the auto-repeat of
the same Enter clicks the card and turns it face down again at the repeat rate. The window handler :574-587 flips on
Space with no `e.repeat` check. The quiz page already guards (`app/quiz/[id]/page.tsx:694`). Session 62 (d) 4 carries it.
Fix: early `if (e.repeat) return;` in the window handler (after `isShortcutBlocked`), and on the card button
`onKeyDown` that `preventDefault()`s a repeated Enter/Space so a repeat never becomes a click. Serves /review and /weak-spots.

## Owned files
lib/use-new-day.ts, app/review/page.tsx, app/dashboard/page.tsx, app/signed-in-home.tsx, components/ReviewSession.tsx,
tests/new-day-reload.test.ts, tests/review-reveal-focus.test.ts. No dictionary changes.

## Tests that must fail on main
- tests/new-day-reload.test.ts (fake clock + bare EventTargets, as it already does): hidden at t0, visible at t0+31 s,
  same date → `onReturn` once; visible at t0+5 s → not; a date change → `onNewDay` once and `onReturn` zero; offline → no
  same-day call. Update the source pins at ~:125-140 to the new call shapes (the three screens are pinned by regex).
- tests/review-reveal-focus.test.ts: the window handler given a keydown with `repeat: true` does not flip; a non-repeat
  one still does; the card button has the repeat guard. Mutation: drop each guard → red.

## Reproduce before / measure after (harness: production build, fake Supabase, kill switch)
Two contexts: A has /dashboard, / and /review open; B clears the queue; hide A > 30 s (Page.setWebLifecycleState or
Emulation), then one focus: dashboard and home must read nothing due / the new streak with no reload and no skeleton
flash; untouched /review shows the caught-up state; a /review with one card rated keeps its queue and place.
Held key: /review 1280x720, Tab to Show answer, hold Enter 1 s via `Input.dispatchKeyEvent` with `autoRepeat: true`:
before, `aria-expanded` lands on either parity; after, it is `true` with the three ratings drawn and focus on the card.

## Do not
Change the new-day re-deal on /review, the rating writes, or what `keepGoing` does. Add the second-look flourish or a
"Forgot comes back" line (dropped this wave). Touch app/pack/[id]/page.tsx or app/weak-spots/page.tsx.

## Rules for every w53 item
.env.local Supabase is PRODUCTION: any harness answers every Supabase request from a fake, with a kill switch failing every non-local request before Chrome starts. No production writes, no /api/generate or /api/try through a server, no production page in a browser, no cron/push/email, no Lemon Squeezy/Meta/Vercel env/DDL, no live Anthropic calls, never print secrets, never push. Mutation-test with a shasum backup and restore byte-for-byte.
Machine: up to sixteen siblings build at once. Iterate with `npx tsc --noEmit` and `npx tsx --test tests/<name>.test.ts`; build with `NODE_OPTIONS=--max-old-space-size=3072`, retry after two minutes if it dies of memory; headless installed Chrome with its own --user-data-dir and a debugging port from your range.
