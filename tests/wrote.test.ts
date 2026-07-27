import { test } from "node:test";
import assert from "node:assert/strict";
import { wroteNothing } from "../lib/wrote";
import { PostgrestError } from "@supabase/supabase-js";

// The real class, not a shaped object literal: it extends Error, and a stand-in
// would let the signature drift without the test noticing.
const failure = new PostgrestError({
  message: "permission denied",
  details: "row-level security policy",
  hint: "",
  code: "42501",
});

test("a write that changed a row is a write", () => {
  assert.equal(wroteNothing({ data: [{ id: 1 }], error: null }), false);
  assert.equal(wroteNothing({ data: [{ id: 1 }, { id: 2 }], error: null }), false);
});

test("an update that matched nothing is a failure, even though PostgREST called it a success", () => {
  // The whole reason this exists. Row-level security filters the row out, the
  // update matches nothing, and the response is 200 with an empty array — so
  // `if (error)` passes and the screen tells the student their work is saved.
  assert.equal(wroteNothing({ data: [], error: null }), true);
});

test("an error is a failure whether or not rows came back", () => {
  assert.equal(wroteNothing({ data: null, error: failure }), true);
  assert.equal(wroteNothing({ data: [{ id: 1 }], error: failure }), true);
});

test("forgetting .select() fails loudly instead of passing silently", () => {
  // Without .select() supabase-js returns data: null. Reading that as success
  // would reinstate the exact bug this guards, so it reads as failure and the
  // caller finds out the first time they run the screen.
  assert.equal(wroteNothing({ data: null, error: null }), true);
  assert.equal(wroteNothing({ error: null }), true);
});
