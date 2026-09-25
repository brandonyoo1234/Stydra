/**
 * The shell settles a signed-in student the same way whichever answer gets
 * there first.
 *
 * After a session read that got no answer (a refresh the platform failed),
 * supabase-js keeps retrying, and its TOKEN_REFRESHED is the answer the read
 * didn't get. The shell's listener used to take that as "in" and stop: the nav
 * came back, and the plan read and the return visit, which the read runs for a
 * signed-in student, never ran. Measured on /dashboard with a refresh that
 * answered 503 for 75 seconds and then 200: the nav at 79 s and no return mark.
 *
 * lib/shell-session.ts's `signedInSettle` is the one settle now, and
 * app/loading-wrapper.tsx reaches it from both places. This file holds the
 * settle to "once per account", the event mapping to "INITIAL_SESSION is not
 * an answer", and the shell to using both.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { authEventVerdict, signedInSettle, type ShellUser } from "../lib/shell-session";
import { blockEnd, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const ana: ShellUser = { id: "ana", created_at: "2026-09-01T00:00:00Z" };
const ben: ShellUser = { id: "ben", created_at: "2026-09-02T00:00:00Z" };

function recorder() {
  const every: string[] = [];
  const once: Array<[string, string]> = [];
  const settle = signedInSettle<string>((u) => every.push(u.id), (u, client) => once.push([u.id, client]));
  return { every, once, settle };
}

test("an account is settled once, however many answers say so", () => {
  const { every, once, settle } = recorder();
  settle.in(ana, "read"); // the shell's own read
  settle.in(ana, "event"); // TOKEN_REFRESHED an hour later
  settle.in(ana, "event");
  assert.deepEqual(every, ["ana", "ana", "ana"], "every answer sets the state that says signed in");
  assert.deepEqual(once, [["ana", "read"]], "the plan read and the return visit ran once");
});

test("the first answer is whichever came first, and it gets the whole settle", () => {
  // The read got no answer and never called in; the refresh that worked did.
  const { once, settle } = recorder();
  settle.in(ana, "event");
  settle.in(ana, "read"); // the next navigation's read, which does answer
  assert.deepEqual(once, [["ana", "event"]]);
});

test("a different account, or the same one after signing out, is settled again", () => {
  const { once, settle } = recorder();
  settle.in(ana, "read");
  settle.in(ben, "event");
  assert.deepEqual(once, [["ana", "read"], ["ben", "event"]], "another account is another plan");
  settle.out();
  settle.in(ben, "event");
  assert.deepEqual(once.at(-1), ["ben", "event"], "signed out and back in is a new visit");
  assert.equal(once.length, 3);
});

test("INITIAL_SESSION is the read's own question, and every other event is an answer", () => {
  // When the read fails, supabase-js emits INITIAL_SESSION with no session:
  // the same don't-know, dressed as "out".
  assert.equal(authEventVerdict("INITIAL_SESSION", false), null);
  assert.equal(authEventVerdict("INITIAL_SESSION", true), null);
  for (const event of ["SIGNED_IN", "TOKEN_REFRESHED", "USER_UPDATED"]) {
    assert.equal(authEventVerdict(event, true), "in", event);
  }
  assert.equal(authEventVerdict("SIGNED_OUT", false), "out");
});

/* ------------------------------------------------------- the shell uses it */

const WRAPPER = withoutComments(src("app/loading-wrapper.tsx"));

/** The body of the listener the shell hands supabase-js. */
function listenerBody(): string {
  const at = WRAPPER.indexOf("onAuthStateChange(");
  assert.ok(at > 0, "the shell no longer listens for auth events");
  const open = WRAPPER.indexOf("{", WRAPPER.indexOf("=>", at));
  return WRAPPER.slice(open, blockEnd(WRAPPER, open));
}

test("the shell's listener settles a session the way its read does", () => {
  const body = listenerBody();
  assert.match(body, /authEventVerdict\(/, "the listener decides INITIAL_SESSION for itself again");
  assert.match(body, /settle\.in\(/, "an event with a session sets auth and nothing else: no plan, no return visit");
  assert.match(body, /settleSignedOut\(\)/, "an event with no session leaves the plan and the pack standing");
  assert.equal([...WRAPPER.matchAll(/onAuthStateChange\(/g)].length, 1, "one listener");
});

test("the read's signed-in answer goes through the same settle, and nothing else runs the once-a-visit reads", () => {
  const read = WRAPPER.slice(WRAPPER.indexOf("readShellSession(loadSupabase"), WRAPPER.indexOf("onAuthStateChange("));
  assert.match(read, /settle\.in\(/, "the read settles on its own again");
  // The plan read and the return visit are the settle's `once`, so an hourly
  // refresh can't repeat them and an answer that arrives late can't skip them.
  assert.equal([...WRAPPER.matchAll(/trackReturnVisit\(/g)].length, 1, "trackReturnVisit is called from one place");
  const settle = WRAPPER.slice(WRAPPER.indexOf("signedInSettle"), WRAPPER.indexOf("const settleSignedOut"));
  assert.match(settle, /trackReturnVisit\(/, "the return visit is not the settle's once");
  assert.match(settle, /readPlan\(/, "the shell's plan read is not the settle's once");
  assert.match(withoutComments(src("app/loading-wrapper.tsx")).slice(WRAPPER.indexOf("const settleSignedOut")), /settle\.out\(\)/);
});
