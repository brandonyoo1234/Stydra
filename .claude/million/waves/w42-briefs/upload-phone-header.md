# upload-phone-header: a new account's /upload notes box starts on the first screen at 320x568, in all ten locales (MANDATORY)

## Start from w41's held branch
`git cherry-pick b189c5c 7e67cfc` (branch million/w41-upload-box-in-reach) onto main 1fcace0 first.
They bring: the active Paste notes tab focuses + scrolls to `#upload-notes` (`pressTab`), the
no-notes offer (`noNotesOffer`, one DemoPackOffer) moved under the box below `sm` via
`useBelowSm` in lib/upload-box-reach.ts, and tests/upload-box-in-reach.test.ts (+ owns-pack,
free-cap-on-arrival edits). Read .claude/million/waves/w41-briefs/upload-box-in-reach.md and
SESSIONS.md Session 51 (c)/(d)1 for why it was held.

## Problem (evidence)
With those commits a packless account at 320x568 still sees 0 px of the box in si/es/fr/pt/de:
box top 544 vs BottomNav top 503. What sits above it on the branch (app/upload/page.tsx):
nav row `py-4` with a 40 px logo (~2345-2353); `mb-8` heading block with h1 `text-3xl`
(upload.heading, si four lines) + headingSub paragraph (~2393-2397); the mode tabs
`flex flex-wrap gap-2 mb-6` (~2500-2511, two-three rows in si/es/fr/de); the photo hint line
(`-mt-3 mb-6`) and the topic hint line (`-mt-1 mb-6`) (~2520-2545). A smaller h1 alone gave si
7-15 px and es/fr/pt 0 (Session 51 (d)1), so this needs a real phone-header redesign.

## Who / cost
Every new signup on a small/budget phone landing on the first-pack screen (onboarding sends
them here). The first own pack is the activation every paywall depends on.

## Fix (below `sm`, packless account; you design it, these are the levers)
- Compact header: h1 at `text-2xl` (or smaller) below sm; headingSub hidden below sm or folded
  into one line; tighter nav padding below sm; trim `mb-8`/`mb-6` gaps.
- Tabs as one row at 320 in every locale: e.g. a 3-segment control (`grid grid-cols-3`) with the
  emoji over a short label, labels allowed to wrap inside their segment, each segment >=44 px tall.
  No horizontal page scroll (at 320 the row is 288 px; see the comment at ~2492).
- Photo and topic hint lines: keep both reachable, but they may move under the box below sm, or
  share one row. Keep their 44 px `.tap-tall` tap regions non-overlapping.
- A header component (e.g. components/UploadPhoneHeader.tsx) is fine if it keeps page.tsx readable.
- Accounts that own a pack may get the same compact header below sm, but the pass is the packless one.
- From `sm` up nothing moves (desktop screenshots identical to main).
Prefer no new i18n keys; if a short tab label is truly needed, add it to all ten dictionaries.

## Owned files
app/upload/page.tsx, lib/upload-box-reach.ts, any new components/Upload*Header*.tsx,
tests/upload-box-in-reach.test.ts, tests/owns-pack.test.ts, tests/free-cap-on-arrival.test.ts,
a new tests/upload-phone-header.test.ts.

## PASS criterion (measured, every locale)
Local production build, fake Supabase (fresh account, no packs, no draft), kill switch before
Chrome starts, /api/generate and /api/try intercepted. On arrival at /upload at **320x568** in
**all ten locales** (en es fr pt de hi si ko ja zh): `#upload-notes` top < BottomNav top, with
**>= 48 px of the box visible** above the nav (report box top, nav top, visible px per locale in
a table). Also 360x740 in all ten: box fully or more visible than main. CLS on arrival <= main.
No horizontal scroll (scrollWidth == 320). Tabs: each >= 44 px tall, all on screen.
Before (main and the w41 branch): record the same table (expect 0 px in si/es/fr/pt/de).

## Tests that must fail on main
- Below sm, the header renders compact (pin the classes or a pure layout decision) and the tabs
  render as one non-wrapping row/grid; mutation-check (restore wrap / text-3xl -> test fails).
- Keep the w41 tests green (active tab focuses the box; one DemoPackOffer at any width).
- demo-pack, first-pack, claim-empty-handed, upload-draft, upload-offer-truth, tap-target tests.

## Must not change
DemoPackOffer, lib/upload-draft.ts, the carry=lost / carry=notyours notices, `freeWall` /
`wallAtTop` and where `upgrade_shown` fires, UsageMeter logic, desktop (sm+) layout, the
uploads.dropFile / browseHint / unsupported strings (another w42 item edits those).
Heavy steps (build, full npm test, Chrome) under the flock heavy.lock.
