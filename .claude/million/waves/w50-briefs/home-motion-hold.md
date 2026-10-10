# home-motion-hold — the signed-in home stops downloading the landing page's 44 kB animation library, and starts its own chunks at module evaluation (S)

## Problem A (measured: Slow 4G + 4x CPU, cold, signed in, en 390x844, local production build, faked Supabase)
app/landing-page.tsx:162 `AppPreview` calls `useMotionKit()`. The marketing page is rendered (hidden by the data-auth="in" rule) while `loggedIn` is still null, so AppPreview mounts for a signed-in student and components/still-motion.tsx:274-292 `loadMotionKit` idle-loads `./motion-live`: chunk `motion`, 44.1 kB gz / 135 KB raw, requested at 4541 ms, finished 5978 ms, overlapping the home's own chunk wave (4315-5738) and its five reads (5782-6938). Total JS 429.8 kB. ScrollStory already avoids this with its height>0 gate (components/ScrollStory.tsx:368-385); AppPreview has none. With the load skipped (scratch build): request gone, JS 385.7 kB (-10%), Start review pressable about 7.2 s vs 7.7-8.5 s (combined with part B). Waterfalls: scratchpad/perf/out/homeA-1.json vs homeB-2.json (session 4f05facd).

## Problem B
:662-671: `warmHome()`, `loadSupabase()` and `import("@/lib/home-reads")` start inside `readSession`, run from a mount effect, i.e. after the whole hidden marketing page hydrated. Calm machine: second wave 4315 -> 4207 ms with a module-scope start; with CPU starved (a cheap phone) the chunks were not requested until 6180 ms though the first wave ended at 4400.

## Who / cost
Every returning student on every cold open of the most-opened signed-in screen: 44 kB of mobile data, a 135 KB parse, and an idle network during hydration.

## Fix
A. Pass AppPreview a `hold` flag (true while `loggedIn === null && authHint() === "in"`, or while `loggedIn` is true) and have `useMotionKit(hold)` skip `loadMotionKit` while held, starting it when the flag drops: a refused token turns the page into the marketing page, and the reel must then load or settle (keep the SETTLE_AFTER_MS path counted from that moment), never a blank window. Read authHint through the page's existing subscription (`subscribeAuthHint`) so server and first client render agree (no hydration warning). Check every other `useMotionKit` caller keeps today's behaviour with no argument.
B. Directly under `warmHome` (:79), module scope, client only: `if (typeof window !== "undefined" && authHint() === "in") { void warmHome(); void loadSupabase().catch(() => {}); void import("@/lib/home-reads").catch(() => {}); }`. First confirm all three are memoised so `readSession` joins the same downloads (warmHome is; loadSupabase at lib/supabase-lazy.ts:98; the dynamic import is by the module cache) and that warmHome's failure path (`homeWarm = null`) still lets readSession retry. If authHint is not readable at module evaluation or any of this cannot be shown safe, ship A alone and say so.

## Owned files
- app/landing-page.tsx
- components/still-motion.tsx
- tests/still-motion.test.ts
- tests/home-reads.test.ts (only if B needs a pin; a new tests/home-early-warm.test.ts is fine instead)

## Reproduce before / measure after
Cold load of / with a stored session under throttling: no request for the chunk containing `MotionConfig` (was 44.1 kB at about 4.5 s), total JS down about 44 kB; the supabase and signed-in-home chunk requests start as the first wave ends, exactly one of each; one `auth/v1/user`; home reads unchanged in number. Signed out: the reel still animates, the chunk arrives after idle, and NO supabase chunk is requested. Stored token the fake refuses: marketing page appears and the hero animates or settles on its last frame. Reduced motion: settled kit, no chunk. 0 hydration warnings in en and si.

## Tests that must fail on main
tests/still-motion.test.ts: held -> env.load never called and no settle timer fires a take; release -> load starts and the settle timer counts from release; unmount while held cleans up. A source pin that AppPreview passes the hold and that the module-scope warm is guarded by authHint() === "in". Mutation: drop the hold and the first fails.

## Do not change
app/review/page.tsx (the early-reads half of the auditor's item was dropped), lib/home-reads.ts semantics, app/signed-in-home.tsx, ScrollStory, the landing's first-paint language script, w41's first-button timing.

## Rules
Own worktree; touch only the owned files. Iterate with `npx tsc --noEmit` and single test files (`npx tsx --test tests/<name>.test.ts`); the integrator runs the full gate. ESLint baseline is silence. Mutation-test with a shasum backup and restore byte for byte. Never push. Never call /api/generate, /api/try, the reminder cron, a push or an email; no live Anthropic call; .env.local Supabase is PRODUCTION, so any harness answers every Supabase request from a fake with a kill switch on all non-local requests, headless Chrome with its own --user-data-dir. Never print secrets.
