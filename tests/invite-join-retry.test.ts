/**
 * A press that fails must not take the invitation with it.
 *
 * `/invite/[token]` is the whole growth loop's one conversion point: a
 * classmate, usually without an account, looking at a title and a Join button.
 * The load's failure and the press's failure wrote the same piece of state, and
 * the render checks that state before it checks whether there is an invitation
 * — so a Join that failed on a dropped connection swapped the invitation for a
 * broken-link emoji and a link home. No button, no retry, no way back short of
 * knowing to reload a page that had just called the link invalid.
 *
 * These are about which failures are allowed to do that. The answer is the two
 * a second press would fail again at.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { joinFailure, loadFailure, routeJoinFailure } from "../lib/invite-join";
import { LOCALES } from "../lib/i18n/config";
import { loadDictionary, translate } from "../lib/i18n";

const PAGE = readFileSync(
  join(import.meta.dirname, "../app/invite/[token]/page.tsx"),
  "utf8",
);

// ── Which failures end the invitation ──────────────────────────────────────

test("a server that failed keeps the invitation and the button", () => {
  for (const status of [500, 502, 503, 504]) {
    const failure = joinFailure(status);
    assert.equal(failure.fatal, false, `${status} threw the invitation away`);
    assert.equal(failure.key, "common.error");
  }
});

test("the only presses that end the invitation are the ones a retry can't fix", () => {
  const fatal: number[] = [];
  for (let status = 400; status < 600; status++) {
    if (joinFailure(status).fatal) fatal.push(status);
  }
  // 410 — the link ran out between the load and the tap. 404 — it stopped
  // existing while the page was open. A button that cannot succeed is worse
  // than no button; anything else must leave one.
  assert.deepEqual(fatal, [404, 410]);
});

test("a link that expired says the same thing whichever request noticed", () => {
  // One link, one story. Someone reading an invitation a second ago must not
  // be told it expired by the button and that it was never valid by the page.
  assert.equal(joinFailure(410).key, loadFailure(410));
  assert.equal(joinFailure(410).key, "invite.expiredLink");
});

test("an invite that stopped existing doesn't blame the visitor for it", () => {
  const failure = joinFailure(404);
  assert.equal(failure.fatal, true);
  // The load says "invalid link" for a 404, and it's right to: nothing has
  // resolved. On the press it had resolved, a moment earlier, so the same word
  // would be sending them back to whoever invited them to argue about a link
  // that was fine when they opened it.
  assert.notEqual(failure.key, "invite.invalidLink");
});

test("a load still tells the three failures apart", () => {
  assert.equal(loadFailure(410), "invite.expiredLink");
  assert.equal(loadFailure(404), "invite.invalidLink");
  assert.equal(loadFailure(500), "common.error");
  assert.equal(loadFailure(503), "common.error");
});

test("every sentence either failure can reach exists in all ten locales", async () => {
  const keys = new Set<string>();
  for (let status = 400; status < 600; status++) {
    keys.add(loadFailure(status));
    keys.add(joinFailure(status).key);
  }
  for (const locale of LOCALES) {
    await loadDictionary(locale);
    for (const key of keys) {
      assert.notEqual(translate(locale, key), key, `${locale} has no ${key}`);
    }
  }
});

// ── Where a failed press is written ────────────────────────────────────────

/** The two states the screen keeps, as a test can see them. */
function press(status: number) {
  const wrote: { end?: string; inline?: string } = {};
  routeJoinFailure(
    status,
    (key) => {
      wrote.end = key;
    },
    (key) => {
      wrote.inline = key;
    },
  );
  return wrote;
}

test("a failure the visitor can retry never touches the state that erases the screen", () => {
  // The load's error and the invitation are the two arms of one conditional, so
  // anything written to `end` takes the title, the card count, the perks and
  // the button with it. This is the bug, stated as a rule: for every failure a
  // second press could get past, that state must go untouched.
  for (let status = 400; status < 600; status++) {
    if (joinFailure(status).fatal) continue;
    assert.deepEqual(
      press(status),
      { inline: "common.error" },
      `${status} was routed to the state that throws the invitation away`,
    );
  }
});

test("the two failures that are genuinely over do end the screen", () => {
  assert.deepEqual(press(410), { end: "invite.expiredLink" });
  assert.deepEqual(press(404), { end: "common.error" });
});

test("nothing in the press reaches for the load's state by hand", () => {
  // The routing above is only true of the screen if the screen has no second
  // way to write that state. A single `setErrorKey(...)` anywhere in the press
  // — the failure branch, the catch, a branch added later — is the whole defect
  // back, and it reads as ordinary code at a glance. `setErrorKey` passed as an
  // argument is the intended path and doesn't match.
  const body = PAGE.slice(PAGE.indexOf("async function joinPack"), PAGE.indexOf("if (loading)"));
  assert.ok(body.includes("routeJoinFailure("), "the press decides for itself where to write");
  assert.doesNotMatch(body, /\bsetErrorKey\(/, "the press writes the load's state directly");
});

// ── That the page uses them the way they're written ────────────────────────

test("the invite screen asks which failure it has rather than deciding twice", () => {
  assert.match(PAGE, /routeJoinFailure\(/, "the press doesn't consult the table");
  assert.match(PAGE, /loadFailure\(/, "the load doesn't consult the table");
  // The page held its own copy of the load's table. Two copies of one decision
  // is how the press came to disagree with the load about a 410 in the first
  // place.
  assert.doesNotMatch(PAGE, /const failureKey =/, "the page kept its own table");
});

test("a failed press is drawn where the press was, not where the invitation was", () => {
  // The invitation and the load's error are the two arms of one conditional,
  // so a press that writes the load's state erases the invitation. It has to
  // have somewhere else to go.
  const joinState = /const \[joinErrorKey, setJoinErrorKey\]/;
  assert.match(PAGE, joinState, "the press and the load share one piece of state");

  // Inline, next to the button, with role="alert" — the same shape every other
  // failed action in this app uses.
  const alert = /\{joinErrorKey && \([\s\S]{0,400}?role="alert"[\s\S]{0,200}?t\(joinErrorKey\)/;
  assert.match(PAGE, alert, "a failed press says nothing on screen");
});

test("the button that failed is still a button", () => {
  // `disabled={joining}` and nothing else: a press that failed must leave the
  // control it failed on pressable, because pressing it again is the retry.
  assert.match(PAGE, /onClick=\{joinPack\} disabled=\{joining\}/);
  assert.doesNotMatch(PAGE, /disabled=\{joining \|\|/, "a failure latches the button shut");
});

test("a second press starts from a clean slate", () => {
  // Otherwise the message from the attempt before sits under a button that is
  // mid-flight, saying a thing that is no longer true.
  const body = PAGE.slice(PAGE.indexOf("async function joinPack"));
  const clear = body.indexOf("setJoinErrorKey(null)");
  const flight = body.indexOf("setJoining(true)");
  assert.ok(clear > -1, "the last failure is never cleared");
  assert.ok(clear < flight, "the last failure outlives the press that replaced it");
});
