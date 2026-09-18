# L: Public pack library and sitemap

Goal: turn a small, curated set of shared packs into indexable, server-rendered pages listed in the sitemap, and later let owners opt a pack in. Everything else stays noindex.

Findings: growth#1 (MILLION-PLAN.md:517), market#10 (:523). Depends on W1-F growth#0/market#3 (cards visible to anon and rendered server-side) and growth#16 (`notFound`).

## Schema verdict
- Partly code-only. The curated half needs no migration: the owner makes share links through the normal UI (`packs.share_id` exists, generateShareLink at app/pack/[id]/page.tsx ~1662), and the ids go into a code constant.
- The per-pack opt-in (market#10) needs a new column, `packs.is_public`. The code probes for it and hides the checkbox while it is absent.
- No env vars and no new policy: the share page already reads with the service role (lib/shared-pack.ts), and the owner's UPDATE on packs is already allowed under RLS (pack page :1635).

## Files and design

1. lib/public-library.ts (new).
   - `CURATED: readonly { shareId: string; updated: "YYYY-MM-DD" }[] = []`. It is empty until the owner seeds packs, so shipping it changes nothing.
   - `isCurated(shareId)`.
   - `readPublicFlag(admin, shareId): Promise<boolean>`:
     - Query: `admin.from("packs").select("is_public").eq("share_id", shareId).limit(1)`.
     - On MISSING_COLUMN (42703/PGRST204; export the set from lib/pack-counts.ts:88), memoise "absent" and return false. Other errors also return false.
     - Keep this as a separate probe. Never add `is_public` to `readSharedPack`'s select, or every share page would break before the paste.
   - `listedPacks(admin | null): Promise<{shareId, updated}[]>` returns the curated list plus, when the column exists, `select("share_id, created_at").eq("is_public", true).not("share_id", "is", null).limit(5000)`. `updated` is `dayKey(created_at)` because there is no updated_at on packs. When admin is null or any error occurs, it returns the curated list only.
   - `MIN_LISTED_CARDS = 8`: thin packs never get `index: true`. This follows SEO-PLAN's no-content-mill rule.

2. app/share/[share_id]/page.tsx `generateMetadata` (:19-).
   - In the "ok" branch, compute `listed = pack.cardCount >= MIN_LISTED_CARDS && (isCurated(share_id) || await readPublicFlag(admin, share_id))`.
   - Set `robots: listed ? { index: true, follow: true } : { index: false, follow: true }`. The literal `index: false, follow: true` must remain in the file, because tests/crawl-contract.test.ts:92 regex-reads it; the missing and unavailable branches keep it.
   - Title and description become `${title}: ${count} flashcards` and the first 2-3 questions joined (at most 155 characters), so a search snippet shows real content.
   - Add JSON-LD only if SEO-PLAN already uses it elsewhere; otherwise skip.
   - The page body is W1-F's server-rendered card list; L adds nothing to it. The /try CTA also comes from W1-F growth#2.

3. app/sitemap.ts (currently sync, :18-25).
   - Change it to `export default async function sitemap()`. Keep the `PUBLIC_PAGES.map(page => ({ ..., lastModified: page.updated, ... }))` block byte-identical, because tests/sitemap.test.ts:77 regex-matches `lastModified: page.updated,`.
   - Append `(await listedPacks(adminClient("sitemap"))).map(p => ({ url: canonicalUrl(\`/share/${encodeURIComponent(p.shareId)}\`), lastModified: p.updated, changeFrequency: "monthly", priority: 0.5 }))`.
   - Do not call `new Date(` or `Date.now(`; tests/sitemap.test.ts:66 forbids both in this file.
   - Next 16: sitemap.ts is a cached route handler by default (node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/01-metadata/sitemap.md:44). Add `export const revalidate = 86400` so opt-ins appear without a deploy, and confirm in docs/01-app/02-guides/caching-without-cache-components that this segment config is honoured.
   - If the build has no service key, the result is curated only.

4. Opt-in checkbox on the pack page. app/pack/[id]/page.tsx share panel (`{shareUrl && !editMode && (` at ~:2337).
   - Probe with a separate effect after the pack loads: `supabase.from("packs").select("is_public").eq("id", id).maybeSingle()`. 42703 or any error sets `publicAvailable=false`, which hides the control. Do NOT add the column to the main select at :1169.
   - The control is a checkbox "List publicly on Stydra" plus the hint "Anyone can find this pack on Google. Your name isn't shown."
   - On change: `.update({ is_public: checked }).eq("id", id)`. On error, revert the box and show the existing save-failed copy.
   - Only shown when `share_id` exists. New keys `pack.listPublicly` and `pack.listPubliclyHint` in all 10 locales.
   - Unsharing or deleting needs no extra work: the sitemap query filters `share_id not null`, and a deleted row is gone.

5. Optional, recommended once CURATED has 10 or more entries: an app/library/page.tsx static index of curated packs (title, card count, link), for internal linking. It must be added to lib/public-pages.ts PUBLIC_PAGES with a hand-set `updated` date, or tests/crawl-contract.test.ts:151 fails.

## Owner paste (optional; enables opt-in only; idempotent)
```sql
alter table public.packs add column if not exists is_public boolean not null default false;
create index if not exists packs_is_public_share_id_idx on public.packs (share_id) where is_public;
notify pgrst, 'reload schema';
```

Detection: 42703 on the probe selects. Without the paste, the checkbox is hidden and the sitemap lists curated packs only.

Owner content work (not code): create 20-30 hand-reviewed packs (one per AP/GCSE/MCAT unit, from his own notes or CC-BY OpenStax with credit in the title or guide), press Share on each, and paste the share ids into `CURATED`. Then run `npm run indexnow` after the deploy (SEO memory).

## Tests to add
- tests/public-library.test.ts:
  - curated with 8+ cards gives index:true; curated with 7 cards stays noindex
  - non-curated with the column absent stays noindex, and the probe memoises (one request only)
  - `is_public` true gives index:true
  - `listedPacks` with admin null returns curated only; a PostgREST error returns curated only
  - `lastModified` is a plain YYYY-MM-DD
- tests/sitemap.test.ts: add "sitemap resolves with no service key" (call the default export and await it); every pack entry is under `/share/` with an encoded id; no duplicates with PUBLIC_PAGES.
- tests/crawl-contract.test.ts: should still pass unchanged. If `followsFrom` stops finding the literal, keep it in the non-listed branch.
- Source guard: `readSharedPack`'s select string does not contain `is_public`, and the pack page's :1169 select does not either.

## Wave 1 conflict risk
- app/share/[share_id]/page.tsx and SharePackView.tsx: W1-F rewrites both (server-side read, notFound, CTA). High conflict, so L must start after F merges.
- lib/shared-pack.ts: W1-F growth#11 widens the select. L does not touch that select.
- app/pack/[id]/page.tsx share panel: W1-C2 growth#3 (navigator.share on the header Share button, a share card) and W1-F growth#12 (`share_created` event in generateShareLink). Low to medium risk; L adds a block inside the panel.
- app/sitemap.ts, lib/public-pages.ts: no W1 owner.

## Effort
M (S for the curated-only half).

## Revenue impact
2. It is the only compounding free acquisition channel, but 20-30 pages on a young domain take months to rank, and W1-F already captures the share-link value in the short term.
