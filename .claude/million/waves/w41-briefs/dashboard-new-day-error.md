# dashboard-new-day-error — the morning re-read clears last night's "couldn't load" banner

## Problem (verified on main)
app/dashboard/page.tsx:605 `useNewDay(() => setReloadKey((k) => k + 1));` does not clear
`loadError`. The loader only ever sets it (:451, :530, :537, :577); only `retry()` (:588-590) and
the banner's close button (:913) clear it. So an evening failure keeps the fixed role=alert banner
(:903-916) over a library that the morning re-read loaded fine. Session 49 (d)4 lists it
(new-day-reload). app/review/page.tsx and app/signed-in-home.tsx pass full `retry` and are fine.

## Who / cost
Students who leave the dashboard open overnight (installed PWA, a due push focusing the old tab)
after a failed evening read. At the daily-return moment they see "part of the dashboard didn't
load" over correct due counts. Rare; one-line fix.

## Fix
`useNewDay(() => { setLoadError(null); setReloadKey((k) => k + 1); });`
Keep the no-skeleton behaviour: no setLoading(true), no setPackTotal(null). If the morning read
fails again, the loader sets loadError again as now. Update the comment above it in one sentence.

## Owned files
app/dashboard/page.tsx, tests/new-day-reload.test.ts.

## Tests that must fail on main
tests/new-day-reload.test.ts: change the dashboard SCREENS entry (:134-138) so the pin requires the
callback to clear loadError and bump reloadKey, and still forbids setLoading/setPackTotal inside
it (extract the callback body and assert). Mutation-check: restoring the old line fails it;
dropping the setReloadKey fails it.

## Reproduce / measure
Mutation check is enough for S. Optional harness (under the flock lock): fake Supabase that 500s
the packs read, then serves it; advance the clock past midnight and dispatch visibilitychange.
Before: banner stays. After: banner gone, packs render. All four checks.

## Must not change
retry(), the loader, the banner markup, other screens' useNewDay calls, lib/use-new-day.ts.
