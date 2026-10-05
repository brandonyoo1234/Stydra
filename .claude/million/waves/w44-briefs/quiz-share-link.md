# quiz-share-link — a shared quiz result links to the pack's public page when the pack is already shared

## Problem (verified in code)
- lib/result-card.ts:83-85 `resultShareUrl(origin, locale)` always returns
  `shareLinkFor(origin + "/try?utm_source=quiz_result&utm_medium=share", locale)`.
- app/quiz/[id]/page.tsx:201 selects only `id, title, flashcards`, so the page never knows the pack's share_id;
  :551 calls `resultShareUrl(window.location.origin, locale)`.
- The pack page already holds the public address when one exists (app/pack/[id]/page.tsx ~:1898, :1939).
- Pinned by tests/result-card.test.ts (~:176, :238) and tests/share-link-language.test.ts (~:49, :86).

## Who / cost
A friend who taps "I scored 8/10" lands on a generic demo instead of the deck the score is about; /share renders the
pack at first paint with Save doors (w34, w42, w43). Only owners who both shared the pack and share a result. Rare.

## Fix
- Add `share_id` to the quiz page's packs select (check the column name against the pack page's own select; the read
  must not fail when the column is null).
- `resultShareUrl(origin, locale, shareId?)`: when shareId is a non-empty string return
  `shareLinkFor(origin + "/share/" + encodeURIComponent(shareId) + "?utm_source=quiz_result&utm_medium=share", locale)`;
  otherwise today's /try link, byte-identical.
- Only an already-public pack is ever linked. The quiz never creates a share_id and never writes the packs row.
- Check every other caller of resultShareUrl and the OG result card route: none may change.

## Owned files
lib/result-card.ts, app/quiz/[id]/page.tsx, tests/result-card.test.ts, tests/share-link-language.test.ts

## Before / after
Unit: with and without a share id, en and ko (lang param kept, utm kept, id encoded). Harness with a faked packs row
carrying share_id: finish a quiz, stub navigator.share (and the clipboard fallback), read the url: before /try..., after
/share/<id>?utm_source=quiz_result&utm_medium=share. With share_id null: /try as on main. The quiz page's request count
is unchanged (same single packs read).

## Tests that must fail on main
The share-id cases above; a source pin that the quiz select names share_id and the call passes it.
Mutants: link /share for a null or empty id; drop the utm; drop the language.

## Do not change
The result card image, the share text, the w40 "study the N you missed" flow, the quiz results reload (w38).

## Rules for every w44 item
- Base: main at 1cc8e19 (= c98456a + the wave script). Work only in your worktree; never push.
- Touch only the owned files above (plus the ten dictionaries / a new test file if the brief says so). If the fix needs another file, stop and say so in your report.
- Reproduce BEFORE on main, measure AFTER on your branch, same harness. Harness = local production build (NODE_OPTIONS=--max-old-space-size=3072), your fake Supabase on 127.0.0.1, a kill switch failing every non-local request, installed Google Chrome headless with its own --user-data-dir, service worker blocked. /api/generate and /api/try are intercepted, never served. No production page in a browser, no live AI call, no email/push/cron, no Lemon Squeezy.
- Gate before you report: npx tsc --noEmit (0), npx eslint app components lib scripts tests (silent), npm run build (87/87), STYDRA_GATE=1 npm test (fail 0; baseline 7678 pass).
- Mutation-test your new tests: shasum backup, mutate, see red, restore byte-for-byte.
- Traffic is ~33 visitors a week and there is no paying customer: report what changed on the harness, claim no funnel effect.
- Commits end with: Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
