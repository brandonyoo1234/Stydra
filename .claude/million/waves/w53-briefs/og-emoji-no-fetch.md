# og-emoji-no-fetch (S) — an emoji in a pack title must not make the share/invite card depend on jsdelivr

Main: d75ac8f3.

## Problem and evidence
lib/og-script.ts:36-37 `DRAWABLE` allows `\p{Script=Common}`, which includes emoji, so app/invite/[token]/opengraph-image.tsx:51-53
and app/share/[share_id]/opengraph-image.tsx:61-62 pass a title with an emoji to `ImageResponse`. next/og then fetches
`https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/svg/<code>.svg`
(node_modules/next/dist/compiled/@vercel/og/index.node.js:21221), awaited outside its try block (:21365-21368). The audit
rendered "Biology 🧬 finals" with fetch stubbed: fetch rejects → the render throws, no image; fetch never answers → the
render never finishes; 404 (any emoji newer than Twemoji 14.0.2, Unicode 15+) → a PNG reading "Biology      finals"
with a gap. A title with no emoji makes zero outbound calls. lib/og-card.tsx:44-50 states the rule this breaks: no
network fetch on the OG route. Session 62 (b) and (d) 4 carry it.
Who: anyone sharing or inviting with an emoji in the pack title (students rename packs with them). Cost: the classmate's
chat shows a link with no picture, or a title with a hole; the invite link is the one loop that turns one account into two.

## Fix
- lib/og-script.ts: `withoutEmoji(text)` — strip `\p{Extended_Pictographic}`, regional indicators (U+1F1E6–1F1FF),
  U+FE0F, U+200D, skin-tone modifiers (U+1F3FB–1F3FF), tag characters (U+E0020–E007F) and the keycap mark U+20E3;
  collapse the spaces left behind and trim. Plain digits, `#`, `*`, ©/® as text and ordinary punctuation must survive
  ("Chapter 3 #2" stays whole; a keycap "3️⃣" becomes "3").
- Both opengraph-image routes draw `withoutEmoji(name)` and fall back to their existing headline ("Join this study pack"
  / `PACK_CARD_PITCH`) when nothing is left. Apply before `needsScriptFallback` and `clampToWidth`.
- The page's own title/og:title beside the image keeps the emoji (the phone's font draws it). Change nothing else on the card.

## Owned files
lib/og-script.ts, app/invite/[token]/opengraph-image.tsx, app/share/[share_id]/opengraph-image.tsx,
tests/invite-og-card.test.ts, tests/share-og-script.test.ts.

## Tests that must fail on main
- Unit: `withoutEmoji` on a ZWJ family, a flag, a keycap, a skin-toned hand, a Unicode 15 emoji and "Biology 🧬 finals"
  returns the plain words with single spaces; an all-emoji title returns ""; "Chapter 3 #2", Korean, Japanese and
  accented Latin come back unchanged.
- Render: with `globalThis.fetch` replaced by a stub that records and throws on any http(s) URL, render each route's
  card for an emoji title (through the same builders the existing tests use). Main: rejects or records a jsdelivr call.
  After: a PNG and zero recorded calls. Restore fetch in a `finally`. All-emoji title → the fallback headline.
- Mutation: remove the call in one route → that route's test red.

## Measure after
`npx tsc --noEmit`, the two test files, and look at one rendered PNG for "Biology 🧬 finals" (reads "Biology finals",
no gap) and one for a 100-character title (still three lines with an ellipsis, as w52 left it).

## Do not
Bundle an emoji font or allow the fetch. Change `DRAWABLE`'s script list, lib/og-card.tsx, the count line or the page
metadata. No request to production; no dictionary changes.

## Rules for every w53 item
.env.local Supabase is PRODUCTION: any harness answers every Supabase request from a fake, with a kill switch failing every non-local request before Chrome starts. No production writes, no /api/generate or /api/try through a server, no production page in a browser, no cron/push/email, no Lemon Squeezy/Meta/Vercel env/DDL, no live Anthropic calls, never print secrets, never push. Mutation-test with a shasum backup and restore byte-for-byte.
Machine: up to sixteen siblings build at once. Iterate with `npx tsc --noEmit` and `npx tsx --test tests/<name>.test.ts`; build with `NODE_OPTIONS=--max-old-space-size=3072`, retry after two minutes if it dies of memory; headless installed Chrome with its own --user-data-dir and a debugging port from your range.
