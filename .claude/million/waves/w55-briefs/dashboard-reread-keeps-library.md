# dashboard-reread-keeps-library

## Problem (verified on main 037d7473, app/dashboard/page.tsx)
1. loadAll writes unconditionally: setPacks(coerceStoredPacks(owned)) :587, setSharedPacks :588,
   setPackTotal :594, setQueueWhole :599, setExamDates :600, setCardProgress :601. The same-day
   return (useNewDay's second callback, ~:828) runs this same loader over a library already on
   screen. When that run's packsRes.error is set, `owned` is empty or a prefix: the library is
   replaced, the verdict becomes "loadFailed" (~:642) and the gate at :1620-1622 draws <LoadFailed/>
   where the student's packs were a second ago. A failed progress read swaps the schedule for a
   prefix ("14 cards ready" disappears). w54's dashboard-quiet-return fixed only the banner blink;
   Session 64 (d) 4 records this as left.
2. The banner's X at :1138 is `onClick={() => setLoadError(null)}`. LoadFailed vs the
   empty-library hero is decided by the same state (:1621), so the X over a library that never
   arrived draws "Let's build your first pack" with a Create CTA over an intact library. The
   comment at ~:1609-1617 describes this hazard.

## Who and cost
A student with a real library tabbing between Stydra and their notes on train or campus Wi-Fi: one
failed packs request after 30 s away blanks the library; one tap on X says they have no packs.
Rare per visit, "my work is gone" when it happens, to exactly the engaged students.

## Fix
- A ref that is true when a run finished with packs set and no packsRes.error (reset by Retry and by
  a run that starts with nothing on screen). On a run that started over a drawn library:
  packsRes.error or !packsRes.complete -> skip setPacks/setSharedPacks/setPackTotal;
  progressRes.error or !progressRes.complete -> skip setCardProgress and setQueueWhole;
  examRes.error -> skip setExamDates. The verdict for a kept library is "loadIncomplete" (banner),
  never "loadFailed".
- The X: its own state (bannerHidden), reset when the loader's verdict changes and on Retry; render
  the banner on `loadError && !bannerHidden`; do not draw the banner at all while the LoadFailed
  panel is on screen. loadError is written only by the loader and Retry.
- A return that succeeds must still clear the banner and update the due count (w54's behaviour).

## Owned files
app/dashboard/page.tsx, tests/dashboard-reread-keeps-library.test.ts (new),
tests/new-day-reload.test.ts (move pins only). If tests/needs-onboarding.test.ts,
tests/tutor-packs.test.ts or tests/dashboard-shared-library.test.ts pin a line you moved, move the
pin and list it in the handoff; change no assertion's meaning.

## Tests that must fail on main
Source pins in the new file: the three pack setters sit behind the kept-library check; the progress
and exam setters behind theirs; the X no longer calls setLoadError; the banner is not rendered with
LoadFailed. Mutants (shasum backup): make the guard always false -> red; restore
setLoadError(null) on the X -> red.

## Reproduce before / measure after
Harness: next start with the fake Supabase URL, kill switch, headless Chrome 390x844, own
--user-data-dir. Before: /dashboard with 3 packs; make the fake answer packs with 500; hide the tab
with the clock 40 s on and return -> rows gone, LoadFailed drawn. Reload with packs failing from
the start, press X -> "Let's build your first pack". After: the three rows are the same DOM nodes
after three failing returns, banner reads the loadIncomplete line, 0 skeleton samples; X over a
never-arrived library leaves LoadFailed and its Try again. w54's walk still holds: same alert node
on failing returns 2 and 3, and a succeeding return removes the banner and draws the due count.
Iterate with tsc and single test files; no full suite (integrator gates).

## Do not change
lib/* loaders, the morning (new-day) path's behaviour with nothing on screen, the search or
achievements code, any dictionary.
