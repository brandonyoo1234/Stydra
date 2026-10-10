# invite-og-card — an invite link's preview image names the pack, and a one-word title stays inside the card

You are the only w52 owner of both opengraph-image files.

## Problem (verified on main dd54b93a)
A. app/invite/[token]/ holds InviteView.tsx, first-paint.ts, invite-counts.ts, join-intent.ts,
   layout.tsx, page.tsx: no opengraph-image. curl of a local /invite/<valid>: og:title is
   `Join “<pack>” — 12 flashcards` but og:image is the root /opengraph-image ("Stop re-reading. Start
   remembering."). /share/[share_id] has its own per-pack card. Metadata is in
   app/invite/[token]/layout.tsx:67+ (generateMetadata resolves the pack name and count for a valid
   token; genericMeta at :58 for a bad one).
B. app/share/[share_id]/opengraph-image.tsx:126: the headline div
   `{ color: TEXT, fontSize: 68, fontWeight: 800, lineHeight: 1.08, letterSpacing: -2 }` has no
   word-break, and `clampToWidth(headline, HEADLINE_COLUMNS)` (:81) bounds total columns, not the
   longest unbreakable run. A filename title with underscores and no spaces renders as one line that
   leaves the 1200 px canvas, cut mid-letter. Shots: /private/tmp/claude-501/-Users-brandon-memora/4f05facd-6b6f-4f70-af01-c74187e83985/scratchpad/w52-share/shots/og-shword.png (broken),
   og-shlong.png (normal words wrap to four lines with an ellipsis), og-shen.png, og-root.png.

## Who and cost
The friend reading a link preview in chat before deciding to tap. Packs made from an uploaded file
often keep a filename title; every classmate invite unfurls as a marketing banner.

## Fix
- Lift the share card's JSX into one shared function (e.g. lib/og-pack-card.tsx) taking
  `{ eyebrow, headline, meta }`; both image routes call it. Add `wordBreak: "break-all"` (or
  `"break-word"` if satori draws normal titles identically with it — compare renders) to the headline so
  an unbreakable run wraps inside the column; the clamp still bounds it at four lines.
- New app/invite/[token]/opengraph-image.tsx: resolve the invite the way layout.tsx does (reuse its
  reader; export it from where it lives rather than copying), eyebrow "Study group invite", the pack
  name under the same `packName` / `needsScriptFallback` / `clampToWidth` rules, the count in the meta
  line. A refused, expired or unknown token draws the generic variant and names no pack. Same size,
  alt, contentType and runtime exports as the share route. Read node_modules/next/dist/docs/ on
  opengraph-image file conventions for this Next version first (AGENTS.md).
- Next attaches the route's image itself; make sure `shareMeta` in layout.tsx does not pin `images` to
  the root card (touch layout.tsx only for that).

## Owned files
app/invite/[token]/opengraph-image.tsx (new), app/share/[share_id]/opengraph-image.tsx,
app/invite/[token]/layout.tsx, lib/og-pack-card.tsx (new), new tests/invite-og-card.test.ts

## Reproduce before / measure after
Local production build with a fake PostgREST and the kill switch; curl only.
- Before: /invite/<valid> og:image is /opengraph-image; /share/<id>/opengraph-image for a 100-char
  no-space title leaves the right edge.
- After: og:image is /invite/<token>/opengraph-image, 200 image/png, naming pack and count;
  /invite/nope's image is the generic card; the one-word title wraps within the padding on at most four
  lines; a short title, a long normal title and a Korean-title fallback on /share are pixel-identical
  to before (compare PNG hashes; if break-all changes a normal title's wrap, use the other value).
  Save the PNGs to your scratch directory and look at them. Build still 87/87 static pages or state the new count.

## Tests that must fail on main
The invite image route exists and reads the token; both routes draw through the shared card; the
headline style carries a word-break; a dead token's card contains no pack name (call the route
handler with a stub fetch if the share route's existing OG test does so — grep tests/ for
"opengraph-image" and follow it; tests/og-url.test.ts must stay green).

## Do not change
InviteView.tsx and page.tsx (another item owns InviteView), the og:title / description text, robots,
the invite's HTTP 200 for a dead token, the root /opengraph-image.

## Rules for every w52 implementer
Work only in your worktree and only in your owned files (the ten dictionaries and new tests excepted). Never push. Iterate with `npx tsc --noEmit` and single test files; a build needs NODE_OPTIONS=--max-old-space-size=3072 (if it dies of memory wait two minutes, retry). Never print secrets or env values. .env.local Supabase is PRODUCTION: in any harness every Supabase request is answered by your fake, and a kill switch fails every non-local request before Chrome starts (installed Chrome, headless, own --user-data-dir, a port from your range). Never call /api/generate or /api/try for real, never load a production page in a browser, never send a mail or push or trigger the cron, no live Anthropic calls, no Lemon Squeezy / Meta / Vercel env / Supabase DDL. Mutation-test with a shasum backup and restore byte-for-byte. Read node_modules/next/dist/docs/ before writing Next code.
