/**
 * "Yes, delete everything" may only succeed from a complete inventory.
 *
 * A pack has rows owned by people other than the account that owns the pack:
 * classmates' membership and card progress. Account deletion can find those
 * rows only through the owner's pack ids. When the paged id read failed, the
 * route logged that its list was short and carried on. It deleted every pack
 * row and the auth account, answered 200, and sent the student away as though
 * everything had gone; the unread packs' child rows were now both left behind
 * and impossible for a retry to discover.
 *
 * The rule is about knowledge before mutation, not about one error example: a
 * destructive request whose cleanup depends on a complete read must prove that
 * read complete before its first write, and a failed prerequisite must return
 * a non-success response.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { block, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const ROUTE = withoutComments(src("app/api/delete-account/route.ts"));

function failedInventoryBlock(): string {
  const condition = ROUTE.indexOf("if (!owned.ok)");
  assert.ok(condition > 0, "the route never refuses an incomplete pack inventory");
  return block(ROUTE, ROUTE.indexOf("{", condition));
}

test("account deletion proves its pack inventory before changing anything", () => {
  const read = ROUTE.indexOf("await readOwnedPackIds(admin, uid)");
  assert.ok(read > 0, "the route no longer reads the pack ids its cleanup depends on");
  assert.match(
    ROUTE,
    /const owned = await readOwnedPackIds\(admin, uid\);/,
    "the route replaces the read's completeness verdict before deciding",
  );

  // These are the route's mutation families, derived from the operations it
  // performs rather than from today's table list. The first of them must sit
  // after the completeness decision, whichever cleanup is reordered later.
  const mutations = [
    "await sweepAvatars(",
    ".delete()",
    "await deletePackChildren(",
    "await anonymiseKept(",
    "await admin.auth.admin.deleteUser(",
  ].map((needle) => {
    const at = ROUTE.indexOf(needle);
    assert.ok(at > 0, `the route's ${needle} mutation moved or vanished`);
    return at;
  });

  const refusal = ROUTE.indexOf("if (!owned.ok)");
  assert.ok(read < refusal, "the route decides before the inventory read settles");
  assert.ok(refusal < Math.min(...mutations), "the route mutates data before proving the inventory complete");
});

test("an incomplete inventory cannot answer as a completed deletion", () => {
  const refusal = failedInventoryBlock();
  assert.match(refusal, /console\.error\(/, "the failed prerequisite leaves no diagnostic");
  assert.match(refusal, /\breturn\s+NextResponse\.json\(/, "the route logs the failure and carries on");
  assert.match(refusal, /code:\s*"delete_failed"/, "the client cannot translate the refusal");
  assert.match(refusal, /status:\s*500/, "the failed deletion answers with a success status");
  assert.doesNotMatch(refusal, /\bok:\s*true\b/, "the refusal claims the deletion completed");
});

test("only a complete inventory reaches the successful response", () => {
  const refusal = failedInventoryBlock();
  const afterRefusal = ROUTE.slice(ROUTE.indexOf(refusal) + refusal.length);
  const success = afterRefusal.indexOf("NextResponse.json({ ok: true })");
  const deleteUser = afterRefusal.indexOf("await admin.auth.admin.deleteUser(uid)");
  assert.ok(deleteUser > 0 && success > deleteUser, "success is returned before the auth deletion settles");
});
