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
 *
 * Which makes the head a second consumer of a body written for the page, and
 * the two want different amounts of it. The route now sends the first few
 * cards so the page can show a stranger the pack rather than describe it; an
 * unfurl is not that screen. It is cached by the chat app, quoted into replies
 * and forwarded on, so a card that landed in one would still be travelling
 * long after the invite it came from expired — and the reader of a forward
 * never asked for it. The head takes the title and the count and leaves the
 * rest in the response object, which is what the last test below is for.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");
const LAYOUT = withoutComments(readFileSync(join(ROOT, "app/invite/[token]/layout.tsx"), "utf8"));
const READ = withoutComments(readFileSync(join(ROOT, "lib/invite-read.ts"), "utf8"));

test("the invite head reads the invite through the route's own checks", () => {
  // Through lib/invite-read.ts since the page became a server component that
  // needs the same answer: one read, shared by the head and the page, and that
  // file is the one place that calls the route's GET.
  assert.match(LAYOUT, /import \{ readInvite \} from "@\/lib\/invite-read";/);
  assert.match(READ, /import \{ GET as readInviteRoute \} from "@\/app\/api\/invite\/\[token\]\/route";/);
  for (const [name, source] of [["the head", LAYOUT], ["the shared read", READ]] as const) {
    // No database of its own: a `.from(` here is a second copy of the checks.
    assert.doesNotMatch(source, /\.from\(|adminClient|pack_invites/, `${name} reads the invite table itself`);
    // Anonymous, so the answer is what any link holder gets — never a viewer's
    // standing.
    assert.doesNotMatch(source, /authorization|Bearer/i, name);
  }
});

test("the head takes the title and the count out of that answer and nothing else", () => {
  // The route's body grew a card sample for the page. Reaching for it here
  // would put somebody's flashcards into an OpenGraph description, which is
  // the one place the app's output gets cached by strangers, quoted into
  // replies and forwarded past the invite's expiry. The read the head shares
  // with the page does carry the sample now, so what stops it is that the head
  // names two fields off that answer and never the third.
  assert.match(LAYOUT, /packName\(invite\.title\)/);
  assert.match(LAYOUT, /const count = invite\.cardCount;/);
  assert.deepEqual(
    [...new Set([...LAYOUT.matchAll(/\binvite\.(\w+)/g)].map((m) => m[1]))].sort(),
    ["cardCount", "status", "title"],
    "the head reads something else off the invitation",
  );
  assert.doesNotMatch(LAYOUT, /previewCards/, "the unfurl is reading the card sample");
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
    // And it says so in the chat, not only in the tab. A head that states
    // `title` and `description` at the metadata level alone leaves the root
    // layout's openGraph in place, title and all — so a dead invite used to
    // unfurl as the homepage, and these words reached nobody who had not
    // already clicked. The card is the segment's own now
    // (app/invite/[token]/opengraph-image.tsx draws the pitch for a dead
    // link), so the head names no images and Next attaches that one —
    // tests/invite-og-card.test.ts holds both halves.
    assert.equal(meta.openGraph?.title, "Study group invite");
    assert.equal(meta.openGraph?.url, "https://stydra.xyz/invite/tok_abc");
    assert.ok(!Object.prototype.hasOwnProperty.call(meta.openGraph, "images"), "the neutral head states a card over the segment's");
    assert.equal((meta.twitter as { card?: string }).card, "summary_large_image");
  } finally {
    console.error = quiet;
  }
});

test("neither head states a share block of its own", () => {
  // Both returns spread `shareMeta`, and that is the whole point: it is where
  // the rule lives that a segment holding its own opengraph-image leaves
  // `images` unset and everything else gets the site card. Stating the block
  // here instead is how the live invite lost its picture for good — Next
  // replaces a duplicated `openGraph` key wholesale rather than merging into
  // it, so a hand-written block with no `images` is not a partial override, it
  // is a deletion. The rule is one import away; nothing about an invite is
  // special enough to restate it.
  assert.doesNotMatch(LAYOUT, /openGraph: \{/, "the head writes its own openGraph block");
  assert.doesNotMatch(LAYOUT, /twitter: \{/, "the head writes its own twitter block");
  // Wrapped in `ownCard`, which only takes `images` back out: this segment
  // draws its own picture.
  assert.equal(LAYOUT.match(/\.\.\.ownCard\(shareMeta\(/g)?.length, 2, "both the live and the neutral head go through shareMeta");
});
