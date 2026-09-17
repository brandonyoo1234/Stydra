/**
 * Asking a student to send the pack to whoever they're studying with.
 *
 * The share existed and nothing ever suggested it: a ghost button in the pack
 * header that mints a link and draws it in a read-only field, which is a
 * control you have to already want. A shared pack opens without an account, so
 * that link is the cheapest route this product has to a second student — and
 * most of this traffic is a phone, where a link in a field is a long-press, two
 * drag handles and a paste, rather than the system sheet every other app hands
 * you.
 *
 * There is nothing pure to run here: the card is markup and the share is a
 * browser API. So this reads the two files, the way the rest of this repo's UI
 * is checked — for the four things that would each silently undo it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const PAGE = withoutComments(src("app/pack/[id]/page.tsx"));
const CARD = withoutComments(src("components/SharePromptCard.tsx"));

test("the sheet is opened on the link that was just minted, not on the state", () => {
  // The bug this pins is one line of React: `setShareUrl(url)` is a message to
  // the next render, so `sharePack` reading `shareUrl` after awaiting the mint
  // would get the value from before it — null, on the first share, which is
  // every share this card is for. So the writer hands the URL back.
  assert.match(PAGE, /async function generateShareLink\(\): Promise<string \| null>/);
  assert.match(PAGE, /const url = `\$\{window\.location\.origin\}\/share\/\$\{shareId\}`/);
  assert.match(PAGE, /setShareUrl\(url\);/, "the panel still gets the link");
  assert.match(PAGE, /\n\s*return url;/, "the caller doesn't");

  const share = PAGE.slice(PAGE.indexOf("async function sharePack"));
  assert.match(share, /const url = shareUrl \?\? \(await generateShareLink\(\)\);/);
  assert.match(share, /if \(!url\) return false;/, "a failed write must not open a sheet on nothing");
  assert.match(share, /navigator\.share\(\{ title, url \}\)/, "the minted URL, not the stale state");
});

test("a share sheet that was cancelled is not a copy", () => {
  const share = PAGE.slice(PAGE.indexOf("async function sharePack"), PAGE.indexOf("async function stopSharing"));
  const abort = share.indexOf("AbortError");
  assert.ok(abort > 0, "a cancelled sheet is not distinguished from a failed one");
  // Before the clipboard, and returning: somebody who opened the list of apps
  // and chose none has answered. Copying anyway and flashing "Copied!" is the
  // app talking over them, and it overwrites whatever they had on the
  // clipboard — quite possibly the thing they were about to paste.
  assert.ok(abort < share.indexOf("copyText("), "a cancelled share still reaches the clipboard");
  assert.match(share.slice(abort), /^AbortError"\) return true;/);
  // And every other refusal does fall through, because the one that isn't a
  // cancel is Safari declining a share it no longer considers part of a
  // gesture — there the copy is the whole point of the press.
  assert.match(share, /const ok = await copyText\(url\);/);
  assert.match(share, /reportCopy\(copyTimer, setCopied, ok \? "ok" : "failed"\);/);
});

test("the card is drawn where there is something to send, by someone who can send it", () => {
  assert.match(
    PAGE,
    /\{!editMode && isOwner && !shareUrl && \(\s*<SharePromptCard userId=\{userId\} busy=\{sharing\} onShare=\{sharePack\} \/>/,
  );
  // One card, one place. The session summaries end with the next review date
  // and a calendar link now; a third thing to press there is the wall of
  // widgets they were written instead of.
  assert.equal(PAGE.match(/<SharePromptCard/g)?.length, 1);
});

test("it is asked once per account, and answered either way", () => {
  // Scoped, like every key this app writes: the shared school computer is the
  // machine it was built for, and one student's "no" is not the next one's.
  assert.match(CARD, /const SHARE_PROMPT_KEY = "stydra-share-prompt";/);
  assert.match(CARD, /scopedKey\(SHARE_PROMPT_KEY, userId\)/);

  // Dismiss and share end the same way — a share is the answer to the
  // question, so the card that asked it is done.
  assert.match(CARD, /function done\(\) \{\s*setAsked\(true\);/);
  assert.match(CARD, /if \(await onShare\(\)\) done\(\);/);
  assert.match(CARD, /localStorage\.setItem\(key, "1"\);/);

  // Nothing draws until the read has answered. `asked` starts null rather than
  // false, so the card doesn't appear for a frame on a pack whose owner
  // dismissed it months ago.
  assert.match(CARD, /useState<boolean \| null>\(null\)/);
  assert.match(CARD, /if \(asked !== false\) return null;/);
});
