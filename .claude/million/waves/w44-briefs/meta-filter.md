# meta-filter — the META card filter silently deletes real exam cards

## Problem (auditor reproduced with repairCards at c98456a: 15 legitimate cards in, 0 kept; code verified)
- lib/card-repair.ts:268-285 META list; :323-326 isMetaCard tests every pattern against question OR answer;
  repairCards drops the card on stream, save and sample with no trace.
- Dropped examples (make all 15 fixtures; the auditor's probe may still be at <session scratchpad>/meta-probe.ts):
  "Why is C major the easiest key to read? -> The notes do not include any sharps or flats."
  "What is a limitation of Source B on the 1932 famine? -> Grain requisition quotas are not mentioned in the source."
  "What did the auditor miss in the Lehman 10-Q? -> The notes did not mention Repo 105 transactions."
  "What should an auditor do if a contingent liability is not mentioned in the notes? -> Qualify the opinion."
  "... Voids are not included in the material."; "outside the scope of the material claim"; "beyond the scope of the
  notes payable account"; a German Leitner card containing "diese Lernkarte";
  ko "주어진 자료에 없는 정보를 근거로 판단하는 오류는?", "표본 자료에 포함되지 않은 값을 추정하는 방법은?";
  ja "資料に含まれない費目はどれか"; zh "史料解读：资料中没有提到的改革措施是什么？".
- Offending patterns: :272 (not covered|mentioned|included|discussed in the notes|source|material|pack), :273 (the
  notes do not cover|mention|include...), :271 (outside/beyond the scope of ... material|source|notes), :280
  (bare `diese Lernkarte`), :282, :284, :285 (노트|자료, ノート|資料, 笔记|资料).
- tests/card-repair.test.ts has no kept-fixture for any of these.

## Who / cost
Music theory, history source analysis, accounting/audit, materials science, and ko/ja/zh students (자료/資料/资料 are
ordinary exam words): correct cards vanish from a pack that cost a quota slot. The file's own rule: "a false match
deletes a real one" is the worse error.

## Fix (lib/card-repair.ts only)
Make the notes/source/material family fire only on a card that is ABOUT the pack:
- never on the question side;
- on the answer only when the statement is the whole or dominant content of a short answer (e.g. under ~120 chars and
  the match begins the answer / its first clause) AND the question does not itself name the noun
  (notes/source/material/자료/資料/资料/노트/ノート/笔记): a question about a source or the notes is subject matter;
- `diese Lernkarte` needs a refusal beside it (mirror the English "this card is out of scope / should not appear" set) or goes;
- scope pattern: only "(this|these|your) (pack|notes|cards|deck)", not material/source, not "the notes payable".
Prefer missing a META card (one odd card on screen) over deleting a real one. Update the comment at :252-267.

## Owned files
lib/card-repair.ts, tests/card-repair.test.ts

## Before / after
Before: the 15 cards through repairCards keep 0. After: keep 15; every existing dropped META fixture in
tests/card-repair.test.ts still drops; the one-question trimming fixtures unchanged. If the w32 ER dropped-card list
is available offline in the repo (.claude/million/), re-run it and report any card whose verdict changed. No live generation.

## Tests that must fail on main
15 kept fixtures (one test each or a table). Mutant check: reverting any one narrowed pattern to its current form
fails at least one kept fixture; widening a kept META fixture's guard fails a dropped one.

## Do not change
The trimming half of the file, repairCards' signature, the SELF_QUESTION/EMPTY_ANSWER pair, any prompt.

## Rules for every w44 item
- Base: main at 1cc8e19 (= c98456a + the wave script). Work only in your worktree; never push.
- Touch only the owned files above (plus the ten dictionaries / a new test file if the brief says so). If the fix needs another file, stop and say so in your report.
- Reproduce BEFORE on main, measure AFTER on your branch, same harness. Harness = local production build (NODE_OPTIONS=--max-old-space-size=3072), your fake Supabase on 127.0.0.1, a kill switch failing every non-local request, installed Google Chrome headless with its own --user-data-dir, service worker blocked. /api/generate and /api/try are intercepted, never served. No production page in a browser, no live AI call, no email/push/cron, no Lemon Squeezy.
- Gate before you report: npx tsc --noEmit (0), npx eslint app components lib scripts tests (silent), npm run build (87/87), STYDRA_GATE=1 npm test (fail 0; baseline 7678 pass).
- Mutation-test your new tests: shasum backup, mutate, see red, restore byte-for-byte.
- Traffic is ~33 visitors a week and there is no paying customer: report what changed on the harness, claim no funnel effect.
- Commits end with: Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
