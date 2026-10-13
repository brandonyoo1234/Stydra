# share-id-bound — a share link cannot be killed by copying its id onto another pack

## Problem (verified on main 741cda6f)
- lib/share-link.ts:74-91 `writeShareId` is a browser-side
  `packs.update({ share_id }).eq("id").eq("user_id", owner)`; the value is whatever
  the client sends (minted in the browser, app/pack/[id]/page.tsx:3405). An owner can
  write any string to their own row with their own token.
- No unique index on packs.share_id in the repo (`grep -rn share_id db/` is empty).
- lib/shared-pack.ts:103-113 reads `.eq("share_id", id).limit(2)` and returns MISSING
  when `data.length !== 1`. The comment at :80-84 assumes a collision "shouldn't
  happen" because ids are random; a share id is public by design (it is the link).
  Same check hides the opens count (:218-231); `countShareOpen` (:269-272) updates
  every row with that share_id.
So student B opens A's link, writes that id onto a pack of their own, and A's page,
API and preview card answer 404 for everyone while A's pack page still says the link
is live. Griefing, not a leak: the reader refuses rather than picks.

## Who and cost
Shared packs are the one free acquisition loop. One hostile account can dead-link
every share link it has seen, silently. Small today; it lands exactly when a creator's
link starts sending traffic.

## Fix (no DDL, no secret)
- lib/share-link.ts: `newShareId(packId: number)` mints `<packId>-<12 random chars>`
  (decimal id, a hyphen, the same alphabet, same crypto source). Export a parser, e.g.
  `boundPackId(shareId): number | null`, strict: `/^([1-9]\d{0,15})-[0-9a-hjkmnp-tv-z]{12}$/`.
  Legacy ids (12 chars of the alphabet, or older base-36) contain no hyphen and parse as null.
- lib/shared-pack.ts: when the id parses, add `.eq("id", packId)` to the pack read,
  the opens read and the opens update. A copy on another pack can then never match and
  cannot crowd the true row out; the result is one row or none. Legacy ids keep today's
  query and today's `length !== 1` rule. Fix the comment at :80-84.
- app/pack/[id]/page.tsx: pass `pack.id` at the one call (:3405). Nothing else there.
- Total length stays far under the reader's 64-char bound.

## Owned files
lib/share-link.ts, lib/shared-pack.ts, app/pack/[id]/page.tsx,
tests/share-id-bound.test.ts (new), and the minimum edits the new signature and shape
force in tests/share-revoke.test.ts (:148-190, the "twelve characters" shape and the
`newShareId` calls), tests/link-segment-round-trip.test.ts (:101) and, only if they
fail, tests/shared-pack.test.ts and tests/share-open-count.test.ts.

## Reproduce before / measure after
- tsx, fake client, no network: `readSharedPack("probe", id, fake([rowA, rowB]))` with
  both rows carrying A's id. Before (legacy id): `missing`. After, with an id minted
  for A: the fake receives the `id` filter and the answer is `ok` with A's pack; the
  same id asked of a store holding only B's row: `missing`.
- A legacy single row: `ok`, query unchanged. Legacy two rows: `missing`, as today.
- Browser, local production build, faked Supabase, kill switch: on a pack page press
  Share; the URL is `/share/<id>-<12>`; open it signed out: the pack draws, the
  preview image route answers 200, copying the link and the invite/QR paths still work.
  Stop sharing still kills it.

## Tests that must fail on main
tests/share-id-bound.test.ts:
- a minted id starts with the pack's own id and a hyphen, and parses back to it;
- hostile shapes parse as null: `0-...`, `-...`, `12-short`, `1e3-...`, a 17-digit id,
  uppercase, a legacy 12-char id, an id with a second hyphen;
- bound id + two rows in the store: `ok`, A's pack, and the query carried `id = A`;
- bound id on the wrong pack only: `missing`;
- readShareOpens and countShareOpen carry the same filter (the update touches one row);
- legacy behaviour unchanged (one row ok, two rows missing).
- Mutations (shasum backup, byte-for-byte restore): drop the `.eq("id", ...)` from the
  read; loosen the parser to accept any prefix. Each must redden.

## Do not change
- `writeShareId` and stop-sharing; the crypto source and alphabet of the random part.
- Existing links: every id already in the database keeps resolving exactly as today.
- /api/share, the share page and the OG route call readSharedPack unchanged.
- No Supabase DDL. Put in your report, for the owner: legacy links stay collidable
  until a unique index on packs.share_id exists (owner DDL), and the share URL now
  shows the pack's numeric id.
