/**
 * The toolbar told the owner nobody had joined their pack, and it had not asked.
 *
 * A pack's own screen carries one control about collaborators: a silhouette with
 * a number beside it, "👥 3", which drops to "👥 Invite" — accessible name
 * "Invite collaborators" — when the pack has nobody in it. It was drawn from
 * `roster.state === "loading" ? 0 : roster.members.length`, and that expression
 * has two zeros in it. One is a pack the server says is empty. The other is
 * `membersPanel(null, true)`: a roster read that never landed, whose `members`
 * is filled in as `[]` on purpose so the panel can go on drawing whatever names
 * it last had while it says the read failed. Counted, that deliberate `[]` came
 * back out as a fact about the pack.
 *
 * So an owner whose members request 503'd — the route answers exactly that when
 * the read fails — opened their pack and read, on the toolbar, that the three
 * classmates they had invited weren't there. The panel underneath was fixed for
 * this a while ago and says "Couldn't check who has joined"; the button that
 * opens it was not, so the screen held both sentences at once, with the true one
 * behind a click and the false one the only part visible without one.
 *
 * The rule is about the evidence rather than about the button: **a control that
 * says how many people have joined is a claim, and it may be raised only from a
 * read that landed.** "Nobody has joined" is such a claim — it is the strongest
 * one on the control, because it is the one an owner acts on — and the absence
 * of an answer is not it. Where there is no answer the screen writes the same
 * dash it writes for every other number it does not have, and names the reason
 * for anyone listening instead of looking.
 *
 * Checked twice over. `membersBadge` is pure, so the first half runs it over
 * every roster rather than over a chosen few, and the characterisations are
 * stated as equivalences: `unknown` happens for a missing list and for nothing
 * else, `none` for an empty one that arrived and for nothing else. The second
 * half reads the screen, because none of that helps if the button goes back to
 * counting the panel's copy — so it pins where a member count may come from and
 * forbids the sentence for an empty pack from being the arm a screen falls
 * through to, which is where "we don't know" lands.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { membersBadge, membersPanel, type PackMember } from "../lib/pack-members";
import { closeParen, guardsAt, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const PAGE = withoutComments(src("app/pack/[id]/page.tsx"));

const member = (n: number): PackMember => ({
  userId: `u${n}`,
  // Both shapes a row comes back as, so nothing here can be reading the name.
  username: n % 3 === 0 ? null : `student${n}`,
  joinedAt: n % 4 === 0 ? null : `2026-01-0${(n % 9) + 1}T09:00:00.000Z`,
});

/** Every roster the screen can hold: the one that never arrived, and the rest. */
const arrived = Array.from({ length: 40 }, (_, n) => Array.from({ length: n }, (_, i) => member(i)));

// ── what may be claimed, over every roster rather than a chosen one ──────────

test("a roster that never arrived is not a pack nobody joined", () => {
  // The defect in one line. Both of these were a zero, and only the second one
  // is a fact about the pack.
  assert.equal(membersBadge(null).kind, "unknown");
  assert.equal(membersBadge([]).kind, "none");
  // And the `[]` the panel fills in for a failed read is the same `[]`, which
  // is why the badge is taken from the list rather than from the panel.
  assert.deepEqual(membersPanel(null, true), { state: "stale", members: [] });
});

test("nothing that arrived is mistaken for a read that didn't", () => {
  for (const roster of arrived) {
    assert.notEqual(
      membersBadge(roster).kind, "unknown",
      `a list of ${roster.length} that arrived is being reported as unread`,
    );
  }
});

test("the pitch for an empty pack is drawn for an empty pack and nothing else", () => {
  // Stated as an equivalence on purpose: a badge that answered `none` for a
  // missing list is the bug, and one that answered it for a list with people in
  // it would take the count off a screen that has one.
  for (const roster of [null, ...arrived]) {
    assert.equal(
      membersBadge(roster).kind === "none",
      roster !== null && roster.length === 0,
      `the invitation is wrong for ${roster === null ? "a list that never came" : `${roster.length} members`}`,
    );
  }
});

test("a number is named only where one was read, and it is the number that was read", () => {
  for (const roster of [null, ...arrived]) {
    const badge = membersBadge(roster);
    if (roster === null || roster.length === 0) {
      // Nothing to misread. The panel's three states keep a count away from the
      // loading arm for the same reason; this keeps one away from the unread.
      assert.ok(!("count" in badge), "there is a count to misread for a roster nobody read");
      continue;
    }
    assert.deepEqual(badge, { kind: "count", count: roster.length });
  }
});

test("a failed refresh still knows how many people it was told about", () => {
  // The panel keeps the names it had through a failure, and the badge keeps the
  // number for the same reason: the last request not landing does not unjoin
  // anybody. A minute-old three beats a zero, and beats a dash too.
  for (const roster of arrived.filter((r) => r.length > 0)) {
    assert.equal(membersPanel(roster, true).state, "stale");
    assert.deepEqual(membersBadge(roster), { kind: "count", count: roster.length });
  }
});

// ── and the screen that has to use it ────────────────────────────────────────

test("the screen asks about the list that can be missing", () => {
  const at = PAGE.indexOf("membersBadge(");
  assert.ok(at > 0, "the screen no longer works out what it may say about who joined");
  const call = PAGE.slice(at, closeParen(PAGE, at + "membersBadge".length));
  assert.equal(
    call, "membersBadge(members)",
    "the badge is being computed from something other than the nullable state — " +
    "`roster.members` and `members ?? []` are both a read that failed, spelled as a " +
    "pack nobody joined",
  );
  assert.equal(
    PAGE.indexOf("membersBadge(", at + 1), -1,
    "there is a second badge on this screen, drawn from somewhere else",
  );
});

/** The toolbar control that opens the members panel, as written. */
function membersButton(): string {
  const at = PAGE.indexOf("aria-expanded={showInvite}");
  assert.ok(at > 0, "the button that opens the members panel is gone");
  const open = PAGE.lastIndexOf("<button", at);
  const end = PAGE.indexOf("</button>", at);
  assert.ok(open > 0 && end > open, "the members button has no element around it");
  return PAGE.slice(open, end);
}

test("the members button has an answer for all three rosters", () => {
  const button = membersButton();
  assert.match(button, /badge\.kind === "count"/, "the button never says how many joined");
  assert.match(button, /badge\.kind === "none"/, "the button never offers the invitation");
  assert.match(
    button, /t\("pack\.membersUnavailable"\)/,
    "a roster nobody could read is announced as one of the other two — the owner " +
    "hears 'Invite collaborators' about a pack three people are in",
  );
  assert.match(
    button, /"—"/,
    "there is no dash for a number the screen doesn't have, so the unread roster " +
    "is drawn as one of the two it isn't",
  );
});

test("the members button counts nothing itself", () => {
  const button = membersButton();
  // The panel's copy has a `[]` in it for a read that failed, so a `.length`
  // anywhere in this control is that `[]` being reported as an answer.
  assert.doesNotMatch(button, /\.length/, "the button is counting a list again");
  assert.doesNotMatch(
    button, /\broster\b/,
    "the button is reading the panel's filled-in list instead of the badge",
  );
});

test("a number of members is only ever a number somebody read", () => {
  // Every plural sentence on this screen takes a `count`, and the ones about
  // people are the ones whose number comes off the roster. Wherever that is, it
  // has to be the badge's — the badge is the only value here that can decline
  // to have one.
  for (const m of PAGE.matchAll(/\{\s*count:\s*([^}]+?)\s*\}/g)) {
    const expr = m[1];
    if (!/\b(members|roster|joined|badge)\b/.test(expr)) continue;
    assert.equal(
      expr, "badge.count",
      "a member count is being taken from the roster directly, which answers zero " +
      "for a read that never landed",
    );
  }
});

test("the pitch for an empty pack is never what a screen falls through to", () => {
  // "Invite collaborators", "Share this pack with friends or classmates", the
  // bare word "Invite": three sentences that all mean nobody is in this pack.
  // Each one has to be under a condition that says a read landed — and it has to
  // be a condition, not the else. A fall-through arm is where every state
  // nothing tested for ends up, including the one where nothing is known.
  const pitches = [...PAGE.matchAll(/t\("pack\.(invite|inviteBlurb|inviteCollaborators)"\)/g)];
  assert.ok(pitches.length >= 3, "the invitation copy moved; this needs new anchors");

  let checked = 0;
  for (const m of pitches) {
    const inner = guardsAt(PAGE, m.index)[0] ?? "";
    // A heading that is drawn whenever the panel is says nothing about the
    // roster and is not deciding anything from it either.
    if (!/\b(badge|roster)\b/.test(inner)) continue;
    checked++;
    assert.match(
      inner, /badge\.kind === "none"|roster\.state === "list"/,
      `${m[0]} is drawn without anything saying the roster arrived`,
    );
    assert.doesNotMatch(
      inner.trimEnd(), /:$/,
      `${m[0]} is the arm this screen falls through to, so it is what an unread ` +
      "roster gets — which is the claim the read failed to support",
    );
  }
  assert.ok(
    checked >= 2, "no invitation copy on this screen is decided by the roster at all, " +
    "which means this guard is reading a screen that has stopped drawing one",
  );
});
