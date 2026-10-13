# podcast-voice-promise — the Max wall and the recap player stop promising a "premium human-like voice coming soon" that no code exists for

## Problem (main 8725da3e)
- lib/i18n/dictionaries/en.ts:1233 `podcast.wallDesc`: "Turn your study packs into audio recaps you can listen to while walking, commuting, or relaxing.
  Available exclusively on the Max plan — with premium human-like voice coming soon." Drawn at app/podcast/page.tsx:629 directly above the Upgrade to Max button.
- en.ts:1249 `podcast.betaBody`: "Right now recaps use your device's built-in voice. We're rolling out a premium, human-like AI voice soon — it'll only
  get better." Drawn on every player screen (app/podcast/page.tsx:830) after `podcast.betaTitle` ("Voice quality is in beta.").
- The same two sentences are in all ten dictionaries (ko.ts:1002,1018; de.ts:909,928; …).
- The only trace of such a voice is a comment, app/api/podcast/route.ts:149 "Premium human voice (ElevenLabs) is planned". Playback is the browser's
  speechSynthesis. /upgrade's own plan line is already honest (en.ts ~:384 "read aloud by your device's built-in voice"), so the wall contradicts the pricing page.
Who / cost: every free or Pro student who opens the Podcast tile reads an undated promise as part of the reason to pay $39.99, and every Max subscriber
rereads it under a device voice. It is the one selling sentence about this feature that is not true today; on the dearest plan it is a refund reason. It also
carries two em dashes the owner's rule bans.

## Fix (dictionaries only, all ten: en, es, fr, pt, de, hi, zh, ja, ko, si — LOCALES in lib/i18n/config.ts)
- `podcast.wallDesc`: drop the clause, keep the rest as a full sentence: "… Available exclusively on the Max plan." In each locale remove the matching clause
  and repair the punctuation so the sentence ends cleanly (ko: "Max 요금제 전용입니다." not a dangling "전용이며,").
- `podcast.betaBody`: keep only the true half: "Right now recaps use your device's built-in voice." (each locale's first sentence).
- Read `podcast.betaTitle` beside it in each locale: title + body must still read as one honest note. Do not rename or remove any key (Dictionary = typeof en).
- Search each dictionary for any other "human-like / premium voice … soon" promise (landing, upgrade, FAQ, /vs pages) and list what you find in your notes;
  fix those that are the same false promise in the same edit, leave anything that describes what exists.
- Translate by editing the existing sentence, not by rewriting it; keep each locale's register (Session 60: Korean states things at one level).

## Owned files
lib/i18n/dictionaries/{en,es,fr,pt,de,hi,zh,ja,ko,si}.ts (only the podcast lines above and any twin promise you list) · tests/podcast-voice-promise.test.ts (new)
Other items this wave add keys to the dictionaries (badge lines under `dashboard`); keep your diff to the lines you change so the cherry-picks merge.

## Reproduce before / measure after
- Before: `grep -n "coming soon\|rolling out" lib/i18n/dictionaries/en.ts` hits both keys; same idea per locale. After: neither key in any locale mentions a future voice.
- Local build, fake Supabase, free account, /podcast at 320x568 in en, ko, de, si: the wall shows the shortened sentence above the Upgrade button, no overflow,
  button on the first screen as before (measure its top before and after: it may only move up). As a Max account the player's beta note is one sentence.
- `npx tsx --test tests/i18n.test.ts` (parity, placeholders) stays green; tsc 0.

## Tests that must fail on main
tests/podcast-voice-promise.test.ts: for every locale in LOCALES, `podcast.wallDesc` and `podcast.betaBody` contain none of that locale's "soon" words (keep the
list in the test: soon / pronto / bientôt / em breve / bald / जल्द / 即将·很快 / まもなく·近日 / 곧 / ළඟදී — read the actual strings and use the words they use), no em dash,
and betaBody is a single sentence; en pinned exactly. Mutant: restore one locale's clause → red.

## Do not change
app/podcast/page.tsx (another item owns it), the route, prices, the monthly allowance wording, any other key. No component change is needed.
Lean wave: tsc + tests/i18n.test.ts + your test + eslint on touched files. Hard rules: fake Supabase only, kill switch on, never push.
