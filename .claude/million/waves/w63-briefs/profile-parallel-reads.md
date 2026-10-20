# profile-parallel-reads — /profile starts its independent reads together once the user id is known

## Problem (verified on main 37208a07)
`app/profile/page.tsx` load effect (:105-280) awaits five round trips in series: sharedGetUser (:106) -> readProfile (:139)
-> packs `id, flashcards` fetchAllRows (:173-176) -> getStreaks (:197) -> Promise.all[card_progress ease=easy, pack_members]
(:220-238) -> fetchAllIn shared packs (:262, depends on membersRes) -> setLoading(false). Nothing after readProfile uses the
profile row; packs, streaks and the card_progress/pack_members pair need only `uid`.
Auditor (local build, fake Supabase, 360x740 3x DPR, CPU 4x, +150 ms/request): "Edit username" pressable median
cold 4025 -> 2649 ms, warm 3984 -> 2654 ms (-1.33 s) with the reads started together; FCP/TBT/CLS unchanged.
Profile is the slowest signed-in screen measured (home 2.5-2.9 s, dashboard 2.4 s).

## Who / cost
Every returning signed-in student opening Profile (streak, badges, Edit username) waits ~4 s on a slow phone; on real
300-600 ms mobile RTTs three serial trips cost 1-2 s per visit.

## Fix (app/profile/page.tsx only)
Right after `uid` is known (before or beside readProfile), start:
`packsP` (the packs fetchAllRows), `streaksP` (getStreaks(supabase, uid)), `restP` (the Promise.all of the two fetchAllRows).
Replace the awaits at :173-176, :197, :220 with `await packsP` / `await streaksP` / `await restP`. Every branch, `alive`
check, error check, console.error, setState order and setLoading(false) stays exactly where it is, so the screen shows what
it shows today, including on every failure path. The profile-error and packs-error early returns must not leave an
unhandled rejection: attach a no-op `.catch(() => {})` to each speculative promise (the awaited original still rejects
into load()'s catch) or equivalent. The shared-packs fetchAllIn stays after restP. Keep the comments, moved with their reads.
Do not change what is selected, the paging helpers, or readProfile.

## Owned files
app/profile/page.tsx (+ a new tests/profile-parallel-reads.test.ts).

## Reproduce before / measure after
Harness: local build, fake PostgREST + auth on 127.0.0.1, kill switch failing every non-local request before Chrome starts,
own --user-data-dir, 360x740, CPU 4x, ~150 ms added per request. Record resource-timing start/end of profiles?select=,
packs?select=id,flashcards, study_sessions, card_progress?...ease=eq.easy, pack_members. Before: four waves after
auth/user. After: packs/study_sessions/card_progress/pack_members start within ~50 ms of the profiles request.
Time to "Edit username" enabled: >= 6 warm + 6 cold loads per build, alternating; expect ~4.0 -> ~2.65 s.
Parity: DOM text snapshot of /profile identical before/after (streak, best streak, badges, cards mastered, pack count, XP).
Failure paths: fake answering 500 to profiles, then to packs, then to card_progress — same banner/screen as main, no
unhandledrejection in the console.

## Tests that must fail on main
A test (source-level is acceptable, behaviour preferred: drive load order with a stub client if feasible) asserting the
packs, streaks and card_progress/pack_members reads are started before the profile read is awaited/checked. Mutation: move
one start back after its old await -> test fails. Existing pins in tests/stale-effect, loader-crash, unbounded-reads,
read-profile, streak, gamification, pack-counts, failed-read-study must still pass unchanged (grep -l app/profile/page tests).

## Do not change
Anything outside app/profile/page.tsx except the new test; the stale-run `alive` guard; the screen's output.
