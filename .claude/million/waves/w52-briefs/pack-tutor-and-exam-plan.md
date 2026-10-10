# pack-tutor-and-exam-plan — on a pack: a tutor button that works without speech recognition, and an exam date that lands on its plan

You are the only w52 owner of app/pack/[id]/page.tsx. Three small changes, one file.

## Problem (verified on main dd54b93a)
A. app/pack/[id]/page.tsx:3616-3625: when `useSpeechRecognitionSupported()` is false the toolbar draws
   a grey <span> "Study with Tutor" plus the pill `pack.tutorNeedsBrowser` ("Needs Safari or Chrome").
   Nothing on the pack opens the typed tutor, which works in that browser. On a phone the sheet opens
   only on the window event "open-ai-tutor" (listener app/loading-wrapper.tsx:714-718), dispatched only
   from app/signed-in-home.tsx:1506 and app/voice-tutor/page.tsx:1220. Shots: /private/tmp/claude-501/-Users-brandon-memora/4f05facd-6b6f-4f70-af01-c74187e83985/scratchpad/w52-tools/shots/nospeech-pack-en-390.png.
B. page.tsx:3857 draws "Set exam date to get your study plan" only while `!examDate`.
   `saveExamDateHere` (:2580-2630) sets the date and closes the row with no scroll, focus or status.
   The plan section (`#pack-study-plan-title`, :4346-4350) is at the foot of the page: measured 3,255 px
   below at 390x844 on an 8-card pack, scrollY stays 0. Shots: /private/tmp/claude-501/-Users-brandon-memora/4f05facd-6b6f-4f70-af01-c74187e83985/scratchpad/w52-tools/shots/exam-free-en-390-2saved.png.
C. The same row is offered on the sample pack even when a date typed on onboarding sits in
   localStorage (lib/exam-intent.ts); a different date answered there is not the one the first own
   pack gets (app/upload/page.tsx:2281 reads the intent). Session 61 (c).

## Who and cost
A: every student in the Instagram / Facebook / TikTok in-app browser (where the paid traffic lands)
or Firefox sees the headline paid feature as a dead label; they never spend a free reply or meet the
10-reply wall. B: the row promises a plan for a date and then shows nothing; the return hook never starts.

## Fix
A. In the no-recogniser branch render a real `<button type="button">` with the Link's toolbar styling
   (not the muted one) that calls `window.dispatchEvent(new CustomEvent("open-ai-tutor"))`; replace the
   pill text with a new key `pack.tutorTyped` ("Type your questions") in all ten dictionaries (LOCALES
   in lib/i18n/config.ts: en es fr pt de hi zh ja ko si). Remove `pack.tutorNeedsBrowser` from the ten
   only if nothing else reads it. The speech-supported Link is unchanged.
B. When the save came from the top row (:3870, not the plan section's own Save at :4371) and
   succeeded, bring the plan section into view and focus its heading (give the h2 tabIndex={-1}) or
   its Generate button. The section mounts only after `examDate` is set, so do it in an effect keyed
   on a "came from the top row" ref. Any scroll call must be written `behavior: scrollBehavior()`
   (tests/motion-safe-scroll.test.ts). No new "Exam in N days" link, no second new key.
C. In `saveExamDateHere`, when `isSample`, also `saveExamIntent(userId, date)`; on the sample hide the
   top-row ask while `readExamIntent(userId)` holds a date (read in an effect into state, not in render).

## Owned files
app/pack/[id]/page.tsx, the ten lib/i18n/dictionaries/*.ts (one key), new tests/pack-tutor-entry.test.ts
and tests/pack-exam-date.test.ts.

## Reproduce before / measure after
Harness: production build, fake Supabase, kill switch, headless Chrome with its own profile.
A: delete window.SpeechRecognition and webkitSpeechRecognition before page scripts; at 390x844 the
item is a SPAN and a press opens nothing. After: a BUTTON at least 44 px tall whose press opens the
tutor sheet (`[role=dialog]`); with speech present it is still the Link to /voice-tutor?pack=<id>&mode=lecture.
Pill on one line at 320 in ko and si, no sideways scroll.
B: no exam date, press the row, pick a date, Save. Before: scrollY 0, heading top > 3000. After:
heading top inside 0..844 and document.activeElement is the heading or Generate; reduced motion jumps.
The plan section's own Save does not scroll. C: with `stydra-exam-intent::<uid>` set, /pack/<id>?sample=1
shows no "Set exam date" row.

## Tests that must fail on main
Source pins: the no-speech branch is a button dispatching open-ai-tutor and no longer reads
tutorNeedsBrowser; the top-row save reaches a scroll + focus of the plan; the sample's save calls
saveExamIntent. tests/i18n.test.ts green with the new key. Mutate each (shasum backup) and see red.

## Do not change
components/PackEditBar.tsx, lib/edit-bar.ts, tests/pack-edit-phone.test.ts (another item's);
app/ai-tutor-chrome.tsx, app/loading-wrapper.tsx, app/voice-tutor/page.tsx; the editor; /upload's use
of the intent; SESSIONS.md (report the key you added so the integrator can update the count, 1,674 today).

## Rules for every w52 implementer
Work only in your worktree and only in your owned files (the ten dictionaries and new tests excepted). Never push. Iterate with `npx tsc --noEmit` and single test files; a build needs NODE_OPTIONS=--max-old-space-size=3072 (if it dies of memory wait two minutes, retry). Never print secrets or env values. .env.local Supabase is PRODUCTION: in any harness every Supabase request is answered by your fake, and a kill switch fails every non-local request before Chrome starts (installed Chrome, headless, own --user-data-dir, a port from your range). Never call /api/generate or /api/try for real, never load a production page in a browser, never send a mail or push or trigger the cron, no live Anthropic calls, no Lemon Squeezy / Meta / Vercel env / Supabase DDL. Mutation-test with a shasum backup and restore byte-for-byte. Read node_modules/next/dist/docs/ before writing Next code.
