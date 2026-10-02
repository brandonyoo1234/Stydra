/**
 * A signup that left /onboarding's first screen is sent back to it.
 *
 * /auth forwards any signed-in visitor to /dashboard, and the dashboard used to
 * greet an account with no username by the front of its email address, over an
 * empty library. Such an account never passed the one write that sends
 * `complete_registration`, and never saw the sample pack or the topic box.
 *
 * Three layers, because each can be right while the next is wrong:
 *   1. the decision itself (lib/needs-onboarding.ts), as a truth table;
 *   2. the dashboard's own `loadAll`, lifted and run against a stub Supabase,
 *      so the helper is fed what the reads really answered;
 *   3. the source, for what a lifted function cannot show: that the router is
 *      the real one and that the redirect comes before the library is drawn.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { needsOnboarding, ONBOARDING_PATH } from "../lib/needs-onboarding";
import { world, dashboard } from "./dashboard-harness";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

/* ------------------------------------------------------------ the decision */

const LANDED = { profileOk: true, username: null, packsOk: true, packCount: 0 } as const;

test("no username and no pack, both reads landed: back to onboarding", () => {
  assert.equal(needsOnboarding(LANDED), true);
  assert.equal(needsOnboarding({ ...LANDED, username: undefined }), true, "no row at all is still no name");
  assert.equal(needsOnboarding({ ...LANDED, username: "" }), true, "a blank name is no name");
});

test("a username keeps the account on the dashboard, packs or none", () => {
  assert.equal(needsOnboarding({ ...LANDED, username: "ada" }), false);
  assert.equal(needsOnboarding({ ...LANDED, username: "ada", packCount: 3 }), false);
});

test("any pack keeps the account on the dashboard, name or none", () => {
  assert.equal(needsOnboarding({ ...LANDED, packCount: 1 }), false);
  assert.equal(needsOnboarding({ ...LANDED, packCount: 40 }), false);
});

test("a profile read that failed is not 'no username'", () => {
  assert.equal(needsOnboarding({ ...LANDED, profileOk: false }), false);
  assert.equal(needsOnboarding({ ...LANDED, profileOk: false, username: undefined }), false);
});

test("a packs read that failed or stopped short is not 'no packs'", () => {
  assert.equal(needsOnboarding({ ...LANDED, packsOk: false }), false);
});

test("both reads failed: still the dashboard", () => {
  assert.equal(needsOnboarding({ ...LANDED, profileOk: false, packsOk: false }), false);
});

test("the answer agrees with /onboarding's own check, so the two cannot bounce", () => {
  // /onboarding leaves for /dashboard — or, for a named account with no pack,
  // stays on its own step 2 — on `row?.username` being truthy. Any value that
  // is truthy there must be a "no" here, or the two screens send the account
  // back and forth forever.
  for (const username of ["ada", " ", "0", "_"]) {
    assert.equal(Boolean(username), true);
    assert.equal(needsOnboarding({ ...LANDED, username }), false, JSON.stringify(username));
  }
  const onboarding = withoutComments(src("app/onboarding/page.tsx"));
  assert.match(onboarding, /if \(row\?\.username\) \{\s*const destination = await namedAccountDestination\(next, \(\) => ownsAnyPack\(supabase, user\.id\)\);\s*if \(destination !== null\) \{ router\.replace\(destination\); return; \}/,
    "/onboarding's way out changed: re-read needsOnboarding against it");
});

test("the address is /onboarding, bare", () => {
  assert.equal(ONBOARDING_PATH, "/onboarding");
});

/* ------------------------------------------------- the dashboard's own load */

test("dashboard: no profile row and no pack → router.replace('/onboarding'), and nothing is drawn", async () => {
  const w = world({ profile: "none" });
  const run = await dashboard(w.client);
  assert.deepEqual(run.replaced, ["/onboarding"]);
  // The skeleton stays: clearing `loading` would paint "Let's build your first
  // pack" for an account that is on its way out.
  assert.equal(run.set.setLoading, undefined, "loading was cleared before the redirect");
  assert.equal(run.set.setPacks, undefined, "the library was set before the redirect");
  assert.equal(run.set.setFirstName, undefined, "the email-prefix greeting was still written");
  assert.equal(run.set.setLoadError, undefined);
});

test("dashboard: a row with a null username and no pack → the same redirect", async () => {
  const run = await dashboard(world({ profile: { username: null } }).client);
  assert.deepEqual(run.replaced, ["/onboarding"]);
  assert.equal(run.set.setLoading, undefined);
});

test("dashboard: the redirect costs no extra request, and still one session check", async () => {
  const stay = world();
  await dashboard(stay.client);
  const go = world({ profile: "none" });
  await dashboard(go.client);
  const paths = (w: { sent: { method: string; path: string }[] }) => w.sent.map((r) => `${r.method} ${r.path}`).sort();
  assert.deepEqual(paths(go), paths(stay));
  assert.equal(go.userRequests(), 1);
});

test("dashboard: a username and no pack stays", async () => {
  const run = await dashboard(world({ profile: { username: "ada" } }).client);
  assert.deepEqual(run.replaced, []);
  assert.equal(run.last("setLoading"), false);
  assert.equal(run.last("setFirstName"), "Ada");
});

test("dashboard: no username and one pack stays, greeted as before", async () => {
  const run = await dashboard(world({ profile: "none", packs: 1 }).client);
  assert.deepEqual(run.replaced, []);
  assert.equal(run.last("setLoading"), false);
  assert.equal((run.last("setPacks") as unknown[]).length, 1);
  assert.equal(run.last("setFirstName"), "Ada", "ada@example.com → the email prefix, as it was");
});

test("dashboard: a profile read answering 500 stays", async () => {
  const run = await dashboard(world({ profile: "fails" }).client);
  assert.deepEqual(run.replaced, []);
  assert.equal(run.last("setLoading"), false);
  assert.equal(run.last("setPlan"), null, "the stub did not fail the profile read");
});

test("dashboard: a packs read answering 500 stays, and says the library did not load", async () => {
  const run = await dashboard(world({ profile: "none", packs: "fails" }).client);
  assert.deepEqual(run.replaced, []);
  assert.equal(run.last("setLoading"), false);
  assert.equal(run.last("setLoadError"), "loadFailed");
});

/* ---------------------------------------------------------------- the source */

const PAGE = withoutComments(src("app/dashboard/page.tsx"));

test("source: the dashboard hands the helper the two reads' own results", () => {
  const call = /needsOnboarding\(\{([\s\S]*?)\}\)/.exec(PAGE);
  assert.ok(call, "the dashboard no longer calls needsOnboarding");
  const args = call[1].replace(/\s+/g, " ");
  assert.match(args, /profileOk: !profileRes\.error,/);
  assert.match(args, /username: profileRes\.row\?\.username,/);
  assert.match(args, /packsOk: packsRes\.complete && !packsRes\.error,/);
  // Owned and shared together: `rows` before the split, not `owned`.
  assert.match(args, /packCount: packsRes\.rows\.length,/);
});

test("source: the redirect is a replace on the real router, before the library is set", () => {
  assert.match(PAGE, /import \{ useRouter \} from "next\/navigation";/);
  assert.match(PAGE, /const router = useRouter\(\);/);
  assert.match(PAGE, /import \{ needsOnboarding, ONBOARDING_PATH \} from "@\/lib\/needs-onboarding";/);
  const at = PAGE.indexOf("needsOnboarding({");
  const after = PAGE.slice(at, at + 400).replace(/\s+/g, " ");
  assert.match(after, /\}\)\) \{ router\.replace\(ONBOARDING_PATH\); return; \}/);
  assert.ok(at < PAGE.indexOf("setPacks(coerceStoredPacks(owned))"), "the library is set before the check");
  // After the reads have settled and been matched to the signed-in account.
  assert.ok(at > PAGE.indexOf("await reads(userData.user.id)"), "the check runs before the reads are in");
  assert.equal(PAGE.split("needsOnboarding(").length - 1, 1, "one decision, in one place");
});

test("source: the design preview never reaches the redirect", () => {
  // /dashboard?mock returns before loadAll is declared.
  const mock = PAGE.indexOf("setPackTotal(3)");
  assert.ok(mock > 0 && mock < PAGE.indexOf("async function loadAll()"));
});
