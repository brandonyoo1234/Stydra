# plainprose-mutant-guard (S, tests only) — the run-memo mutant fails in seconds instead of hanging the suite
See _common.md. Owned: tests/plainprose-dash-cases.test.ts ONLY. No production file changes. Another item edits
lib/model-json.ts in this wave; you must not, except as a restored mutant.

## Problem
Session 57 (d)8: "the run-memo mutant hangs the suite rather than failing it". The memo is in lib/model-json.ts: the
line `if (at >= run.from && at < run.to) return run.bond;`. Measured on a scratch copy with that line deleted:
'a—'.repeat(n/2) takes 1.7 s at 8 kB, 6.3 s at 16 kB, 35 s at 32 kB (quadratic), so the 90 kB case at
tests/plainprose-dash-cases.test.ts:209 would run about 4.5 minutes for ONE reading before bestRunMs (:197-206) can
stop, and the whole suite sits on it. No student sees this; it costs the next reviewer who mutation-tests model-json.ts
(this wave's plainprose-table-math item requires exactly that) a hung suite and a killed agent on a loaded Mac.
The other timing tests were swept and need nothing: math-plain (:244-251), table-row (:272-279, best of five) and this
file are already best-of-N; office-text-linear:101, jsonl-stream:247/:263, ai-retry:230 and review-screen:357/:364 are
read once with 50x headroom. Leave them.

## Fix
For each LONG_LINES shape add a small-size guard that runs first: time the ~9 kB version (best of three) and fail
above about 150 ms (correct code: a few ms; the mutant: about 2 s; pick the bound from what you measure under load,
at least 20x the loaded reading), with a message naming the shape. When a shape's guard fails, do not take the 90 kB
reading for that shape (fail it with the same message instead), so the file ends in seconds either way. Do not loosen
or remove any existing assertion; the 90 kB bounds stay as they are when the guard passes.

## Verify
With `shasum lib/model-json.ts > /your/scratch/sum`, delete the run-memo line and run
`npx tsx --test tests/plainprose-dash-cases.test.ts`: before your change no result inside 4 minutes (stop it; do not
wait longer); after, failing lines naming the long-line shapes inside about 10 s. Restore and `shasum -c`.
Unmutated: the file passes three times in a row while a build runs beside it and its duration grows by under a second.
Report both sets of timings and the load average they were taken at.
