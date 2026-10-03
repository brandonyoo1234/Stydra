/**
 * "No one found with that username." — and nothing to press after it.
 *
 * /leaderboard and /friends were one loop with no exit. The board's empty state
 * sends the student to /friends; the friends page's empty state sends them to
 * the search tab; and the search only finds people who already have an
 * account. So a student who had just named the one classmate they wanted to
 * study with was told that classmate doesn't exist, on the only screen in the
 * app with no way to reach them.
 *
 * The exit is `InviteClassmate`, and it is only an exit where the loop ends. So
 * this checks the three dead ends by name — the board with nobody on it, the
 * friends list that was read and is empty, the search that found nobody — and
 * counts the uses, so a fourth added later has to be argued for here.
 *
 * The link is checked the other way round: by what it is not allowed to carry.
 * It is forwarded on by people who didn't write it, so it says nothing about
 * who sent it — no `ref`, no `utm_content`, no username — and the tags it does
 * carry are run through the same parser the invitee's page view is, rather
 * than read off the string, because "the invite is counted" is a claim about
 * what that parser keeps.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { friendInviteUrl } from "../lib/friend-invite";
import { APP_LAUNCH_SOURCE, parseAttribution } from "../lib/attribution";
import { needsSession } from "../lib/protected-routes";
import { src, guardsAt } from "./source-scan";
import { withoutComments } from "./strip-comments";

const COMPONENT = withoutComments(src("components/InviteClassmate.tsx"));
const BUILDER = withoutComments(src("lib/friend-invite.ts"));

/**
 * The condition each use of the invite is drawn under — the innermost guard
 * around it — for every use in a file.
 *
 * Innermost, because the outer ones (which tab is open, whether the page has
 * loaded) are true of everything on the screen; the one that says "this is the
 * dead end" is the one closest in.
 */
function placements(file: string): string[] {
  const page = withoutComments(src(file));
  return [...page.matchAll(/<InviteClassmate\b/g)].map((m) => {
    const [inner = ""] = guardsAt(page, m.index);
    return inner.replace(/\s+/g, " ").trim();
  });
}

test("the board with nobody on it offers the invite", () => {
  const found = placements("app/leaderboard/page.tsx");
  assert.equal(found.length, 1, `the leaderboard draws the invite ${found.length} times`);
  assert.match(
    found[0],
    /^!loading && entries\.length === 1 && \(/,
    "the leaderboard's invite moved out from under its no-friends panel",
  );
});

test("both dead ends on /friends offer the invite", () => {
  const found = placements("app/friends/page.tsx");
  assert.equal(found.length, 2, `the friends page draws the invite ${found.length} times`);

  // The empty list, and only once it was read: the guard the page already has
  // for that panel (tests/friends-empty.test.ts), not a second copy of it.
  const empty = found.find((g) => g.startsWith("friends !== null && acceptedFriends.length === 0 ? ("));
  assert.ok(empty, "the empty friends list lost its invite");
  // In the consequent. A `) : (` in the head means the walk crossed into the
  // other arm — the invite drawn for a student who has friends.
  assert.doesNotMatch(empty, /\)\s*:\s*\(/, "the invite sits on the has-friends side of the list");

  const none = found.find((g) => g.startsWith('searchOutcome.kind === "none" && ('));
  assert.ok(none, "a search that found nobody no longer offers the invite");
});

test("the invite takes nothing that could name its sender", () => {
  // No props on any use and none accepted: the component has nothing to put in
  // the link but the origin it is running on.
  assert.match(COMPONENT, /export function InviteClassmate\(\)/, "InviteClassmate grew props");
  for (const file of ["app/friends/page.tsx", "app/leaderboard/page.tsx"]) {
    const page = withoutComments(src(file));
    const all = (page.match(/<InviteClassmate\b/g) ?? []).length;
    const bare = (page.match(/<InviteClassmate \/>/g) ?? []).length;
    assert.equal(bare, all, `${file} passes something to InviteClassmate`);
  }
  // And the builder's arity is its contract — a third argument is where a
  // username would go. The second is the inviter's language, which is what the
  // classmate reads, not who sent it (tests/share-link-language.test.ts).
  assert.equal(friendInviteUrl.length, 2, "friendInviteUrl takes more than the origin and the language");
  const calls = [...COMPONENT.matchAll(/friendInviteUrl\(([^)]*)\)/g)].map((m) => m[1]);
  assert.deepEqual(calls, ["window.location.origin, locale"], "the invite link is built from something other than the origin and the language");
  for (const [name, text] of [["components/InviteClassmate.tsx", COMPONENT], ["lib/friend-invite.ts", BUILDER]]) {
    assert.doesNotMatch(text, /username|user_id|\bref\b|utm_content/, `${name} puts the sender into the link`);
  }
});

test("the link lands on /try with the two tags that count it, and nothing else", () => {
  const url = new URL(friendInviteUrl("https://stydra.xyz", "en"));
  assert.equal(url.origin, "https://stydra.xyz");
  assert.equal(url.pathname, "/try");
  // A link to a sign-in wall is the dead end again, one hop later.
  assert.equal(needsSession(url.pathname), false, "the invite lands on a page that needs an account");

  // Every parameter, not just the ones asked about: a `ref` or `utm_content`
  // appended later fails here by being present at all.
  assert.deepEqual([...url.searchParams.keys()], ["utm_source", "utm_medium"]);

  // What the invitee's page view keeps, from the parser that keeps it.
  const now = "2026-09-24T00:00:00.000Z";
  assert.deepEqual(parseAttribution(url.search, url.pathname, now), {
    utm_source: "friend_invite",
    utm_medium: "friends",
    landing_path: "/try",
    first_seen: now,
  });
  // The one source `firstTouch` throws away.
  assert.notEqual(url.searchParams.get("utm_source"), APP_LAUNCH_SOURCE);

  // A Sinhala inviter's link adds the language and only that, behind the same
  // two tags, which the funnel still reads the same way.
  const si = new URL(friendInviteUrl("https://stydra.xyz", "si"));
  assert.deepEqual([...si.searchParams.keys()], ["utm_source", "utm_medium", "lang"]);
  assert.equal(si.searchParams.get("lang"), "si");
  const seen = parseAttribution(si.search, si.pathname, now);
  assert.equal(seen?.utm_source, "friend_invite");
  assert.equal(seen?.utm_medium, "friends");
});

test("the invite shares like every other share, and says when it couldn't", () => {
  // The same order as /try's shareCards: the sheet, or the clipboard.
  assert.match(COMPONENT, /navigator\.share\(\{ title: "Stydra", text, url \}\)/);

  // A student who closed the sheet has answered. Falling through to the
  // clipboard would announce a copy they didn't ask for.
  const abort = COMPONENT.search(/if \(e instanceof DOMException && e\.name === "AbortError"\) return;/);
  const copy = COMPONENT.search(/copyText\(/);
  assert.ok(abort !== -1, "cancelling the share sheet falls through to the clipboard");
  assert.ok(abort < copy, "the clipboard is written before a cancelled sheet is heard");

  // The message and the link together — a pasted invite with no link in it is
  // a sentence about an app with no way to reach it.
  assert.match(COMPONENT, /copyText\(`\$\{text\}\\n\\n\$\{url\}`\)/);
  // Reported through the shared window, whichever way it went.
  assert.match(COMPONENT, /reportCopy\(copyTimer, setCopied, ok \? "ok" : "failed"\)/);
});
