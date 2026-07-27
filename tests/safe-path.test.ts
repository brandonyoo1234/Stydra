/**
 * safeInternalPath — the guard on `?redirect=`.
 *
 * /auth reads that param and navigates to it once sign-in succeeds, and
 * router.push() will follow an absolute URL. So an unvetted value makes our own
 * sign-in page a redirector: the link is genuinely ours, the visitor types
 * their real password, and then lands somewhere else — primed to believe
 * whatever that page asks for next.
 *
 * The cases below are mostly the ways a string can look rooted and not be.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { safeInternalPath } from "../lib/safe-path";

test("an ordinary in-app path passes through untouched", () => {
  assert.equal(safeInternalPath("/claim"), "/claim");
  assert.equal(safeInternalPath("/pack/12"), "/pack/12");
  assert.equal(safeInternalPath("/onboarding?next=/pack/12"), "/onboarding?next=/pack/12");
  assert.equal(safeInternalPath("/dashboard#packs"), "/dashboard#packs");
});

test("nothing supplied means no destination, not a bad one", () => {
  assert.equal(safeInternalPath(null), null);
  assert.equal(safeInternalPath(undefined), null);
  assert.equal(safeInternalPath(""), null);
  assert.equal(safeInternalPath("   "), null);
});

test("an absolute URL is rejected whatever scheme it uses", () => {
  assert.equal(safeInternalPath("https://evil.example/login"), null);
  assert.equal(safeInternalPath("http://evil.example"), null);
  assert.equal(safeInternalPath("javascript:alert(1)"), null);
  assert.equal(safeInternalPath("data:text/html,<script>"), null);
});

test("a protocol-relative URL is an absolute URL", () => {
  // The one that looks rooted and isn't: "//evil.example" inherits our scheme
  // and goes straight off-origin.
  assert.equal(safeInternalPath("//evil.example"), null);
  assert.equal(safeInternalPath("//evil.example/pack/1"), null);
});

test("a backslash in the authority position is the same trick", () => {
  // Browsers normalise "\" to "/" there, so these resolve as "//evil.example".
  assert.equal(safeInternalPath("/\\evil.example"), null);
  assert.equal(safeInternalPath("/\\/evil.example"), null);
});

test("leading whitespace doesn't smuggle an absolute URL through", () => {
  assert.equal(safeInternalPath("  //evil.example"), null);
  assert.equal(safeInternalPath("\n\thttps://evil.example"), null);
  // ...and trimming a genuinely internal path is fine.
  assert.equal(safeInternalPath("  /claim  "), "/claim");
});

test("embedded control characters are rejected rather than stripped", () => {
  // Some URL parsers drop these, which lets the remainder reassemble into
  // something that is no longer a path.
  assert.equal(safeInternalPath("/\thttps:/evil.example"), null);
  assert.equal(safeInternalPath("/foo\nbar"), null);
  assert.equal(safeInternalPath("/foo\u0000bar"), null);
});

test("a space is not a control character and stays allowed", () => {
  // Worth pinning: the guard is about off-origin navigation, not tidiness. A
  // space is percent-encoded by the browser and lands on the same origin.
  assert.equal(safeInternalPath("/my notes"), "/my notes");
});

test("a relative path is not honoured either", () => {
  // It would resolve against whatever page happened to be current, which is
  // not a destination anyone chose.
  assert.equal(safeInternalPath("claim"), null);
  assert.equal(safeInternalPath("../admin"), null);
});
