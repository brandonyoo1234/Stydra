/**
 * /auth does not make a phone download supabase-js before it can be used.
 *
 * The page imported `@/lib/supabase` at the top, so the whole client —
 * about 44 KB of Brotli, the largest single chunk the page owned — sat on
 * the critical path of the one screen every paid visitor is sent to. None of
 * it is needed to draw the form or to type into it; it is needed when a
 * button is pressed, or when storage holds a token the server must vet.
 *
 * So the page asks `loadSupabase()` (lib/supabase-lazy.ts) at each of those
 * moments and starts the fetch when either field is focused, well before a
 * finished address and password can be submitted.
 *
 * Two checks. The source check names every call site. The import check is
 * the one a type check cannot make: lib/supabase.ts builds its client the
 * moment it is evaluated and throws without its environment, so importing the
 * page with that environment removed fails if anything on the page's import
 * graph still pulls the client in eagerly.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const PAGE = withoutComments(src("app/auth/page.tsx"));

test("/auth has no static import of the Supabase client", () => {
  assert.doesNotMatch(PAGE, /from "@\/lib\/supabase"/, "the page imports the client eagerly again");
  assert.doesNotMatch(
    PAGE,
    /import \{[^}]*\b(?!type\b)\w+[^}]*\} from "@supabase\/supabase-js"/,
    "the page imports supabase-js for a value, which puts it in the page's first load",
  );
  assert.match(PAGE, /import \{ loadSupabase \} from "@\/lib\/supabase-lazy"/);
});

test("every Supabase call on /auth loads the client first", () => {
  const calls = [...PAGE.matchAll(/supabase\.auth\s*\.(\w+)\(/g)].map((m) => m[1]);
  assert.deepEqual(
    calls.sort(),
    ["getSession", "getUser", "resetPasswordForEmail", "signInWithOAuth", "signInWithPassword", "signUp"].sort(),
    "a Supabase call was added or removed without this test being told",
  );
  const loads = PAGE.match(/await loadSupabase\(\)|loadSupabase\(\)\s*\.then\(\(supabase\)/g) ?? [];
  // holdsLocalSession, the getUser chain, handleGoogle, handleForgot, handleAuth.
  assert.equal(loads.length, 5, "a handler reaches for `supabase` without loading it");
});

test("focusing either field starts the fetch", () => {
  const focus = PAGE.match(/onFocus=\{warmSupabase\}/g) ?? [];
  assert.equal(focus.length, 2, "the email and password fields must both warm the client");
  assert.match(PAGE, /function warmSupabase\(\) \{\s*void loadSupabase\(\)\.catch\(/);
});

test("the page module evaluates without Supabase's environment", async () => {
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  (globalThis as { AsyncLocalStorage?: unknown }).AsyncLocalStorage = AsyncLocalStorage;
  const page = await import("../app/auth/page");
  assert.equal(typeof page.default, "function");
});
