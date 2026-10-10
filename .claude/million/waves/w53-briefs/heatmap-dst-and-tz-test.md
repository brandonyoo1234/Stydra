# heatmap-dst-and-tz-test (S) — today's heatmap square in midnight-DST zones, and one test that reads the machine's zone

Main: d75ac8f3.

## 1. Today's square is blank for months in Santiago, Cairo, Beirut, Havana
Evidence: components/StudyHeatmap.tsx:51-90. `today.setHours(0,0,0,0)`; a `cursor` Date walks from `start` with
`cursor.setDate(cursor.getDate() + 1)` and each cell is `future = cursor > today`. Where the spring-forward gap is at
00:00, the cursor lands on 01:00 on the gap day and stays at 01:00 for every later cell, so today's cell (01:00) is
`> today` (00:00) → `future: true` → drawn transparent with an empty label. The audit reproduced it with a verbatim copy
of the walk and an injected clock: TZ=America/Santiago at 2026-10-10 and 2026-09-07, Africa/Cairo 2026-05-10,
Asia/Beirut 2026-05-01 all give today's cell `future: true`; Seoul, Los_Angeles, Kiritimati, Colombo, Berlin, New_York
are correct. It lasts as long as the gap day is inside the grid (Santiago: 2026-09-06 to about January 2027).
Who: students in Chile, Egypt, Lebanon, Cuba. They study, the streak number rises, and the square for today stays empty
on the home and dashboard. Small audience; plainly wrong.
Fix: extract the walk into a pure function, `lib/heatmap-grid.ts` `buildHeatmapGrid(days, weeks, now)` → columns of
`{ date, key, studied, future }` (labels stay in the component, which needs `t` and the locale). Compare keys, not
instants: `todayKey = localDateKey(now)`, `future = key > todayKey`. Build each cell's Date at local noon so the cursor
never sits on a gap and no day is skipped or doubled. StudyHeatmap calls it; markup, labels and month labels unchanged.

## 2. tests/reminder-activation.test.ts fails under a far-west zone
Planner ran it: `TZ=Pacific/Pago_Pago npx tsx --test tests/reminder-activation.test.ts` → pass 39, fail 1
("one send per account, ever", ~line 137). Green under Seoul, LA, Kiritimati, Colombo, Berlin. The cron runs in UTC in
production, so this is the test building its fixture days from the process zone. Fix the TEST only: pass an explicit
`now`/day key, or build fixture dates from the same day-key helper the code uses. If reading it shows the product code
is what depends on the zone, stop and report instead of editing app/api/cron or lib/reminder-*.

## Owned files
components/StudyHeatmap.tsx, lib/heatmap-grid.ts (new), tests/heatmap-today-cell.test.ts (new),
tests/reminder-activation.test.ts.

## Tests that must fail on main
tests/heatmap-today-cell.test.ts. The zone must be set before Node reads it: spawn a child (`process.execPath` with tsx,
`env: { ...process.env, TZ }`) per zone, or the test proves nothing on a Seoul machine. For America/Santiago
(now 2026-10-10T12:00 local and 2026-09-07), Africa/Cairo 2026-05-10, Asia/Beirut 2026-05-01, Europe/Berlin 2026-03-29
and 2026-10-25, Pacific/Kiritimati, Asia/Seoul: exactly one cell has today's key and it is `future: false`; no cell with
key <= today is future; keys are unique and consecutive across the whole grid; the last column ends on a Saturday.
Before the fix (run the same assertions against a copy of the old walk, or record the red run) Santiago and Cairo fail.
Mutation: back to `cursor > today` → red. And the Pago_Pago run of reminder-activation goes 39/1 → 40/0, still 40/0
under Pacific/Kiritimati and UTC.

## Measure after
`npx tsc --noEmit`; the two test files under TZ=Asia/Seoul, America/Santiago, Pacific/Pago_Pago; one harness screenshot
of the home heatmap (fake Supabase, kill switch) to show the grid is drawn as before.

## Do not
Change lib/dates.ts, the streak walk, the cron, or the reminder code. Never trigger the reminder cron or send a mail or
push. No dictionary changes.

## Rules for every w53 item
.env.local Supabase is PRODUCTION: any harness answers every Supabase request from a fake, with a kill switch failing every non-local request before Chrome starts. No production writes, no /api/generate or /api/try through a server, no production page in a browser, no cron/push/email, no Lemon Squeezy/Meta/Vercel env/DDL, no live Anthropic calls, never print secrets, never push. Mutation-test with a shasum backup and restore byte-for-byte.
Machine: up to sixteen siblings build at once. Iterate with `npx tsc --noEmit` and `npx tsx --test tests/<name>.test.ts`; build with `NODE_OPTIONS=--max-old-space-size=3072`, retry after two minutes if it dies of memory; headless installed Chrome with its own --user-data-dir and a debugging port from your range.
