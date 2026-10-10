# invite-dead-door — a dead or expired invite offers a signed-out student the free generator, not only the homepage

## Problem (verified on main dd54b93a)
app/invite/[token]/InviteView.tsx:513-517: the refused / expired branch ends in one link,
`<Link href={backToAppHref(signedIn)}>` reading `common.backHome` ("Back to home", href "/") for a
signed-out visitor. Audit, signed out, 390x844: /invite/nope (ko) shows two lines and that one
control; /invite/<expired> (en) the same. The share page hands the same kind of visitor the
no-account generator: `SIGNED_OUT_CTA = "/try?utm_source=share&utm_medium=pack"` with the key
`share.ctaButton` (app/share/[share_id]/SharePackView.tsx:77, :908), translated in all ten locales
and present at first paint through `fpText`.
Shots: /private/tmp/claude-501/-Users-brandon-memora/4f05facd-6b6f-4f70-af01-c74187e83985/scratchpad/w52-share/shots/inv-dead-ko-390.png, inv-exp-en-390.png, so-dead-ko-390.png.

## Who and cost
A classmate who taps an invite after it expired or was revoked: someone who arrived wanting to
study, sent one step further away from the product than the share page sends them. Small volume.

## Fix (this file only, no new dictionary key)
In the dead / expired branch, for a signed-out visitor, add a primary link above Back to home:
href `/try?utm_source=share&utm_medium=invite_dead`, the existing share key for "Make my own pack —
free" (confirm which key the share page's closing button reads and reuse it), with its `fpText`
attribute so it is in the reader's language at first paint (check app/invite/[token]/first-paint.ts
lists the key; if the first-paint table for /invite is in that file and needs the key added, that
file is yours too). Back to home becomes the ghost secondary. When `failure.retryable` there is
already a retry above: keep the order retry, make my own, back home, with one bright button only.
Signed in: unchanged (only Go to dashboard). Carry `?lang=` the way the page's other links do.

## Owned files
app/invite/[token]/InviteView.tsx, app/invite/[token]/first-paint.ts (only if the key must be
listed), new tests/invite-dead-door.test.ts

## Reproduce before / measure after
Harness: production build, fake Supabase, kill switch, headless Chrome own profile, signed out.
/invite/nope and an expired token at 390x844 and 320x568, en and ko (and si at 320).
- Before: one control. After: two (three with a retry), the first to /try with the utm tag, each at
  least 44 px tall, no sideways scroll at 320, Korean text at first paint with ?lang=ko (read the
  served HTML with curl as well: the link and its text are in it). A signed-in visitor sees only Go
  to dashboard. A valid invite is unchanged.

## Tests that must fail on main
Source test: the dead branch renders a link to /try tagged invite_dead for `!signedIn`, with fpText,
and only one btn-glow in each state. Mutation (shasum backup): remove the link -> red; show it to a
signed-in visitor -> red. Run the tests that read InviteView.tsx (grep tests/ for "InviteView") and
tests/i18n.test.ts.

## Do not change
app/invite/[token]/layout.tsx, page.tsx and any opengraph-image file (another item's); the dead
invite's HTTP 200 (page.tsx:34 says why); the join flow; any dictionary.

## Rules for every w52 implementer
Work only in your worktree and only in your owned files (the ten dictionaries and new tests excepted). Never push. Iterate with `npx tsc --noEmit` and single test files; a build needs NODE_OPTIONS=--max-old-space-size=3072 (if it dies of memory wait two minutes, retry). Never print secrets or env values. .env.local Supabase is PRODUCTION: in any harness every Supabase request is answered by your fake, and a kill switch fails every non-local request before Chrome starts (installed Chrome, headless, own --user-data-dir, a port from your range). Never call /api/generate or /api/try for real, never load a production page in a browser, never send a mail or push or trigger the cron, no live Anthropic calls, no Lemon Squeezy / Meta / Vercel env / Supabase DDL. Mutation-test with a shasum backup and restore byte-for-byte. Read node_modules/next/dist/docs/ before writing Next code.
