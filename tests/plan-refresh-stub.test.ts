/**
 * The plan stand-in holds still, so the tests built on it measure the hook
 * and not the module loader.
 *
 * ./plan-refresh-stub.ts runs the real `usePlanRefresh` under mock timers and
 * lets a fixed number of event-loop turns pass per step. The hook's first read
 * starts with `loadSupabase()`, a cached `import()`; until the stub filled that
 * cache itself, the first call ran a fresh `import()` through tsx's module
 * hooks, which on Node 22 came back after more turns than a step allows on
 * some runs and fewer on others. Two tests that assert on the first read after
 * a checkout (tests/checkout-plan-refresh.test.ts and
 * tests/plan-refresh-surfaces.test.ts) then passed or failed by chance.
 *
 * And the client those tests read through is the stub's, whatever the
 * machine's env holds: a run on a laptop with the real project's URL exported
 * builds nothing for it and sends it nothing.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";

import { STUB_HOST, installPlanStub, removePlanStub } from "./plan-refresh-stub";
import { loadSupabase } from "../lib/supabase-lazy";

// What a configured machine has exported. The stub must win over it.
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://configured-project.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "configured-publishable";

before(installPlanStub);
after(removePlanStub);

test("the client the hook loads is ready within one turn of the event loop once the stub is in", async () => {
  let ready = false;
  void loadSupabase().then(() => (ready = true));
  await new Promise((r) => setImmediate(r));
  assert.equal(ready, true, "the hook's first loadSupabase() still runs a module import of its own");
});

test("the client is built for the stand-in, not for the project in the env", async () => {
  const client = await loadSupabase();
  const builtFor = String((client as unknown as { supabaseUrl: unknown }).supabaseUrl);
  assert.equal(new URL(builtFor).hostname, STUB_HOST);
  // And a read through it is answered by the stand-in.
  const { data, error } = await client.from("profiles").select("plan").eq("id", "x");
  assert.equal(error, null);
  assert.deepEqual(data, [{ plan: "free" }]);
});

test("a request to any other host is refused inside the process", async () => {
  await assert.rejects(fetch("https://configured-project.supabase.co/rest/v1/profiles"), /unexpected request/);
});
