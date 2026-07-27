/**
 * The line between "your pack is gone" and "we couldn't reach the database".
 *
 * app/pack/[id] and app/quiz/[id] both render a different screen depending on
 * which of these is true, and neither branch is reachable in a browser without
 * a session — the global gate in app/loading-wrapper.tsx redirects first. So
 * the discrimination is pinned here, where it can actually be exercised.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { isMissingRow, isReadFailure, NO_ROWS } from "../lib/supabase-errors";

test("no error at all is neither a miss nor a failure", () => {
  // The success path: the caller checks `data`, and both of these must be
  // false or a loaded pack would still render an error screen over it.
  for (const nothing of [null, undefined]) {
    assert.equal(isMissingRow(nothing), false);
    assert.equal(isReadFailure(nothing), false);
  }
});

test("PGRST116 is a missing row, not a failure", () => {
  const err = { code: NO_ROWS, message: "The result contains 0 rows" };
  assert.equal(isMissingRow(err), true);
  assert.equal(isReadFailure(err), false);
});

test("anything else is a failure, not a missing row", () => {
  // 57014 statement timeout, 08006 connection failure, 42501 RLS denial,
  // PGRST301 a bad JWT. None of these mean the row isn't there, and all of
  // them used to render as "Pack not found".
  for (const code of ["57014", "08006", "42501", "PGRST301", "PGRST205"]) {
    assert.equal(isReadFailure({ code }), true, code);
    assert.equal(isMissingRow({ code }), false, code);
  }
});

test("an error with no code is a failure", () => {
  // A network error never reaches PostgREST, so it has nothing to report a
  // code with. Guessing "missing" here is the expensive direction to be wrong.
  assert.equal(isReadFailure({}), true);
  assert.equal(isMissingRow({}), false);
});

test("the two are exclusive, and one of them is always true for a real error", () => {
  for (const err of [{ code: NO_ROWS }, { code: "57014" }, {}]) {
    assert.notEqual(isMissingRow(err), isReadFailure(err), JSON.stringify(err));
  }
});

test("the code is the documented one", () => {
  // Hardcoded at both call sites before this existed. If PostgREST ever
  // changes it, this is the single line that has to move.
  assert.equal(NO_ROWS, "PGRST116");
});
