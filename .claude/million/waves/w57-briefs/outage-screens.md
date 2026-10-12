# outage-screens — "this is on our side" on the tutor, /solve, the voice tutor and /try (size M)

## Problem (read on main; components/AiDownNote.tsx:23 and lib/use-ai-health.ts:51/:143 exist, used only
## by /upgrade and /upload)
During an outage these screens print only errors.aiUnavailable, "Couldn't reach the AI just now. Try again
in a moment." (lib/i18n/dictionaries/en.ts:1026), which Session 66 judged reads as the student's own
connection and invites retries that cannot work:
- app/ai-tutor-chrome.tsx ~:618 — the error becomes the reply bubble.
- app/solve/page.tsx ~:571 — thrown UserFacingError, red box.
- app/voice-tutor/page.tsx ~:807-809 — spoken and put on the transcript.
- app/try/page.tsx: app/api/try/route.ts:589-590 answers 502 ai_unavailable; the page marks it `ours`
  (~:1717-1733) and (~:2825-2873) draws Try again plus a "Create a free account" link to /upload, where the
  same Generate fails for the same reason. Nothing on /try asks health.
(/quiz is the sibling item `quiz-failed-start`'s; do not touch app/quiz.)

## Who and cost
Production's credit is out now: every tutor question, photo solve and voice turn ends on a sentence that
blames the student, and /try (the only stranger-facing funnel, ~33 visitors a week) answers an outage by
sending the visitor to sign up for a product that fails on the next screen.

## Fix
Two new keys in all ten dictionaries (LOCALES in lib/i18n/config.ts: en es fr pt de hi zh ja ko si):
- `errors.aiDownShort` — en: "This is on our side, not your connection. It was not counted against your
  plan, and your saved cards still work."
- `growth.try.aiDownNote` — en: "This is on our side, not your connection or your notes. Making packs is
  paused for everyone right now, with an account too. Your notes stay in this box."
No em dashes; Korean at the level the dictionary already uses; "pack" by the one noun each locale uses.
On each of the three signed-in screens keep the failing code in state and call
`useAiDown(isAiOutageCode(code) && <that failure is still on screen>)`; draw `<AiDownNote>` directly under
the error (solve: under the red box, never on a quota wall; tutor sheet: under the failed bubble, above the
composer; voice tutor: on the transcript only, never spoken). On /try: when the failure is `ours`, the code
is an outage code and health says down, draw `<AiDownNote text={t("growth.try.aiDownNote")}/>` under the
alert and above the existing buttons. Both buttons stay; no other /try copy or layout moves.
No health GET before a failure on any screen.

## Owned files
app/ai-tutor-chrome.tsx · app/solve/page.tsx · app/voice-tutor/page.tsx · app/try/page.tsx ·
the ten lib/i18n/dictionaries/*.ts (shared, add only your two keys) · tests/ai-down-screens.test.ts (new)

## Reproduce before / measure after
Local build, fake Supabase, kill switch; in-page interceptor answers /api/chat, /api/solve, /api/try with
502 `{code:"ai_unavailable"}` and /api/health/ai with 503 `{ok:false}`. Never call /api/try or
/api/generate through the server.
Before: each screen shows only the bare sentence, 0 `[data-ai-down]` nodes (check the attribute AiDownNote
really sets).
After, 390x844 and 320x568, en and si: one role=status note under each failure; 0 health GETs before the
press and exactly 1 after; no horizontal overflow; the voice tutor's speech queue does not contain the
note; health 200 or unreachable → 0 notes; /try: note drawn, Try again and Create a free account both
present, textarea length unchanged; a cap refusal (demo_ip_used) or a quota wall draws no note.

## Tests that must fail on main (tests/ai-down-screens.test.ts)
- each of the four files imports useAiDown + isAiOutageCode and draws AiDownNote; the hook's argument
  includes the outage-code test (not `true`).
- voice tutor: the note's text never reaches the speak call.
- both keys exist in all ten dictionaries, with no em dash.
Run: tsc, eslint silent, the new file, tests/i18n.test.ts, tests/first-load-budget.test.ts for /try after
one build.

## Do not change
tests/ai-down-notice.test.ts (sibling `outage-sells` turns its users list into an allow-list that already
names your four files; if that item is dropped the integrator adds them). lib/use-ai-health.ts,
components/AiDownNote.tsx, app/quiz/**, the /try buttons, any route, quota-wall behaviour.
