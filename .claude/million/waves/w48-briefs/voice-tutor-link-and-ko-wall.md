# voice-tutor-link-and-ko-wall (S) — "Open the text AI tutor" opens it in place; the Korean paywall title loses "은(는)"
See _common.md. Owned: app/voice-tutor/page.tsx, lib/i18n/dictionaries/ko.ts line 1146 only (paywall.isFeature or
whatever section holds `isFeature`), tests/voice-tutor-opens-tutor.test.ts (new). No new key, so no HANDOFF change.
Do NOT edit app/ai-tutor-chrome.tsx or app/loading-wrapper.tsx (another item owns the tutor).

## 1. The link that promises the text tutor lands on Home with the tutor closed
app/voice-tutor/page.tsx:1207-1211, in the no-speech panel: `<Link href="/">{t("voiceTutor.openTextTutor")}</Link>`
after "the text AI tutor works here". On a phone the typed tutor opens only on the window event `open-ai-tutor`
(app/ai-tutor-chrome.tsx:668, listener app/loading-wrapper.tsx:698); its only dispatcher is the home row at
app/signed-in-home.tsx:1492. Walk with SpeechRecognition removed (ko 390x844, free): the link navigates to `/`, the
sheet stays closed, and the "AI tutor" row sits at page y=1676 of 2681 (viewport 844); a free account's bottom nav has
no Tutor tab. Who: everyone opening Voice Tutor where there is no speech recognition: Instagram/TikTok/Facebook
webviews on iOS, Firefox (18 of 27 early paid visitors were in-app). The page's one promise is broken right after the
product already said no once.
Fix: replace the Link with a `<button type="button">` carrying the same classes (plus what a button needs to look
like the link: no background, inline, the `tap` hit box kept) whose onClick does
`window.dispatchEvent(new CustomEvent("open-ai-tutor"))`. First confirm in the harness that the tutor chrome IS mounted
on /voice-tutor for free and paid accounts at phone width and that the event opens the sheet there; if it is not
mounted on this route for some account or width, keep a working fallback for that case (navigate as today) and say so.
On desktop width the sidebar tutor is already visible; the press must be harmless (or expand a collapsed sidebar if
the same event does that). No copy change.

## 2. Korean paywall headline
lib/i18n/dictionaries/ko.ts:1146 `isFeature: "{feature}은(는) {plan} 전용 기능입니다"` renders "심층 해설은(는) Pro 전용
기능입니다" on the free walls of /deepdive and /podcast (walked at ko 320x568): template text on the line that sells
the plan. Reword so no particle depends on the feature name's final consonant, e.g. "{plan} 전용 기능: {feature}".
Same two placeholders. Find every caller of `isFeature` first and check the sentence reads right for each feature
name it is given. Touch no other ko line.

## Tests that must fail on main (tests/voice-tutor-opens-tutor.test.ts)
Source pins: the no-speech panel's control is a button that dispatches `open-ai-tutor` and no longer links to "/";
ko isFeature holds both placeholders and none of "은(는)", "이(가)", "을(를)". Keep green: tests/voice*, tutor-*, i18n.
## Measure (harness; init script deletes window.SpeechRecognition and webkitSpeechRecognition)
/voice-tutor signed in, free and pro, 390x844 and 320x568, en and ko. Before: location becomes `/`, sheet off screen.
After: pathname stays /voice-tutor, the `[role=dialog]` sheet is on screen within ~300 ms and a typed message reaches
the canned /api/chat. /deepdive and /podcast as a free ko account at 320x568: title has no "(는)", scrollWidth 320.
