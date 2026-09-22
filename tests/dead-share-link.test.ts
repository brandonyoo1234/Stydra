/**
 * The one 404 in this app that a stranger reaches on purpose.
 *
 * `/share/<id>` is the link a student sends a classmate, and the classmate has
 * no account — not having one is what the share link is for. When that id has
 * been revoked, or was mistyped, or was cut short by the app the message was
 * pasted into, app/share/[share_id]/page.tsx answers `notFound()`. So the 404
 * is the tail of the share loop, and it was written for somebody else
 * entirely: it said "Your packs are safe — head back and keep studying" to a
 * person with no packs, and offered "My packs", which the gate in
 * app/loading-wrapper.tsx turns into a sign-in form for an account they never
 * made. Every other exit in the app had been checked for exactly that failure
 * — tests/public-exits.test.ts is a whole file about it — and this one was
 * excused in the same table, because on the *ordinary* 404 it is fine.
 *
 * The rule, then:
 *
 *     the screen a dead share link lands on asks nothing of an account, and
 *     offers the thing that opens without one
 *
 * Two of its three strings are borrowed rather than written: `share.notFound`
 * and `share.ctaButton` are already what SharePackView says when a pack is
 * unshared while somebody is reading it, which is the same dead end reached a
 * few seconds later. Two screens for one event should not say two different
 * things, so the checks below are as much about the borrowing holding as about
 * the branch existing.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { isSharePath } from "../lib/protected-routes";
import { LOCALES } from "../lib/i18n/config";
import { loadDictionary, translate } from "../lib/i18n";
import { closeParen, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const VIEW = "app/not-found-view.tsx";

/** The two arms of the button row, as source text. */
function arms(): { shared: string; ordinary: string } {
  const code = withoutComments(src(VIEW));
  const at = code.indexOf("{shared ? (");
  assert.notEqual(at, -1, "the 404 stopped branching on where the reader came from");
  // Bracket-matched, not scanned for the next `)}`: the first one of those
  // inside either arm is the end of `{t("common.backHome")}`, which cut the
  // second arm off two lines before the link this is here to find.
  const open = code.indexOf("(", at);
  const shut = closeParen(code, open);
  const other = code.indexOf("(", code.indexOf(":", shut));
  return { shared: code.slice(open, shut), ordinary: code.slice(other, closeParen(code, other)) };
}

test("a share link is told apart from a route that merely starts like one", () => {
  // The reason this is a function and not a `startsWith` at the call site. A
  // page named /shared-notes or /sharer is one route away, and it would start
  // telling its readers that a link they never followed has been taken down.
  for (const yes of ["/share/abc", "/share/", "/share", "/share/a/b"]) {
    assert.equal(isSharePath(yes), true, `${yes} is a share link`);
  }
  for (const no of ["/shared-notes", "/sharer/1", "/", "/dashboard", "/try", "", null, undefined]) {
    assert.equal(isSharePath(no), false, `${JSON.stringify(no)} is not a share link`);
  }
});

test("a dead share link is what sends the reader to the 404 at all", () => {
  // Without this call the branch below is unreachable code that reads as a
  // fix. With it changed to cover the *unavailable* case too — a pack the
  // owner is still sharing that we simply could not read — the copy would tell
  // a reader their classmate took it down, which is a guess stated as a fact.
  const page = withoutComments(src("app/share/[share_id]/page.tsx"));
  assert.match(
    page,
    /status === "missing"\) notFound\(\)/,
    "the share page stopped answering a missing id with the 404 this file is about",
  );
});

test("the 404 reads which link it is standing at the end of", () => {
  const code = withoutComments(src(VIEW));
  assert.match(code, /isSharePath\(usePathname\(\)\)/, "the 404 no longer asks where the reader came from");
  // Pinned as written, because these two lines are the whole difference
  // between the two screens and a silent revert to one of them is the bug.
  assert.match(code, /shared \? t\("share\.notFound"\) : t\("notFound\.title"\)/);
  assert.match(code, /shared \? t\("notFound\.sharedBody"\) : t\("notFound\.body"\)/);
});

test("the share branch asks nothing of an account", () => {
  const { shared, ordinary } = arms();
  assert.match(shared, /href="\/try"/, "the demo is the thing that opens without an account");
  assert.match(shared, /t\("share\.ctaButton"\)/, "the share screen's own words, not a second copy of them");
  assert.doesNotMatch(shared, /\/dashboard/, "a sign-in form offered to somebody with nothing behind it");
  assert.doesNotMatch(shared, /notFound\.myPacks/, "'My packs' promised to a reader who has none");

  // The other arm is unchanged, and its exemption in tests/public-exits.test.ts
  // is about this arm alone.
  assert.match(ordinary, /href="\/dashboard"/);
  assert.match(ordinary, /t\("notFound\.myPacks"\)/);

  // Both keep a way home. It is the one control that works for anybody.
  for (const arm of [shared, ordinary]) assert.match(arm, /t\("common\.backHome"\)/);
});

test("every word the share branch says exists in every language", async () => {
  // The branch is reached by a link from a message thread, which is where the
  // reader's own language is least likely to be the one the link was written
  // in. A key that resolves to itself renders the key.
  for (const locale of LOCALES) {
    await loadDictionary(locale);
    for (const key of ["share.notFound", "notFound.sharedBody", "share.ctaButton", "common.backHome"]) {
      const said = translate(locale, key);
      assert.notEqual(said, key, `${locale} has no ${key}`);
      assert.ok(said.trim().length > 0, `${locale}'s ${key} is blank`);
    }
    // The one sentence that is new. Written again as the old one — by a paste,
    // or by a translator working from the key above it — undoes the fix in
    // that language only, and everything else here still passes.
    assert.notEqual(
      translate(locale, "notFound.sharedBody"),
      translate(locale, "notFound.body"),
      `${locale} tells a stranger their packs are safe`,
    );
  }
});
