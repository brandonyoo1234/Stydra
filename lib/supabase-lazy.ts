import type { SupabaseClient } from "@supabase/supabase-js";
import { noteChunkFailure } from "./chunk-error";

/**
 * The same one browser client as `@/lib/supabase`, fetched on demand.
 *
 * `@supabase/supabase-js` is 230 KB — 60 KB over the wire — and three modules
 * pulled it into the critical path of every page in the app: the language
 * provider and the loading wrapper, both of which sit in the root layout, and
 * the landing page. A signed-out visitor reading the marketing copy downloaded,
 * parsed and evaluated an auth SDK before the page could become interactive,
 * for a session they don't have.
 *
 * None of those three touch it during render. Every use is inside an effect or
 * a click handler, which is exactly the shape a dynamic import wants: the
 * request goes out after first paint instead of blocking it.
 *
 * Only worth doing where the module isn't already needed. The seventeen signed-in
 * screens import `@/lib/supabase` directly and should keep doing so — the client
 * is in their route bundle regardless, and awaiting it there would buy nothing.
 *
 * `import type` above is erased at compile time, so this file itself carries no
 * dependency on the SDK.
 */

/**
 * A fetch shared by everyone who asks for it, until the day it fails.
 *
 * The caching is the point: eight call sites across the shell, the language
 * provider, the landing page and the plan-refresh hook ask for this module, and
 * they should share one network request rather than start eight.
 *
 * Keeping the *rejection* was not the point, and that is what a plain
 * `pending ??= …` does. A dynamic import is a network request for a file, and it
 * fails the way network requests fail: a phone that walked into a lift, a proxy
 * that dropped it, and — the one that happens on a schedule — a tab left open
 * across a deploy, where the chunk this page was built against is no longer on
 * the CDN. One of those, once, and the rejected promise stayed in the variable:
 * every later caller got the same rejection handed back without a request going
 * out, for as long as the tab stayed open.
 *
 * Which is to say the recovery this app is careful about elsewhere could not
 * work. The tutor's failure card has a Retry button; it calls this. The plan
 * refresh re-reads on every tab switch after a purchase; it calls this. The
 * sign-out button on the signed-in home calls this, and did nothing, silently,
 * with no way for the student to tell it apart from a slow one. The shell's own
 * session check calls this, and a shell that never learns whether anyone is
 * signed in shows a signed-in student the signed-out chrome — no bottom nav, no
 * tutor — and never sends a signed-out visitor to the sign-in page.
 *
 * So the promise is dropped when it rejects, and the next caller calls the
 * loader again. Success is still kept forever, which is the half that was
 * always right: a module that loaded does not need loading twice.
 *
 * Calling the loader again is a real request under webpack (`next dev
 * --webpack`), whose runtime forgets a failed chunk. It is not one under
 * Turbopack, which builds production: its runtime keeps the rejected promise
 * of a chunk for the life of the tab and hands it to every later `import()`
 * with no request going out (lib/chunk-error.ts). Dropping the promise here
 * is still right — it costs nothing, and it is the whole recovery under
 * webpack — but under Turbopack the only way to fetch that file again is a
 * new page. So the rejection is also recorded with `noteChunkFailure`, and a
 * retry button that reads `chunkFailed()` (components/LoadFailed.tsx) reloads
 * instead of calling back into this. Measured on main: the signed-in home
 * with this chunk dropped once showed LoadFailed, and its Try again never
 * requested the chunk again.
 *
 * Exported for tests. There is no way to exercise this through `loadSupabase`
 * without pulling in the SDK it exists to keep out of the bundle, and a rule
 * about what happens after a failure is not one to check by reading the source.
 */
export function cachedWhileItWorks<T>(load: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | null = null;
  return () => {
    if (pending) return pending;
    const started = load();
    // Attached here rather than left to the callers, because there are eight of
    // them and the rule belongs to the cache. It swallows nothing: `started` is
    // what gets returned, and it still rejects for whoever is waiting on it.
    // Only one request is ever in flight — a caller that finds `pending` set
    // returns it rather than starting another — so this is the only thing that
    // ever clears the variable, and there is no newer attempt to clear.
    started.catch(() => { pending = null; noteChunkFailure(); });
    pending = started;
    return started;
  };
}

/**
 * One cache for the module rather than one per export.
 *
 * `loadAuthHeaders` used to write its own `import("./supabase")`, which is a
 * second place for this rule to be got right and a second thing to remember
 * when it changes.
 */
const loadModule = cachedWhileItWorks(() => import("./supabase"));

export async function loadSupabase(): Promise<SupabaseClient> {
  return (await loadModule()).supabase;
}

/** `getAuthHeaders` without the static import — same contract. */
export async function loadAuthHeaders(): Promise<Record<string, string>> {
  return (await loadModule()).getAuthHeaders();
}
