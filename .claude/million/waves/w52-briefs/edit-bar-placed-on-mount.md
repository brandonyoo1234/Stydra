# edit-bar-placed-on-mount — a test that fails when the pack editor's bar is not placed above the phone tab bar

## Problem (verified on main dd54b93a)
components/PackEditBar.tsx: a layout effect defines `place()` (sets `below`, the height of the phone
tab bar / bottom reserve, used as the sticky bar's `bottom`), calls it once (:55 `place();`), then
listens for resize, visualViewport resize, focusin and body style mutations. The w51 review and the
w52 audit both deleted that first `place();` and ran tests/pack-edit-phone.test.ts +
tests/motion-safe-scroll.test.ts: 16 pass / 0 fail, while Save then sits behind the tab bar until a
resize. Session 61 (d)4 and (d)5 ask for this test. The integrator's scroll repair (9d28fee3, :44-52:
root scroll-behavior pinned to auto around a plain scrollBy) was reviewed by the w52 audit and is sound.

## Who and cost
Nobody today. It is the guard on w51's phone editor: the mutant ships green and hides Save and
Cancel on every phone, which is the only way to keep an edit.

## Fix
Move the body of the layout effect into a function in lib/edit-bar.ts, e.g.
`watchEditBar(env): () => void`, that takes its window / document / visualViewport / MutationObserver
and `setBelow` (and the bar element getter) as arguments, places once before returning, wires the
listeners and returns the cleanup. PackEditBar's effect becomes a call to it. Behaviour byte-for-byte
the same, including the scroll repair: no `behavior` key in the scrollBy call, root scrollBehavior
set to "auto" and restored synchronously.

## Owned files
components/PackEditBar.tsx, lib/edit-bar.ts, tests/pack-edit-phone.test.ts

## Tests that must fail on the mutant (they pass on main: this item adds a guard)
With fakes for window / document: `setBelow` has been called with the nav's height before any event
fires; a resize re-places; a body style mutation re-places; focusin on a covered field scrolls by the
covered amount with root scrollBehavior "auto" during the call and restored after; cleanup removes
every listener and disconnects the observer.
Mutations (shasum backup, restore byte-for-byte), each must go red: delete the first place; drop the
resize listener; drop the observer; drop the scrollBehavior pin.
Run: `npx tsx --test tests/pack-edit-phone.test.ts tests/motion-safe-scroll.test.ts`; tsc 0; eslint silent.

## Measure after
One harness read (production build, fake Supabase, kill switch, headless Chrome own profile) at en
390x844 and ko 320x568 on a 25-card pack: Edit, no resize; Save's box is fully above the tab bar at
load, mid-list and on the last card, same as Session 61 (a) recorded.

## Do not change
app/pack/[id]/page.tsx (another item owns it: no new prop on PackEditBar, no dismiss button here);
the bar's markup, classes or `data-edit-bar`; tests/motion-safe-scroll.test.ts.

## Rules for every w52 implementer
Work only in your worktree and only in your owned files (the ten dictionaries and new tests excepted). Never push. Iterate with `npx tsc --noEmit` and single test files; a build needs NODE_OPTIONS=--max-old-space-size=3072 (if it dies of memory wait two minutes, retry). Never print secrets or env values. .env.local Supabase is PRODUCTION: in any harness every Supabase request is answered by your fake, and a kill switch fails every non-local request before Chrome starts (installed Chrome, headless, own --user-data-dir, a port from your range). Never call /api/generate or /api/try for real, never load a production page in a browser, never send a mail or push or trigger the cron, no live Anthropic calls, no Lemon Squeezy / Meta / Vercel env / Supabase DDL. Mutation-test with a shasum backup and restore byte-for-byte. Read node_modules/next/dist/docs/ before writing Next code.
