# ai-down-notice — during an AI outage /upgrade sells with no warning and /upload only says "try again in a moment"

## Problem (auditor walked a local build of 1bce788a; fake Supabase, /api intercepted, /api/health/ai -> 503 {ok:false})
- Nothing in app/, components/ or lib/ fetches /api/health/ai (verified by grep:
  only lib/ai-health.ts and .github/workflows/ai-health.yml name it). The route is
  CDN-cached: 200 `s-maxage=300`, 503 `s-maxage=60`, body `{ ok }` (lib/ai-health.ts:46-49).
- /upgrade signed in (en, ko) and out shows two live checkout links and no outage
  wording. Shots: scratchpad/w56-aidown/shots/upgrade-en-in.png, upgrade-ko-in.png.
- /upload text, topic and YouTube each end in the one alert "Couldn't reach the AI
  just now. Try again in a moment." (errors.aiUnavailable, en.ts:1026), identical
  on three presses, for an outage that lasts hours. Shots: upload-en-390-text3.png.
- Production is in exactly this state today (Session 65: credit out).

## Who and cost
A student who pays mid-outage gets a plan where every AI feature fails on the
first try: with no paying customer yet, the first sale becomes a refund. A new
signup's first Generate fails and "couldn't reach" reads as their connection;
nothing says their notes are kept or that saved cards still work.

## Fix
1. lib/use-ai-health.ts (new, tiny, no dependency): `aiHealth()` returns a
   module-level promise of "ok" | "down" | "unknown", one GET per tab (plus
   sessionStorage with a ~2 min TTL in try/catch). 200 {ok:true} -> ok; 503
   {ok:false} -> down; network error, any other status or a bad body -> unknown.
   A hook `useAiDown(when: boolean)` that asks only when `when` is true.
2. components/AiDownNote.tsx (new): one muted paragraph (`role="status"`), text
   from the new key, with a link to /review.
3. app/upgrade/page.tsx: ask once on mount; when "down", one line above the plan
   cards: making new packs, quizzes and tutor answers is paused on our side right
   now; saved cards still work; you can subscribe now or wait. Checkout stays live
   and unchanged. Reserve no height (it is rare); it must not shift the payer line.
4. app/upload/page.tsx: do NOT ask on mount. When a Generate/extract/transcript
   failure's code is `ai_unavailable` or `ai_busy`, ask then; if "down", draw
   AiDownNote under the existing alert: this is on our side, nothing was taken
   from your allowance, your notes are still here, your saved cards still work.
   "ok" or "unknown": today's screen, byte-identical.
5. Two new keys at most (`errors.aiDownNote`, `upgrade.aiDownNote`) in ALL TEN
   dictionaries; plain sentences, no em dashes, Korean at the level the file
   already uses, "pack" by each locale's one noun (Sessions 60-61).

## Owned files
- lib/use-ai-health.ts, components/AiDownNote.tsx (new)
- app/upgrade/page.tsx
- app/upload/page.tsx
- the ten lib/i18n/dictionaries/*.ts (shared; add keys only)
- tests/ai-down-notice.test.ts (new)

## Must not change
- lib/ai-health.ts, app/api/health/ai/route.ts, tests/health-ai.test.ts, the workflow.
- /try, /quiz, the tutor, /solve, the dashboard and pack-page nudges (later).
- /upgrade's first-load budget has about 3 kB of headroom (tests/first-load-budget.test.ts,
  gated): no new import on /upgrade beyond the hook; if AiDownNote pulls weight,
  inline a <p> there. Checkout hrefs, prices, `track(...)` calls untouched.
- /upload's kept input, the free-quota wall, `setError` semantics.

## Tests that must fail on main (tests/ai-down-notice.test.ts)
- `aiHealth` verdicts for 200/ok:true, 503/ok:false, 500, a rejected fetch, a
  non-JSON body; two calls make one fetch.
- Source: /upgrade and /upload import the hook; /upload calls it only inside the
  failure path; no other file under app/ fetches /api/health/ai.
- The two keys resolve in all ten locales (tests/i18n.test.ts will also hold parity).
Mutation: make "unknown" count as down; a test fails. shasum backup, restore.

## Reproduce before / measure after
Harness as the auditor's (scratchpad/w56-aidown: fake.mjs, killswitch.mjs; every
/api call answered in the page, /api/generate NEVER reaches a server). With
health 503: /upgrade shows the line in en, ko, si at 390x844 and 320x568,
scrollWidth == viewport, checkout links present; /upload after a 502
ai_unavailable shows the note with a working /review link and the textarea
length unchanged. With health 200 and with the fetch rejected: no line on either.
Exactly one GET /api/health/ai across /upgrade -> /upload -> /upgrade in one tab.
Run: tsc, the new test, tests/i18n.test.ts, tests/docs.test.ts, eslint; the integrator runs the gated budget test.
