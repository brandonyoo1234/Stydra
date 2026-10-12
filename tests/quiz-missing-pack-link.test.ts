/**
 * The quiz's header link goes somewhere that exists.
 *
 * /quiz/[id] on a pack that is gone — deleted, or never this account's — has
 * an honest body: "We couldn't find that pack" and a My packs button. The
 * header above it offered "Back to pack" all the same, to /pack/<the same id>,
 * which is a second not-found. A student following a saved link, a history
 * entry or a reminder to a pack they deleted got one press that went nowhere.
 *
 * So the header asks the question the body asks. Missing means the read is
 * over, it did not fail, and there is no pack; then the link is My packs, to
 * /dashboard. A read that failed is not that: the pack may well be there, the
 * body offers Try again, and the header keeps Back to pack.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const code = () => withoutComments(src("app/quiz/[id]/page.tsx"));

/** The header: from `<nav` to its closing tag. */
function header(c: string): string {
  const from = c.indexOf("<nav ");
  const to = c.indexOf("</nav>", from);
  assert.ok(from > 0 && to > from, "the quiz screen no longer has a header nav");
  return c.slice(from, to);
}

test("the quiz knows a missing pack from a failed read and from one still loading", () => {
  assert.match(code(), /const packMissing = !loading && !pack && !loadFailed;/,
    "the missing-pack condition is no longer the one the not-found body uses");
});

test("the not-found body still decides by the same three facts", () => {
  const c = code();
  const body = c.indexOf("{!loading && !pack && (");
  assert.ok(body > 0, "the not-found body changed its condition — check packMissing against it");
  const block = c.slice(body, body + 900);
  assert.match(block, /loadFailed \? t\("quiz\.loadFailed"\) : t\("quiz\.notFound"\)/);
  assert.match(block, /href="\/dashboard"[^>]*>\s*\{t\("quiz\.myPacks"\)\}/,
    "the body's My packs button moved — the header borrows its label and destination");
});

test("the header link leads to My packs when the pack is gone, and back to the pack otherwise", () => {
  const nav = header(code());
  assert.match(nav, /href=\{packMissing \? "\/dashboard" : `\/pack\/\$\{id\}`\}/,
    "the quiz header links to /pack/<id> whether or not there is such a pack");
  assert.match(nav, /\{packMissing \? t\("quiz\.myPacks"\) : t\("quiz\.backToPack"\)\}/,
    "the header's label does not follow where its link goes");
  // One link besides the logo, so there is no second, unconditional one.
  assert.equal((nav.match(/<Link /g) ?? []).length, 2, "the header grew or lost a link — check this test");
  assert.doesNotMatch(nav, /<Link href=\{`\/pack\/\$\{id\}`\}/,
    "the header has an unconditional link to the pack again");
});
