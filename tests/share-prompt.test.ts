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
 * The share is a browser API, so the page is read as source — for the things
 * that would each silently undo it. The card's one decision, "has this account
 * been asked?", is run: as the function, and as the component's first render,
 * because an answer that arrives a render late is a card inserted above a pack
 * the student is already reading.
 */
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import type { ReactElement } from "react";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { hookHost } from "./hook-host";
import { scopedKey } from "../lib/user-scope";
import { SHARE_PROMPT_KEY, SharePromptCard, shareAsked } from "../components/SharePromptCard";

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

const ALICE = "11111111-1111-4111-8111-111111111111";
const BOB = "22222222-2222-4222-8222-222222222222";
const keyOf = (userId: string) => scopedKey(SHARE_PROMPT_KEY, userId)!;

test("asked before is one read of this account's key, and a store that throws asks", () => {
  const held = new Map<string, string>();
  const reads: string[] = [];
  const read = (k: string) => { reads.push(k); return held.get(k) ?? null; };

  // Never asked: the card is drawn.
  assert.equal(shareAsked(ALICE, read), false);
  assert.deepEqual(reads, ["stydra-share-prompt::" + ALICE], "the key is scoped to the student, like every key this app writes");

  // Answered, either way, with whatever `done()` wrote.
  held.set(keyOf(ALICE), "1");
  assert.equal(shareAsked(ALICE, read), true);
  // The shared school computer: one student's answer is not the next one's.
  assert.equal(shareAsked(BOB, read), false);

  // Nobody yet. Not "ask" — the answer would have nowhere to go — and the
  // store is not touched for a key that cannot be spelled.
  reads.length = 0;
  assert.equal(shareAsked(null, read), null);
  assert.deepEqual(reads, []);

  // Private mode, or a webview with no store. Ask: it is one line, and the
  // alternative is a browser in which this never appears at all.
  assert.equal(shareAsked(ALICE, () => { throw new Error("SecurityError"); }), false);
  assert.equal(shareAsked(null, () => { throw new Error("SecurityError"); }), null);
});

type Store = { getItem(k: string): string | null; setItem(k: string, v: string): void };
type Props = Parameters<typeof SharePromptCard>[0];
type Control = ReactElement<{ onClick?: () => void; "aria-label"?: string }>;
type Drawn = ReactElement<{ children: Control[] }> | null;

/** Put a store where the card reads it, for one test. */
function browser(t: TestContext, define: PropertyDescriptor) {
  const was = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { ...define, configurable: true });
  t.after(() => {
    if (was) Object.defineProperty(globalThis, "localStorage", was);
    else delete (globalThis as Record<string, unknown>).localStorage;
  });
}
function store(): Store & { held: Map<string, string> } {
  const held = new Map<string, string>();
  return { held, getItem: (k) => held.get(k) ?? null, setItem: (k, v) => void held.set(k, String(v)) };
}
/** The card, with every render it took written down in order. */
function card() {
  const passes: Drawn[] = [];
  const host = hookHost((props: Props) => {
    const out = SharePromptCard(props) as Drawn;
    passes.push(out);
    return out;
  });
  return { host, passes };
}
const buttons = (drawn: Drawn) => {
  assert.ok(drawn, "the card is not drawn");
  const [, share, dismiss] = drawn.props.children;
  assert.equal(typeof dismiss.props["aria-label"], "string", "the last control is no longer the labelled dismiss");
  return { share, dismiss };
};
const props = (userId: string | null, onShare: Props["onShare"] = async () => true): Props => ({ userId, busy: false, onShare });
const turn = () => new Promise((r) => setImmediate(r));

test("the card is in the first render that could draw it, or in none", (t) => {
  // The bug: `asked` started null, an effect read the store and set it, and the
  // card was inserted a render after the pack it sits above — on a throttled
  // phone more than a second after, moving the study guide down 138 px. So the
  // first pass is the one that is read here, not the settled one.
  const local = store();
  browser(t, { value: local });

  const fresh = card();
  fresh.host.render(props(ALICE));
  assert.notEqual(fresh.passes[0], null, "the first render draws nothing and a later one inserts the card");
  assert.equal(fresh.passes.length, 1, "the card needed a second render to make up its mind");

  // Dismissed months ago: not for one frame.
  local.held.set(keyOf(ALICE), "1");
  const answered = card();
  answered.host.render(props(ALICE));
  assert.deepEqual(answered.passes, [null]);

  // No account: nothing, and nothing after a second look either.
  const nobody = card();
  nobody.host.render(props(null));
  nobody.host.flush();
  assert.deepEqual(nobody.passes, [null, null]);

  // The account changes under a mounted card (sign-out and in on one screen):
  // the next student's own answer is read, in that same render.
  const shared = card();
  shared.host.render(props(ALICE));
  shared.host.render(props(BOB));
  assert.equal(shared.passes[0], null);
  assert.notEqual(shared.passes[1], null, "the next student is not asked because the last one was");
  assert.equal(shared.passes.length, 2);
});

test("a browser with no store is asked, in the first render", (t) => {
  // Naming `localStorage` is what throws in a sandboxed frame, before any
  // method is reached.
  browser(t, { get() { throw new Error("SecurityError"); } });
  const c = card();
  c.host.render(props(ALICE));
  assert.notEqual(c.passes[0], null);
  assert.equal(c.passes.length, 1);

  // And its X still works for the visit, though nothing can be written.
  buttons(c.host.last).dismiss.props.onClick!();
  assert.equal(c.host.flush(), null, "a refused write leaves the card on the screen after its X was pressed");
});

test("it is asked once per account, and answered either way", async (t) => {
  // Scoped, like every key this app writes: the shared school computer is the
  // machine it was built for, and one student's "no" is not the next one's.
  assert.match(CARD, /const SHARE_PROMPT_KEY = "stydra-share-prompt";/);
  assert.match(CARD, /scopedKey\(SHARE_PROMPT_KEY, userId\)/);

  const local = store();
  browser(t, { value: local });

  // Dismiss.
  const x = card();
  buttons(x.host.render(props(ALICE))).dismiss.props.onClick!();
  assert.equal(x.host.flush(), null);
  assert.deepEqual([...local.held], [[keyOf(ALICE), "1"]]);
  // Gone on the next visit too, from its first render.
  const again = card();
  again.host.render(props(ALICE));
  assert.deepEqual(again.passes, [null]);

  // A share that failed is not an answer: the page is already saying so, the
  // card stays and the button can be pressed again.
  local.held.clear();
  let ok = false;
  const s = card();
  const onShare = async () => ok;
  buttons(s.host.render(props(ALICE, onShare))).share.props.onClick!();
  await turn();
  assert.notEqual(s.host.flush(), null);
  assert.equal(local.held.size, 0);

  // A share that was handed over is the answer to the question, so the card
  // that asked it is done — the same way a dismiss is.
  ok = true;
  buttons(s.host.last).share.props.onClick!();
  await turn();
  assert.equal(s.host.flush(), null);
  assert.deepEqual([...local.held], [[keyOf(ALICE), "1"]]);
  assert.match(CARD, /if \(await onShare\(\)\) done\(\);/);

  // The answer given in this visit is this account's and nobody else's.
  const two = card();
  buttons(two.host.render(props(BOB))).dismiss.props.onClick!();
  assert.equal(two.host.flush(), null);
  local.held.delete(keyOf(ALICE));
  assert.notEqual(two.host.render(props(ALICE)), null, "one student's X answered for the next one on the same screen");
});

test("no effect decides whether the card is drawn", () => {
  // The rule the three tests above run, held in the source as well: the hook
  // host answers `useSyncExternalStore` with the client's snapshot, so it
  // cannot see what the server's is, and an effect that set the answer after a
  // render would pass any test that only looks at where the card ends up.
  assert.doesNotMatch(CARD, /\buse(?:Layout|Insertion)?Effect\b/, "an effect is back in the card: whatever it sets arrives after the pack is drawn");
  const read = /useSyncExternalStore\((\w+), \(\) => shareAsked\(userId, (\w+)\), (\w+)\)/.exec(CARD);
  assert.ok(read, "the card no longer reads its answer during render");
  // On the server there is no store and no student. Null, which draws nothing;
  // `false` there would put the card in the HTML of every pack.
  assert.match(CARD, new RegExp(`const ${read[3]} = \\(\\) => null;`));
  assert.match(CARD, new RegExp(`const ${read[2]}: ShareAskRead = \\(key\\) => localStorage\\.getItem\\(key\\);`));
  // Drawn only on a plain "never asked".
  assert.match(CARD, /if \(asked !== false\) return null;/);
});
