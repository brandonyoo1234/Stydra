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
  // Then the owner's language on top, which is not stored with it — see
  // tests/share-link-language.test.ts.
  assert.match(share, /const stored = shareUrl \?\? \(await generateShareLink\(\)\);/);
  assert.match(share, /if \(!stored\) return false;/, "a failed write must not open a sheet on nothing");
  assert.match(share, /const url = shareLinkFor\(stored, locale\);/);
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
    /\{!editMode && isOwner && !shareUrl && !isSample && \(\s*<SharePromptCard userId=\{userId\} busy=\{sharing\} onShare=\{sharePack\} \/>/,
  );
  // One card, one place. The session summaries end with the next review date
  // and a calendar link now; a third thing to press there is the wall of
  // widgets they were written instead of.
  assert.equal(PAGE.match(/<SharePromptCard/g)?.length, 1);
});

test("the one ask an account gets is not spent on the pack we wrote for them", () => {
  // `isOwner` is true of the ready-made pack — it is a real row inserted under
  // the student's own user_id — so the card fired on it, and the card latches
  // on either answer. Dismissed there, the student is never asked about the
  // pack they actually write; shared there, a classmate is sent our sample.
  // Half of all accounts reach that screen straight off the last page of
  // signup, so this was the common case, not the edge.
  const OFFER = withoutComments(src("components/DemoPackOffer.tsx"));
  const marker = /router\.push\(`\/pack\/\$\{data\.id\}\?[^`]*\bsample=1\b[^`]*`\)/;
  assert.match(OFFER, marker, "the ready-made pack is opened without telling the pack screen whose it is");

  // Read off the address bar, not off a storage latch. lib/first-pack.ts says
  // what goes wrong with the latch in its own words: an in-app webview with
  // storage partitioned or refused answers every read with null. That is three
  // quarters of this traffic and a returning student on a second device, and a
  // gate that wants proof of a first pack would read all of them as "not
  // theirs" and suppress the product's only unsolicited share for good.
  const read = /set(\w+)\(new URLSearchParams\(window\.location\.search\)\.has\("sample"\)\)/.exec(PAGE);
  assert.ok(read, "the pack screen never reads the sample marker the link carries");
  const held = new RegExp(`const \\[(\\w+), set${read[1]}\\] = useState`).exec(PAGE);
  assert.ok(held, `set${read[1]} writes to somewhere this page never reads`);
  // The link speaks for one visit, and the sample is opened again without it —
  // from the calendar link its own summary hands out, and from the home
  // screen's "Study anyway". So the gate reads the marker or the row's title,
  // through the one name tests/sample-pack.test.ts pins.
  const sample = new RegExp(`const (\\w+) = ${held[1]} \\|\\| isSamplePackTitle\\(pack\\?\\.title\\);`).exec(PAGE);
  assert.ok(sample, `${held[1]} is read and never folded into the page's one answer to "is this the sample"`);
  assert.match(PAGE, new RegExp(`!${sample[1]} && \\(\\s*<SharePromptCard`),
    "the marker is read and the card is drawn anyway");
  assert.doesNotMatch(PAGE, /FIRST_PACK_KEY/, "the gate reaches for a localStorage latch that a webview answers with null");

  // And the card is the one thing the sample *refuses*. The marker has two
  // other jobs now — the session summaries end on the way to the student's own
  // pack instead of a price, and the price under the cards drops its "built at
  // Pro size" line — and neither takes anything away, so neither is a negation
  // (tests/sample-pack.test.ts holds those). The header's Share and the
  // panel's are ordinary controls a student pressed on purpose; refusing those
  // on the sample would make the one pack a new account is certain to open the
  // one pack it cannot send.
  assert.equal(PAGE.match(new RegExp(`!(?:${held[1]}|${sample[1]})\\b`, "g"))?.length, 1,
    "the sample marker now refuses more than the unsolicited card");
});

test("the sheet outlives the card that introduced it", () => {
  // The card latches on the first answer — share or dismiss — and never asks
  // again, so for a while it was the only caller of `sharePack` in the whole
  // product. An owner who answered it once got, on every pack afterwards, a
  // read-only field and a copy button: the handover this file exists to add
  // was reachable exactly once per account, on the device class that is three
  // quarters of this traffic.
  //
  // So at least one ordinary control has to call it too, and be visible at
  // phone width — a `hidden sm:*` one is the same absence with a desktop
  // exemption. The panel's Share is that control; the header's mints through
  // `sharePack` as well, and either satisfies this.
  assert.ok(PAGE.indexOf("<SharePromptCard") > 0, "the card is gone");
  // Read back to the `<button` and forward to the end of its opening tag,
  // counting braces — `() => void sharePack()` contains a `>` of its own, so
  // "up to the next angle bracket" stops inside the arrow.
  const callers = [...PAGE.matchAll(/void sharePack\(\)/g)].map((m) => {
    const at = PAGE.lastIndexOf("<button", m.index);
    assert.ok(at >= 0, "sharePack is called from something that isn't a button");
    let depth = 0;
    for (let i = at; i < PAGE.length; i++) {
      if (PAGE[i] === "{") depth++;
      else if (PAGE[i] === "}") depth--;
      else if (PAGE[i] === ">" && depth === 0) return { at, tag: PAGE.slice(at, i + 1) };
    }
    throw new Error("a <button calling sharePack never closes its opening tag");
  });
  assert.ok(
    callers.length > 0,
    "nothing but the prompt card opens the share sheet, so it is reachable once per account",
  );
  const visible = callers.filter((c) => !/(?<![\w:-])hidden(?![\w-])/.test(c.tag));
  assert.ok(
    visible.length > 0,
    `every control that opens the sheet is hidden below a breakpoint: ${callers.map((c) => c.tag).join(" | ")}`,
  );

  // And one of them has to be inside the share panel, which is the half that
  // was missing. The header's Share is visible only while there is no link:
  // its other branch is `hidden sm:block`, deliberately, because the panel is
  // on screen by then. So a phone whose owner already minted a link — the
  // repeat share, from the student most inclined to share again — sees no
  // sheet at all unless the panel itself offers one.
  const gate = "shareUrl && !editMode";
  const gateAt = PAGE.indexOf(gate);
  assert.notEqual(gateAt, -1, `the share panel is no longer drawn under \`${gate}\``);
  const open = PAGE.lastIndexOf("{", gateAt);
  let depth = 0, end = -1;
  for (let i = open; i < PAGE.length; i++) {
    if (PAGE[i] === "{") depth++;
    else if (PAGE[i] === "}" && --depth === 0) { end = i; break; }
  }
  assert.ok(end > open, "the share panel's expression container never closes");
  assert.ok(
    visible.some((c) => c.at > open && c.at < end),
    "the share panel draws the link and no way to hand it over, so once a link exists the sheet is out of reach on a phone",
  );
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
