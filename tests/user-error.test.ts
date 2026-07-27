/**
 * The rule every screen that spends a request depends on: what a student reads
 * when something fails is a sentence we wrote, in their language, and never the
 * browser's or the database's own words.
 *
 * The screens all share one shape — throw on the failure branches, catch once,
 * show the message. That shape was quietly wrong for every error nobody
 * intended: a dropped `fetch` rejects with a native TypeError whose message is
 * English regardless of the nine locales, and a Supabase write rejects with
 * PostgREST text naming our tables and policies. Both went straight to the
 * screen. The distinction is now a type, so these are the tests that keep it
 * one.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { UserFacingError, userMessage } from "../lib/user-error";

const FALLBACK = "Algo salió mal. Inténtalo de nuevo.";

test("a message we wrote is the message shown", () => {
  const err = new UserFacingError("You've used all 3 packs this month.");
  assert.equal(userMessage(err, FALLBACK), "You've used all 3 packs this month.");
});

test("a dropped connection shows the caller's sentence, not the browser's", () => {
  // The whole point. `fetch` rejects with a plain TypeError, and its message is
  // whatever this browser calls a network failure — English in every locale,
  // and meaningless to the person reading it.
  assert.equal(userMessage(new TypeError("Failed to fetch"), FALLBACK), FALLBACK);
});

test("a database error never puts our schema on screen", () => {
  const pgrst = new Error('new row violates row-level security policy for table "packs"');
  assert.equal(userMessage(pgrst, FALLBACK), FALLBACK);
});

test("anything that isn't an Error at all is still handled", () => {
  // `throw "nope"` and a rejected promise with no reason both reach a catch.
  for (const thrown of ["a string", null, undefined, 42, { message: "looks like one" }]) {
    assert.equal(userMessage(thrown, FALLBACK), FALLBACK);
  }
});

test("an empty message falls back rather than showing a blank error", () => {
  // `apiErrorMessage` can only return "" if a locale ships an empty string, but
  // an error box containing nothing is worse than a generic sentence: it reads
  // as a rendering bug on top of whatever actually failed.
  assert.equal(userMessage(new UserFacingError(""), FALLBACK), FALLBACK);
});

test("it is a real Error, so a catch and a console keep working", () => {
  // The screens log the caught value before showing anything, and an error
  // without a stack makes a dropped stream unattributable in production.
  const err = new UserFacingError("Too short to make cards from.");
  assert.ok(err instanceof Error);
  assert.equal(err.name, "UserFacingError");
  assert.ok(err.stack);
  assert.match(String(err), /^UserFacingError: Too short/);
});
