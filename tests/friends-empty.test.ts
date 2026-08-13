/**
 * "No friends yet", said to a student with thirty of them.
 *
 * app/friends/page.tsx had already worked out that a failed read of the friends
 * table is indistinguishable from having nobody — the comment on `loadFailed`
 * says exactly that, and the banner it drives was the first half of the fix.
 * The second half never happened. Underneath the banner the screen went on
 * answering the question anyway: the tab said "Friends (0)", the panel said "No
 * friends yet" over a Find friends button, and the requests tab said "No
 * pending requests" — which is not merely wrong but hides an invitation
 * somebody is waiting on.
 *
 * Two states were being spelled the same way: a list read as empty, and a list
 * never read. So `friends` is `Friend[] | null` and is written only on success.
 * Null keeps the counts and the empty states off the screen and leaves the
 * banner to speak; a failed *refresh* still leaves the last list that was true
 * on screen, which is the behaviour the loader's own comment argues for and
 * which this does not change.
 *
 * The same shape as the study calendar in tests/study-activity.test.ts, for the
 * same reason: an empty collection is an answer, and a screen that hasn't got
 * one must not give it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import en from "../lib/i18n/dictionaries/en";

const PAGE = withoutComments(src("app/friends/page.tsx"));

test("the list can be in a state that isn't a list", () => {
  // The type is the guarantee. Back to `Friend[]` and every reader below is
  // handed the empty array again, which is the defect written as a default.
  assert.match(
    PAGE,
    /const \[friends, setFriends\] = useState<Friend\[\] \| null>\(null\)/,
    "the friends page opens on an empty list rather than on no list",
  );
});

test("a read that failed doesn't write a list", () => {
  // What keeps null meaning "never read". Both failure branches log and leave;
  // if either fell through to `setFriends`, a dropped page would be recorded
  // as the student's friends and everything below would faithfully render it.
  const writes = (PAGE.match(/setFriends\(/g) ?? []).length;
  assert.equal(writes, 1, `the list is written from ${writes} places — only the successful read may`);

  const failures = [...PAGE.matchAll(/if \((?:error \|\| !complete|profilesError)\) \{([\s\S]{0,400}?)\n {4}\}/g)];
  assert.equal(failures.length, 2, "the loader's failure branches moved or changed shape");
  for (const [, body] of failures) {
    assert.match(body, /setLoadFailed\(true\)/);
    assert.match(body, /\n\s*return;/, "a failed read carries on into the list it couldn't read");
    assert.doesNotMatch(body, /setFriends\(/);
  }
});

test("neither panel answers a question the page can't answer", () => {
  // Both emptiness claims, guarded on the same thing, counted rather than
  // named — a third panel added later has to join them or fail this.
  const guarded = PAGE.match(/\{friends !== null && \w+\.length === 0 \? \(/g) ?? [];
  assert.equal(guarded.length, 2, `${guarded.length} empty-state panels ask whether the list was read`);
  assert.doesNotMatch(
    PAGE,
    /\{(?:acceptedFriends|pendingReceived|pendingSent)\.length === 0 \? \(/,
    "a panel calls the list empty without checking that it arrived",
  );
  // And the copy is still there to be shown once there is something to say.
  assert.match(PAGE, /t\("friends\.noFriends"\)/);
  assert.match(PAGE, /t\("friends\.noRequests"\)/);
});

test("the tab prints a count only when it has one", () => {
  // "Friends (0)" is a number and a number is a claim. The fallback has to be
  // a label that doesn't carry one — checked against the dictionary rather
  // than by reading the string here, because a key that gains a `{count}`
  // later would put the claim straight back.
  const label = /friends === null \? t\("friends\.(\w+)"\) : t\("friends\.(\w+)", \{ count:/.exec(PAGE);
  assert.ok(label, "the friends tab prints its count unconditionally again");
  const [, unknown, counted] = label;
  const copy = en.friends as Record<string, string>;
  assert.ok(copy[unknown], `friends.${unknown} is not a key`);
  assert.doesNotMatch(copy[unknown], /\{count\}/, `friends.${unknown} still counts something`);
  assert.match(copy[counted], /\{count\}/, `friends.${counted} stopped being the counted label`);
});

test("the banner still comes up, so the screen isn't merely silent", () => {
  // Withholding the claim is only half of it. The reason the panels can go
  // quiet is that something else on the page says why and offers a retry.
  assert.match(PAGE, /\{loadFailed && <LoadFailed onRetry=\{retry\} \/>\}/);
});
