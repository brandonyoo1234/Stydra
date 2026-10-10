# tutor-wall-phone-open (S) — the phone tutor at the free wall opens on the offer, not on a keyboard

Main: d75ac8f3. File: app/ai-tutor-chrome.tsx.

## Problem and evidence
- :1124-1130: every open of the phone sheet runs `setTimeout(() => inputRef.current?.focus(), 300)` whether or not the
  month is spent, then `(replyRef.current ?? bottomRef.current)?.scrollIntoView()` — never the offer. `spent` is computed
  at :1114 and not consulted here.
- The offer (`TutorOffer`, `data-tutor-offer`, :814-824) is the last thing inside the log (:1273); the composer below it
  is drawn in full at the wall, where its only possible answer is the same refusal.
- Session 62 (a) measured it at si 320x568: the upgrade button at 437..481 is half covered by the composer on open;
  (c) carries it as an owner call. On a real phone, focusing the input opens the soft keyboard, and
  `useVisibleViewport` (:1117) then shrinks the sheet to what is left — over the one screen that quotes the price.
  Headless desktop Chrome has no keyboard, so no walk has seen that part.
Who: free students who have used all ten tutor replies on a phone — the most engaged free accounts, at the moment the
price is quoted to someone who has just watched the thing work. Few accounts; each a qualified upgrade prospect.

## Fix (phone sheet only; the desktop rail is untouched)
- When `spent` at open: do not focus the input. Put focus on the sheet's close button (or the sheet/log if that reads
  better with the focus trap at :1121-) so no keyboard is raised and Tab stays inside the sheet.
- After layout, bring the offer into the log: a ref on the TutorOffer wrapper and `scrollIntoView({ block: "nearest" })`
  so its sentence and first checkout button are inside the log's rect. Scroll the LOG, not the page; the header must
  stay where w52 put it (si 320: header 171..236, close button hit-testable).
- The tenth reply as it lands keeps its reading-first anchor (lib/tutor-turn.ts untouched): the offer scroll is for an
  OPEN with the month already spent, not for the turn that spends it.
- Not spent (e.g. 9/10): unchanged — the input takes focus on open.
- Leave the composer drawn (hiding it is an owner call); report the offer's rect against the composer's top so the
  owner can decide.

## Owned files
app/ai-tutor-chrome.tsx, tests/tutor-first-tab.test.ts.

## Tests that must fail on main
In tests/tutor-first-tab.test.ts (it already reads this file's source): the open effect's input focus is gated on
`!spent`; the spent branch scrolls the offer's ref with `block: "nearest"`; the non-spent branch still focuses the input.
Mutation: remove the gate → red. Keep the existing first-Tab and header assertions green.

## Reproduce before / measure after (harness: production build, fake Supabase answering chat usage 10/10 on a free plan, kill switch)
en 390x844, ko 320x568, si 320x568, opening the sheet from the tab bar on /dashboard and /pack/<id>:
before — `document.activeElement` is the composer input ~300 ms after open and at si 320 the upgrade button's rect is
cut by the composer's top; after — the active element is not the input, the first checkout button's rect lies inside
the log's rect and `elementFromPoint` at its centre is the button, the header and close button are hit-testable, no
sideways scroll, 0 console errors; at 9/10 the input still has focus on open; closing the sheet returns focus to the
opener as before. No /api/chat call reaches a server.

## Do not
Change the wall's copy, prices or checkout links, the desktop rail, lib/tutor-turn.ts, or the quota read. No
dictionary changes.

## Rules for every w53 item
.env.local Supabase is PRODUCTION: any harness answers every Supabase request from a fake, with a kill switch failing every non-local request before Chrome starts. No production writes, no /api/generate or /api/try through a server, no production page in a browser, no cron/push/email, no Lemon Squeezy/Meta/Vercel env/DDL, no live Anthropic calls, never print secrets, never push. Mutation-test with a shasum backup and restore byte-for-byte.
Machine: up to sixteen siblings build at once. Iterate with `npx tsc --noEmit` and `npx tsx --test tests/<name>.test.ts`; build with `NODE_OPTIONS=--max-old-space-size=3072`, retry after two minutes if it dies of memory; headless installed Chrome with its own --user-data-dir and a debugging port from your range.
