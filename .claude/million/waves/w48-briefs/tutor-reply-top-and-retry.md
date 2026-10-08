# tutor-reply-top-and-retry (M) — a long tutor answer opens at its first line, and a failed turn can be sent again
See _common.md. Owned: app/ai-tutor-chrome.tsx, tests/tutor-reply-top-and-retry.test.ts (new). No new dictionary key
(common.retry "Try again" exists in all ten; en.ts:75). Do NOT edit app/loading-wrapper.tsx, app/voice-tutor/page.tsx
or lib/tutor-history.ts.

## 1. A long answer lands scrolled to its end
app/ai-tutor-chrome.tsx:641-650 `useScrollAnchor` calls scrollIntoView on the bottom sentinel whenever `messages`
changes (sidebar :762, sheet :1012; sentinels ~:878 and ~:1158). /api/chat is not streamed, so the whole reply arrives
at once and the log jumps to its last line. Walk (fake Supabase, canned 30-paragraph reply, sheet on /dashboard):
en 390x844 the reply bubble's top was at y=-978 with the log starting at y=319 (first visible line "Paragraph 24");
ko 320x568 top at y=-1937. Who: every tutor user on any answer taller than the log (about 8 lines at 320x568), which
"Summarize my packs" and "Explain X" produce. The tutor is the metered feature that sells Pro (10 free replies/month).
Fix: when the newest message is an assistant message, bring THAT bubble's top to the top of the log
(`block: "start"`, same scrollBehavior()) instead of the sentinel; keep the bottom scroll for the student's own
message and the thinking dots. A short reply must look exactly as today (the browser cannot scroll past the end).
scrollIntoView must move only the log, never the page behind the sheet (check document scrollTop before/after); the
hidden surface (no client rects) still does nothing.

## 2. A failed turn eats the question
runSendMessageText (:536-615) clears the input and appends the user bubble before the request; on any failure it
appends an assistant bubble with `failed: true` (:556, :594-612) holding only a sentence. Neither list (:849-861 and
the sheet's twin ~:1132) draws any control. Walked with canned 500, 429 rate_burst and an HTML 502: "...Try again in a
moment.", input empty, the only way forward is retyping the question on a phone keyboard.
Fix: under a failed assistant bubble that is the LAST message, draw one `min-h-11` button, t("common.retry"), in both
lists. Pressing it removes that failed pair (the user turn and the failure) and calls the existing send path with the
same text, so the transcript ends question -> answer with one question bubble and the history sent to /api/chat holds
no failure sentence (lib/tutor-history.ts already drops failed turns; do not regress it). No button when the failure
is a quota or plan wall (e.g. `quota_chat_free`, any `quota_*`/`rate_month_*` code): record on the message whether it
is retryable at the point the code is known (:594-595, readApi result) and treat a thrown fetch/deadline as retryable.
Disabled while `loading`; a double press sends once. Voice (`speak`) behaviour unchanged.

## Tests that must fail on main (tests/tutor-reply-top-and-retry.test.ts)
Extract the two decisions as pure functions (which element to anchor for a given last message; whether a failure is
retryable for a given code/throw) and unit-test them; source pins that both lists draw the retry control only for the
last failed message and that the anchor hook is fed the last assistant row. Keep green: every tests/tutor-*.test.ts.
## Measure (harness, 390x844 en and 320x568 ko, sheet and desktop sidebar)
30-paragraph reply: bubble top within ~12 px of the log's top edge, "Paragraph 1" first visible; one-line reply: input
row and reply both visible as today; own bubble and dots still scroll into view on send. 500 then 200: a >=44 px Try
again appears, one press shows the dots within 100 ms, the request body's last user message is the same text, no
duplicate question bubble. `quota_chat_free`: no retry button.
