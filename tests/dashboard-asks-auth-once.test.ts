/**
 * The dashboard's own load, `loadAll`, lifted out of app/dashboard/page.tsx
 * and run for real against a supabase-js client over a stub `fetch`, beside
 * the language provider's read of the same user.
 *
 * On main the dashboard asked the auth server itself (`supabase.auth.getUser()`)
 * while the provider, mounted in the same commit with the same token, asked
 * through `sharedGetUser` — two GET /auth/v1/user on a hard load of /dashboard,
 * and a third on a Home tap from /pack, whose page had just been told who the
 * reader is. w31's harness counted 2 and 1 extra on a Slow 4G phone.
 *
 * What this saves, said exactly: a hard load goes from 2 requests to 1. A Home
 * tap from /pack costs 0 only within SHARED_USER_KEEP_MS (10 s) of the pack
 * page's answer. A student taps Home after studying, which is nearly always
 * later, and then the dashboard asks once, exactly as main did (w31's reviewer
 * measured 1 on main and 1 here at a 12 s dwell). That is kept on purpose:
 * `getUser` is the one read that notices a session revoked on the server, so a
 * kept answer must not stand in for it past the window.
 *
 * And what the dashboard does with the answer must not move: a missing
 * session ends the load with no message (the layout's redirect handles it), an
 * auth server that answers with a failure says "loadFailed", and neither kind
 * of failure is kept, so Try again really asks again.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { sharedGetUser, SHARED_USER_KEEP_MS } from "../lib/shared-user";
import { world, dashboard, USER } from "./dashboard-harness";

/* ------------------------------------------------------------ the tests */

test("a hard load of the dashboard asks the auth server once, with the language provider asking beside it", async () => {
  const w = world();
  // The provider's profile sync, which mounts in the same commit as the page.
  const provider = sharedGetUser(w.client);
  const d = await dashboard(w.client);
  await provider;
  assert.equal(w.userRequests(), 1, "the dashboard sent its own GET /auth/v1/user beside the provider's");
  assert.equal(d.last("setUserId"), USER.id);
  assert.equal(d.last("setFirstName"), "Ada");
  // A run that read everything says so: the loader writes its one verdict per
  // run, and a whole read's verdict is null (tests/dashboard-quiet-return.test.ts).
  assert.equal(d.last("setLoadError"), null);
  assert.equal(d.last("setLoading"), false);
});

test("Home from a pack within SHARED_USER_KEEP_MS of the pack's answer asks nobody", async () => {
  const w = world();
  let t = 1_000_000;
  const clock = () => t;
  await sharedGetUser(w.client, clock); // the pack page, on its own load
  t += 3_000; // three seconds on the pack, then Home
  assert.ok(t - 1_000_000 < SHARED_USER_KEEP_MS, "this case is inside the keep window only while it is longer than 3 s");
  const d = await dashboard(w.client, clock);
  assert.equal(w.userRequests(), 1, "the dashboard asked again for a reader the pack page had answered 3 s before");
  assert.equal(d.last("setUserId"), USER.id);
});

test("Home from a pack after studying asks the auth server once, as main did, and sees a session revoked meanwhile", async () => {
  const w = world();
  let t = 1_000_000;
  const clock = () => t;
  await sharedGetUser(w.client, clock); // the pack page, on its own load
  t += 12_000; // the reviewer's dwell: a few cards studied, then Home
  const d = await dashboard(w.client, clock);
  assert.equal(w.userRequests(), 2, "past the keep window the dashboard must check the session itself, once");
  assert.equal(d.last("setUserId"), USER.id);

  // Signed out on another device while this student studied: the pack page's
  // answer named them, the server no longer does, and the dashboard must hear
  // the server rather than the old answer.
  // Straight back into a pack: handed the dashboard's answer, no request.
  await sharedGetUser(w.client, clock);
  assert.equal(w.userRequests(), 2);
  w.state.reply = "session_not_found";
  t += 12_000;
  const revoked = await dashboard(w.client, clock);
  assert.equal(w.userRequests(), 3, "the dashboard took a 12 s old answer over the server's");
  assert.equal(revoked.last("setUserId"), undefined, "a session revoked on the server still loaded the dashboard");
  assert.equal(revoked.last("setLoadError"), undefined);
  assert.equal(revoked.last("setLoading"), false);
  // The reads now leave beside the session check, on the id the browser has
  // stored, so a revoked session does ask the database. What it must not do is
  // draw the answer: see tests/dashboard-parallel-reads.test.ts.
  assert.equal(revoked.set.setPacks, undefined, "a revoked session drew the library it read early");
});

test("with no session the load ends quietly, for the layout's redirect to handle", async () => {
  const w = world({ signedIn: false });
  const d = await dashboard(w.client);
  assert.equal(d.last("setLoadError"), undefined, "a signed-out visitor was told the dashboard failed");
  assert.equal(d.last("setLoading"), false, "the dashboard was left on its spinner");
  assert.equal(d.last("setUserId"), undefined);
  assert.ok(!w.sent.some((r) => r.path.startsWith("/rest/")), "a signed-out load read the database");
});

test("a revoked session reads as signed out, not as a failure", async () => {
  const w = world({ reply: "session_not_found" });
  const provider = sharedGetUser(w.client);
  const d = await dashboard(w.client);
  await provider;
  assert.equal(d.last("setLoadError"), undefined);
  assert.equal(d.last("setLoading"), false);
  assert.equal(d.last("setUserId"), undefined);
  // Read early on the stored id, never drawn: tests/dashboard-parallel-reads.test.ts.
  for (const setter of ["setPacks", "setSharedPacks", "setExamDates", "setCardProgress", "setFirstName", "setPlan"]) {
    assert.equal(d.set[setter], undefined, `${setter} was called for a revoked session`);
  }
});

test("an auth server that answers with a failure says loadFailed, and Try again really asks again", async () => {
  const w = world({ reply: "bad_jwt" });
  const d = await dashboard(w.client);
  assert.equal(d.last("setLoadError"), "loadFailed");
  assert.equal(d.last("setLoading"), false);
  assert.equal(d.errors.length, 1, "the failure was not logged");
  assert.equal(w.userRequests(), 1);
  // The failure is not kept: the retry is a real request, and it can succeed.
  w.state.reply = "ok";
  const retry = await dashboard(w.client);
  assert.equal(w.userRequests(), 2, "Try again was handed the failure it had already shown");
  assert.equal(retry.last("setUserId"), USER.id);
  assert.equal(retry.last("setLoadError"), null);
});
