# youtube-live-links — the Share link of a recorded livestream is accepted

## Problem (verified)
app/api/extract-youtube/route.ts:38 `url.match(/(?:v=|\/embed\/|\/shorts\/|youtu\.be\/)([a-zA-Z0-9_-]{11})/)` returns null for `https://www.youtube.com/live/<id>?si=…`, the URL YouTube's Share button gives for every livestream replay. The student is answered "That doesn't look like a YouTube link. Copy the URL straight from … the Share button" — for the link the message tells them to copy. `extractVideoId` is a private function in the route, so no test covers URL forms.

## Who / cost
Recorded lectures are very often livestream replays, and "turn a YouTube lecture into flashcards" is an advertised entry. Each refusal is a first pack not made.

## Fix
- Move the parser to a new pure lib/youtube-id.ts (`youtubeVideoId(url: string): string | null`) and import it in the route; behaviour for every form that works today is unchanged.
- Accept `/live/<id>` as well as `watch?v=`, `youtu.be/`, `/embed/`, `/shorts`, `/v/`, on www., m. and music.youtube.com and youtube-nocookie.com, with any trailing `?si=`, `&t=`, `&list=` or `#`. Leading/trailing whitespace and a missing scheme ("youtube.com/live/…") are fine.
- Keep it a parser, not a host allow-list rewrite: do not start refusing inputs main accepts (pin main's accepted set first, then extend).
- Check whether app/upload/page.tsx validates the URL itself before posting (grep showed only the POST at ~:1754; if there is a client-side pattern, report it — that file is not yours).

## Owned files
lib/youtube-id.ts (new) · app/api/extract-youtube/route.ts (the import and the removed function only) · tests/youtube-url-forms.test.ts (new).

## Tests that must fail on main
tests/youtube-url-forms.test.ts: a table of forms each expecting the 11-character id — watch?v=, watch?feature=x&v=, youtu.be/<id>?si=, /shorts/<id>, /embed/<id>, /live/<id>?si=abc, m.youtube.com/watch?v=, music.youtube.com/watch?v=, no scheme, surrounding spaces; and expecting null — "https://example.com/watch", "", "youtube.com/live/short", a channel URL "youtube.com/@name/live". The /live/ row fails on main (the helper is new, so first show the route's regex returning null for it in the test's comment or via a source-extracted regex). A source pin that the route imports the helper and holds no second id regex. Existing tests/youtube-failed-import-is-still-counted.test.ts must stay green untouched.
Mutant: drop `live` from the pattern → red.

## Measure after
Test output only. Do not call Supadata or YouTube; the route's fetches are not exercised.

## Do not change
The metering (minute/month counting, void/refund), providers, error codes and copy, the notes-box "paste a link" hint (dropped this wave: it needs app/upload/page.tsx).

## Rules (binding)
- Own only the files listed. Dictionaries and shared test files are touched only as this brief says. Do not push; commit in your worktree.
- Iterate with `npx tsc --noEmit`, `npx eslint` on your files (baseline is silence) and single test files (`npx tsx --test tests/<name>.test.ts`). No full suite, no build unless a harness walk needs one (NODE_OPTIONS=--max-old-space-size=3072).
- Write the failing test first and show it red on main. Mutation-test with a shasum backup, restore byte-for-byte.
- .env.local Supabase is PRODUCTION: any harness answers every Supabase request from a fake, with a kill switch on all non-local requests before Chrome starts. Never call /api/generate or /api/try for real, never load production in a browser, no mail, push, cron, Lemon Squeezy, Meta, Vercel env, DDL or live Anthropic call. Never print secrets.
- Read node_modules/next/dist/docs before using a Next API you have not used in this repo (AGENTS.md).
