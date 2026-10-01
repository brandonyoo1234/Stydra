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
import { RequestTimeoutError, thrownMessageKey } from "../lib/fetch-deadline";
import { joinFailure, loadFailure, loadFailureView, routeJoinFailure } from "../lib/invite-join";
import { LOCALES } from "../lib/i18n/config";
import { loadDictionary, translate } from "../lib/i18n";
import { block, closeParen, sources } from "./source-scan";
import { withoutComments } from "./strip-comments";

const PAGE = readFileSync(
  join(import.meta.dirname, "../app/invite/[token]/InviteView.tsx"),
  "utf8",
);

/** The screen as code, so a rule about what it says isn't satisfied by a
 *  comment saying it. */
const CODE = withoutComments(PAGE);

/**
 * Every sentence a failed load can end up under, derived rather than listed.
 *
 * Both sources of one: the status the route answered, and the throw that means
 * no status arrived at all. A key added to either — a new status band, a new
 * class of throw — is in here by being reachable, which is the whole point:
 * the bug below was a rule written against the keys that existed on the day.
 */
function loadSentences(): string[] {
  const keys = new Set<string>();
  for (let status = 400; status < 600; status++) keys.add(loadFailure(status));
  keys.add(thrownMessageKey(new RequestTimeoutError()));
  keys.add(thrownMessageKey(new Error("offline")));
  return [...keys];
}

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
  // Its own sentence, not the 500's: `loadFailureView` decides the retry from
  // the sentence, so sharing `common.error` put a Try again button on an
  // invitation that had just stopped existing. See
  // tests/invite-retry-cannot-outlive-the-invitation.test.ts.
  assert.deepEqual(press(404), { end: "invite.revokedLink" });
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

// ── The heading over a load that failed, and the way back from it ──────────

/**
 * The heading was a whitelist of one key: `errorKey === "common.error"` chose
 * "Couldn't open this invite" and every other sentence got "Invalid invite".
 * There are two sentences on this screen that are not about the link at all —
 * the 30-second `fetchWithDeadline` deadline and a dead connection — and both
 * landed under a heading blaming the visitor's link, over a body telling them
 * to check their connection, with "Back to home" as the only thing to press.
 *
 * These are written the other way up, which is the fix: naming a sentence is
 * what earns a heading that blames the link, so the next key `loadFailure`
 * grows is blameless and retryable without anyone remembering to say so.
 */

test("a sentence that doesn't blame the link gets the heading that blames nobody", () => {
  let checked = 0;
  for (const key of loadSentences()) {
    // An `invite.*` sentence is one this screen wrote about this link. Anything
    // else is the app's own general failure, and it is ours, not the reader's.
    if (key.startsWith("invite.")) continue;
    checked++;
    assert.deepEqual(
      loadFailureView(key), { title: "invite.errorTitle", retryable: true },
      `${key} is drawn under a heading about the link being wrong`,
    );
  }
  assert.ok(checked >= 2, `only ${checked} sentences were checked, so this proves nothing`);
});

test("a sentence this table has never heard of is not the visitor's fault", () => {
  // The default is the whole design. A status band added to `loadFailure`
  // later, or a key from somewhere that doesn't exist yet, must not inherit
  // "Invalid invite" by not having been listed — that is the bug, restated.
  //
  // `toString` and `constructor` are here because an object literal would
  // answer them out of `Object.prototype`, and a heading that is a function
  // renders as nothing at all above the sentence.
  for (const key of ["common.newThing", "invite.newThing", "toString", "constructor", "__proto__", ""]) {
    assert.deepEqual(
      loadFailureView(key), { title: "invite.errorTitle", retryable: true },
      `an unlisted sentence (${JSON.stringify(key)}) was given a heading about the link`,
    );
  }
});

test("the sentences that do blame the link say so in the heading, and offer no retry", () => {
  // The other direction: the fix must not make every failure blameless, which
  // would tell somebody holding a link that expired last week to keep pressing.
  assert.deepEqual(loadFailureView("invite.invalidLink"), { title: "invite.invalidTitle", retryable: false });
  assert.deepEqual(loadFailureView("invite.expiredLink"), { title: "invite.expiredTitle", retryable: false });
});

test("every failure a load can reach has a retry, unless the link is what's wrong", () => {
  for (const key of loadSentences()) {
    assert.equal(
      loadFailureView(key).retryable, !key.startsWith("invite."),
      key.startsWith("invite.")
        ? `${key} offers a retry that would fail again`
        : `${key} is a second request away from working and offers nothing to press`,
    );
  }
});

test("every heading a failed load can reach exists in all ten locales", async () => {
  const keys = new Set(loadSentences().map((key) => loadFailureView(key).title));
  for (const key of ["invite.invalidLink", "invite.expiredLink"]) keys.add(loadFailureView(key).title);
  // The label on the control this screen now draws, which is the same
  // "Try again" every other retry in the app uses.
  keys.add("common.retry");
  assert.ok(keys.size >= 3, "the headings collapsed to one, so nothing here is being checked");
  for (const locale of LOCALES) {
    await loadDictionary(locale);
    for (const key of keys) {
      assert.notEqual(translate(locale, key), key, `${locale} has no ${key}`);
    }
  }
});

test("the screen draws the heading the sentence chose, rather than choosing one", () => {
  assert.match(CODE, /t\(failure\.title\)/, "the heading isn't the one that came with the sentence");
  assert.doesNotMatch(
    CODE, /errorKey ===/,
    "the screen compares the sentence against a key by hand again — which is a second table, " +
    "and the one that isn't kept up to date is the one on screen",
  );
  const named = [...CODE.matchAll(/"(invite\.[A-Za-z]*[Tt]itle)"/g)].map((m) => m[1]);
  assert.deepEqual(named, [], `the screen names ${named.join(", ")} itself`);
});

test("the screen offers the retry only where a retry could succeed", () => {
  // Both halves. A retry drawn unconditionally is a button that cannot work on
  // an expired link, and no condition at all is how the control gets dropped
  // in a later edit without anything noticing.
  assert.match(
    CODE, /\{failure\.retryable && \([\s\S]{0,400}?t\("common\.retry"\)/,
    "the retry is drawn without asking whether trying again could work",
  );
});

test("the control that says try again actually runs the load again", () => {
  const wired = /onClick=\{(\w+)\}[\s\S]{0,400}?t\("common\.retry"\)/.exec(CODE);
  assert.ok(wired, "the failure screen has no retry button");
  const at = CODE.indexOf(`function ${wired[1]}(`);
  assert.ok(at > 0, `${wired[1]} is not a function on this screen`);
  const body = block(CODE, CODE.indexOf("{", CODE.indexOf(")", at)));

  // The sentence that failed goes, and the spinner comes back — otherwise the
  // press either leaves the old failure over a load in flight, or empties the
  // screen to nothing while it runs.
  assert.match(body, /setErrorKey\(null\)/, "the retry leaves the failure it is replacing on screen");
  // The spinner is no longer a flag somebody has to remember to raise: since
  // the server started sending the invitation, "loading" is "nothing to draw
  // yet" — no invitation and no verdict — so clearing the verdict on a screen
  // that has no invitation IS the spinner. Held by the derivation, and by the
  // retry marking the reader's own read as not done again.
  assert.match(CODE, /const loading = !invite && !errorKey;/, "the retry blanks the screen instead of showing it is working");
  assert.match(body, /setReadDone\(false\)/, "the retry leaves the last read's answer standing as this one's");

  // And the load is genuinely re-run: whatever state this handler bumps has to
  // be something the load effect is watching. Without that the button is a
  // press that clears the message and fetches nothing, which looks fixed from
  // the outside and leaves the reader on an empty page.
  const states = new Map<string, string>();
  for (const m of CODE.matchAll(/const \[(\w+), (set\w+)\] = useState/g)) states.set(m[2], m[1]);
  const bumped = [...body.matchAll(/(set\w+)\(/g)].map((m) => states.get(m[1])).filter(Boolean);

  const effectAt = CODE.indexOf("useEffect(");
  assert.ok(effectAt > 0, "the load is no longer an effect");
  const effect = CODE.slice(effectAt, closeParen(CODE, CODE.indexOf("(", effectAt)));
  const deps = effect.slice(effect.lastIndexOf("[") + 1, effect.lastIndexOf("]"))
    .split(",").map((d) => d.trim()).filter(Boolean);
  assert.ok(
    bumped.some((name) => deps.includes(name!)),
    `the retry writes ${bumped.join(", ") || "nothing"} and the load watches ${deps.join(", ")} — ` +
    "so pressing it clears the message and fetches nothing",
  );
});

test("no screen works out for itself what a throw means", () => {
  // `thrownMessageKey` is that decision, once, and the load's catch had its own
  // copy of it. Two spellings of one rule is how a deadline comes to be a
  // different sentence depending on which request hit it — and the heading is
  // read off the sentence now, so a drifted copy is a drifted heading too.
  for (const [rel, code] of sources()) {
    if (rel === "lib/fetch-deadline.ts") continue;
    assert.doesNotMatch(
      withoutComments(code), /instanceof RequestTimeoutError/,
      `${rel} decides what a timeout says instead of asking thrownMessageKey`,
    );
  }
});
