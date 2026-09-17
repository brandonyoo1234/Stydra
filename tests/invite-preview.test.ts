/**
 * The head a pasted invite link previews with.
 *
 * app/invite/[token]/layout.tsx names the pack and its card count, so the
 * classmate in the group chat sees what they are being asked to join. The one
 * way that goes wrong quietly is a second, looser copy of the invite checks: a
 * preview that skipped the owner check would print a stranger's pack title for
 * a token forged against a pack id somebody picked. So the head reads the
 * invite through the API route's own GET, and every answer that isn't a live
 * invite gets the neutral head.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");
const LAYOUT = withoutComments(readFileSync(join(ROOT, "app/invite/[token]/layout.tsx"), "utf8"));

test("the invite head reads the invite through the route's own checks", () => {
  assert.match(LAYOUT, /import \{ GET as readInvite \} from "@\/app\/api\/invite\/\[token\]\/route";/);
  // No database of its own: a `.from(` here is a second copy of the checks.
  assert.doesNotMatch(LAYOUT, /\.from\(|adminClient|pack_invites/, "the head reads the invite table itself");
  // Anonymous, so the answer is what any link holder gets — never a viewer's
  // standing, and never the cards.
  assert.doesNotMatch(LAYOUT, /authorization|Bearer/i);
});

test("an invite nobody can read gets the neutral head, still fetchable and unindexed", async () => {
  // No service credentials is the route's 500 — the same branch a timeout, a
  // dead token or a forged one ends in: not a pack, so no pack name.
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  const { generateMetadata } = await import("../app/invite/[token]/layout");
  const quiet = console.error;
  console.error = () => {};
  try {
    const meta = await generateMetadata({ params: Promise.resolve({ token: "tok_abc" }) });
    assert.equal(meta.title, "Study group invite");
    assert.deepEqual(meta.robots, { index: false, follow: true });
  } finally {
    console.error = quiet;
  }
});
