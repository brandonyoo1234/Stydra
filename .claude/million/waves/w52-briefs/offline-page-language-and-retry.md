# offline-page-language-and-retry — the offline page in the reader's language, reloading itself when the connection returns

## Problem (verified on main dd54b93a)
app/offline/page.tsx:25-60 is a server component with hard-coded English: "Stydra couldn’t load this
page." / "We couldn’t reach Stydra. Check your connection..." / "Try again". Its header comment (:1-5)
says dictionaries are not available offline. The audit stopped the local server and hard-reloaded
/pack/202 in a ko session at 320x568 with the service worker active: the worker served this page and
everything around it was Korean ("본문으로 건너뛰기", the tab bar), so the ko dictionary chunk was in
the worker's cache. The page has no `online` listener (the only one in the repo is
lib/use-outbox-flush.ts:100), so when the connection returns the page stays until Try again is pressed.
Shots: /private/tmp/claude-501/-Users-brandon-memora/4f05facd-6b6f-4f70-af01-c74187e83985/scratchpad/w52-train/hard2-kill-ko-320-_pack_202-6s.png, hard2-kill-en-390-_review-6s.png.

## Who and cost
A returning student opening or reloading a study screen in a dead spot. Nine of ten locales see the
one screen not in their language; everyone has to notice the connection is back and press a button.

## Fix
A small client component, components/OfflineRetry.tsx, rendered by app/offline/page.tsx, that owns the
paragraph and the button:
- Server HTML stays the English sentence and `<a href="">Try again</a>` exactly as now, so the page
  renders with no script. After hydration, when the language context holds a loaded non-English
  dictionary, the paragraph becomes `t("errors.offline")` and the button `t("common.retry")` (both in
  all ten dictionaries). If the dictionary is not loaded (not cached), English stays: never a raw key,
  never an empty line. Read app/language-provider.tsx for how "loaded" is known, and how other pages
  avoid a hydration mismatch.
- On `window` `online`, `location.reload()` once (a guard so a flapping connection cannot loop; the
  reload re-requests the address in the bar, which is the page the student asked for). Remove the
  listener on unmount.
- The h1 may stay English or be dropped in favour of the translated line; do not add a key.
- Keep the long comment about `href=""`; correct the header comment's premise.

## Owned files
app/offline/page.tsx, new components/OfflineRetry.tsx, new tests/offline-retry.test.ts

## Reproduce before / measure after
Harness: production build on a local port, fake Supabase, kill switch, headless Chrome own profile,
service worker registered by a first online visit in ko. Stop the server, reload /pack/<id>.
- Before: English body; stays put when the server returns.
- After: Korean line and button at 320x568 with no sideways scroll; an en session is unchanged;
  restart the server and fire `online` (or toggle CDP offline off) -> the pack loads with no tap, one
  reload only. With JavaScript disabled /offline renders the English fallback.
- Check what the service worker precaches for /offline (public/sw.js or its source): if the cached
  /offline document names chunk URLs, the new client chunk must be reachable offline; say in your
  report how it is, and if it is not, keep the reload listener in an inline script instead.

## Tests that must fail on main
Source test: the offline route renders a component that listens for `online` and reloads once; the
translated keys are `errors.offline` and `common.retry`; the English fallback sentence and `href=""`
are still in the server markup; `index: false` is still in the route's own text
(tests/crawl-contract.test.ts must stay green). Mutation: remove the listener -> red.

## Do not change
The service worker's routing, `failureMeta`, the robots line, any dictionary.

## Rules for every w52 implementer
Work only in your worktree and only in your owned files (the ten dictionaries and new tests excepted). Never push. Iterate with `npx tsc --noEmit` and single test files; a build needs NODE_OPTIONS=--max-old-space-size=3072 (if it dies of memory wait two minutes, retry). Never print secrets or env values. .env.local Supabase is PRODUCTION: in any harness every Supabase request is answered by your fake, and a kill switch fails every non-local request before Chrome starts (installed Chrome, headless, own --user-data-dir, a port from your range). Never call /api/generate or /api/try for real, never load a production page in a browser, never send a mail or push or trigger the cron, no live Anthropic calls, no Lemon Squeezy / Meta / Vercel env / Supabase DDL. Mutation-test with a shasum backup and restore byte-for-byte. Read node_modules/next/dist/docs/ before writing Next code.
