/**
 * ./unconfigured empties what a configured machine exported, and refuses
 * every request in the process rather than sending it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

test("a configured machine's backend variables are gone, and a request is refused, not sent", async () => {
  for (const name of ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SERVICE_ROLE_KEY", "ANTHROPIC_API_KEY"]) {
    process.env[name] = `configured-${name}`;
  }
  const { BACKEND_ENV, refusedRequests } = await import("./unconfigured");
  for (const name of BACKEND_ENV) assert.equal(process.env[name], undefined, `${name} survived`);
  await assert.rejects(fetch("https://configured-project.supabase.co/rest/v1/anon_try_usage"), /unexpected request to https:\/\/configured-project\.supabase\.co/);
  assert.deepEqual(refusedRequests, ["https://configured-project.supabase.co"]);
});
