# badge-moment — the dashboard says once when a badge is earned and names the next one with its count

## Problem (main 8725da3e)
app/dashboard/page.tsx:1465-1548 draws the badge strip (title, `{achUnlocked}/{ACHIEVEMENTS.length}`, a row of tiles lit or padlocked). `isUnlocked(a, achStats)`
(:1489) is all it knows: nothing happens when a badge unlocks and nothing says how far the next is. `achievementProgress` (lib/achievements.ts:90) is used only
on /profile (app/profile/page.tsx:645), behind "View all". There is no `nextBadge` / `badgeUnlocked` key in en.ts (planner grepped). The once-only pattern
exists for streaks on this same screen: :726 `claimMilestoneOnce(me, streakVal)` (lib/daily.ts:113) then setMilestone / setConfetti.
Carried as not built in Session 67 (d) and Session 68 (d) 2.
Who / cost: every student with a pack sees the strip on every dashboard visit and is never told a badge was earned or how near the next is. With no paying
customer, what code can move is whether the few who made a pack come back for a second and third session, which is where the limits and the Pro offers are
met; a named near goal ("7-day streak, 5 of 7") is the cheapest reason this screen can give. Effect on revenue is indirect and unmeasured; do not claim one.

## Fix
- lib/achievements.ts: `nextAchievement(stats)` → the locked badge with the highest progress fraction (ties by list order) with `{ achievement, have, goal }`, or
  null when all are lit. Read `achievementProgress` and tests/locked-badge-is-not-full.test.ts first: a locked badge is never shown as full, so `have < goal` always.
- New lib/badge-seen.ts (pattern: lib/daily.ts `claimMilestoneOnce`, scopedKey per account, localStorage): `claimNewBadges(userId, unlockedIds)` returns the ids
  not yet recorded and records them. On the first ever call for an account (no stored set) it records everything and returns [], so existing accounts get no
  burst. Storage that throws → returns [] (never a moment it cannot remember having shown).
- Dashboard: claim only after `achStats` is built from a WHOLE read (never on the incomplete-load path; the same rule that keeps a streak badge earned, Session
  67). If one or more ids are new, one moment for the first: its tile scrolled into view inside the strip (scroll the strip, not the page) with a ring, and a
  `role="status"` line "Badge unlocked: {title}". The ring is a CSS animation under `@media (prefers-reduced-motion: no-preference)`; reduced motion gets the
  static ring and the line. No confetti here if the streak milestone modal is opening in the same pass (one celebration at a time: milestone wins).
- Under the strip one muted line from `nextAchievement`: "Next: {title} · {have} of {goal}" (absent at 14/14).
- Two keys in all ten dictionaries (LOCALES in lib/i18n/config.ts): `dashboard.badgeUnlocked` ({title}) and `dashboard.nextBadge` ({title}, {have}, {goal}),
  placeholders identical in every locale, no em dash in any, written by editing in the register of the neighbouring `dashboard.*` lines.

## Owned files
app/dashboard/page.tsx · lib/achievements.ts · lib/badge-seen.ts (new) · app/globals.css (one small rule block for the ring; put it beside the study-fx block
and remember Lightning CSS drops declarations after an in-block comment) · the ten dictionaries (two added keys under `dashboard` only) ·
tests/achievements.test.ts · tests/badge-seen.test.ts (new)

## Reproduce before / measure after (local build, fake Supabase whose replies you can change between loads)
At 375x812 and 320x568 in en, si and de:
- Load with 2 badges earned on an account with no stored set: no moment (first call records). Change the fake so a third unlocks, reload: one status line and
  the ring on that tile, tile inside the strip's visible box, page scrollY unchanged. Reload again: nothing.
- A failed or partial read (make one of the dashboard's reads 500): no claim made, and the badge is still announced on the next whole read.
- prefers-reduced-motion emulated: `document.getAnimations()` holds no ring animation; the line is there.
- The next-badge line fits at 320 in si and de (1-2 lines, no overflow); `document.scrollingElement.scrollWidth === innerWidth`; the strip's height before the
  line is unchanged and nothing below shifts after first paint (the line is drawn in the same pass as the strip, not later).
- Second account on the same browser: its own set (no moment inherited, none suppressed).

## Tests that must fail on main
nextAchievement: picks the nearest locked badge, breaks ties by order, null when all lit, never returns have >= goal. claimNewBadges: [] on first call, exactly
the new id once and never again, keyed per account, [] when storage throws. Source pin: the dashboard claims only on the whole-read path. Dictionary parity
(tests/i18n.test.ts) stays green with the two keys. Mutants: return every unlocked id on first call; ignore the account in the key.

## Do not change
Which badges exist or their goals, `isUnlocked`, the streak milestone modal, the profile page (another item owns it), UpgradeNudge and the offers on this screen
(another item changes components/UpgradeNudge.tsx and lib/use-ai-health.ts), the dashboard's read logic. Lean wave: tsc + your test files + tests/i18n.test.ts +
eslint on touched files. Hard rules: fake Supabase only, kill switch on, never push.
