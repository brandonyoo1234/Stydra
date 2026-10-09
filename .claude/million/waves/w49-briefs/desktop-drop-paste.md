# desktop-drop-paste — a file dropped anywhere but the small box on /upload opens in the tab and loses the page; /solve takes no pasted screenshot

## Problem (verified in source)
- app/upload/page.tsx: the only drop handler is on the file label (:2808-2809); acceptFiles is at :1368. A PDF or image dropped on the Notes tab, the topic field, or anywhere else on the page is handled by the browser: it navigates the tab to the file and the draft is gone. Laptop students drag lecture PDFs from Finder/Downloads.
- app/solve/page.tsx: drop only on the picker (:654-655); no paste listener anywhere on the page. The laptop way to ask about a problem is a screenshot (Cmd-Shift-4 / Win-Shift-S) then paste.

## Who / cost
Every laptop visitor making a first own pack from a file (the step the funnel is stuck on) and every laptop student on /solve. A missed drop replaces the app with a PDF viewer.

## Fix
- /upload: window-level dragover + drop listeners in an effect, acting only when event.dataTransfer.types includes "Files": preventDefault on both (so the tab never navigates), and on drop switch to the photo/file tab and hand the files to the same acceptFiles the label uses (same type/size checks and messages). Ignore while a generate is running or a modal owns the screen. A drop on the label must be handled once, not twice. Optional: a light whole-page "Drop to add" outline while a file is dragged over, only if it adds no layout shift and an existing string covers it; otherwise no visual.
- /solve: the same window drop for an image file, plus a window paste listener: when clipboardData holds an image file, feed it to the same function the file input's onChange calls. Pasted text into the question box is untouched (only act when there is a file item and do not preventDefault otherwise).
- Text drags, text pastes and drags inside the page (no "Files" type) behave exactly as today. No request to /api/* until the student presses the button, as today.
- Put the "is this a file drag / which file to take from a paste" decisions in a small pure module (lib/file-drop.ts) so they can be unit-tested.

## Owned files
app/upload/page.tsx, app/solve/page.tsx, lib/file-drop.ts (new), tests/file-drop.test.ts (new). No dictionary change expected; if you need a string, reuse one.

## Before / after (harness: fake Supabase, /api/generate, /api/try, /api/solve, /api/vision intercepted in-page and never reached; installed Chrome 1280x720)
Synthesize with CDP Input.dispatchDragEvent (or a DataTransfer built in page) and a ClipboardEvent carrying a File:
- /upload on the Notes tab, drop a small PNG on the page heading: before, default not prevented (dispatchEvent returns true / tab would navigate); after, the file tab is selected and the file is listed, location unchanged, draft text in the notes box still there.
- drop on the label: the file appears once.
- drag selected text into the notes box: still inserts text.
- /solve: paste an image -> the preview shows; paste text into the question field -> text lands, no preview; drop an image on the page body -> preview.
- An oversized or wrong-type file gives the existing message, not a navigation.
- 0 requests to the intercepted routes during all of it.

## Tests that must fail on main
file-drop: types ["Files"] -> true, ["text/plain"] -> false, empty -> false; first image file picked from a clipboard item list, none when only text. Source-tied checks: both pages register a window drop listener that calls preventDefault under the Files check and remove it on unmount; /solve registers paste. Mutant: drop the Files check (text drags get swallowed) -> red.
Run tests/upload-*.test.ts and tests/solve-*.test.ts.

## Do not
- Edit any source file outside "Owned files" (the ten dictionaries are shared: add keys beside your namespace, never at the end of the file, and touch no other line).
- Print secrets, hit production, call a model, trigger the cron, send mail or push, or push to git. Harness = next start against your fake Supabase with the kill switch, headless installed Chrome with its own --user-data-dir.
- Mutation-test with a shasum backup, restore byte-for-byte. Gate before done: tsc 0, eslint silent, build 87/87 (NODE_OPTIONS=--max-old-space-size=3072), STYDRA_GATE=1 npm test.
- If you add dictionary leaves: all ten locales, and move the key count in HANDOFF-CONVERSION.md (main says 1,651; tests/docs.test.ts checks it) by exactly your number; report "leaves added: N" so the integrator can sum.
