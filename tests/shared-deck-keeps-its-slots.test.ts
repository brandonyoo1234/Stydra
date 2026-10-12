/**
 * A shared link shows the owner's deck, positions included.
 *
 * `packs.flashcards` is jsonb, and a card in it is allowed to be missing a
 * side: the pack editor writes one the moment a student clears a box, and rows
 * written before the generator validated its own output have worse in them.
 * `coerceStoredCards` is the reader for that column everywhere it is read back
 * — it keeps such a card in its slot and blanks the side, because
 * `card_progress` addresses a card by index and closing the gap would re-point
 * a student's whole rating history by one.
 *
 * lib/shared-pack.ts reads the column that way, counts the result, and hands
 * out both halves: the deck for the API route and `cardCount` for the link's
 * preview (and, back when an anonymous visitor was stopped at a sign-in gate,
 * for that gate). SharePackView then read the deck back out of that response
 * with `coerceCards` — the reader for a pack a model has just written, which
 * drops anything it can't salvage. So one link answered with two decks. A
 * reader who signed in from the gate saw a smaller number than the gate had
 * just shown them; every card behind the dropped one moved up a place,
 * so the owner saying "look at card 12" meant a different card on each screen;
 * and **Save to my packs** copied the shortened deck into the reader's own
 * account, which is the one artifact of this page that outlives the visit.
 *
 * The rule, in three parts, and each is a property rather than an example:
 *
 *  - Every slot survives. A deck read out of the database has exactly as many
 *    cards as the column has items, whatever is in them.
 *  - A well-formed card stays where it was. Nothing in front of it may vanish.
 *  - The reader on the client is the reader on the server. The response is
 *    JSON, so the client re-reads it — and re-reading the server's own answer
 *    has to be the identity, which is exactly what a dropping reader is not.
 *
 * Since an owner can remove a card (w55), one more part. A removed card is a
 * slot emptied in place, so it is still in the deck that is read, at its
 * index, and the three parts above hold for it unchanged. What changed is what
 * is done with the deck afterwards (lib/shared-deck.ts): a slot with nothing
 * on either side is not drawn, not counted and not copied by Save, as on the
 * owner's own page, while a card with one side cleared is still all three.
 * The page had drawn it as an empty box, counted it in the link's preview and
 * saved it into the reader's library.
 *
 * The corpus is seeded so the same decks are examined every run, and it carries
 * its own discrimination guard: unless a good number of these columns are ones
 * the two readers actually disagree about — including some where a live card
 * sits behind a dead one — the properties above are being proved on inputs that
 * could not have caught the defect.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";

import { coerceCards, coerceStoredCards } from "../lib/pack-shape";
import { copiedCards, drawnCards, sharedCardCount } from "../lib/shared-deck";
import { readSharedPack } from "../lib/shared-pack";
import { closeParen, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

// ── A seeded corpus of `flashcards` columns ────────────────────────────────

/** mulberry32: same decks every run, so a failure here is reproducible. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The shapes one item of that column turns up in.
 *
 * `live` says whether the card has both sides once read — which is the same
 * thing as whether the reader this file exists to keep out would have kept it.
 */
const ITEMS: { live: boolean; make: (i: number) => unknown }[] = [
  { live: true, make: (i) => ({ question: `Q${i}`, answer: `A${i}` }) },
  { live: true, make: (i) => ({ question: `Q${i}`, answer: `A${i}`, note: "ignored" }) },
  // Models emit numbers for both sides often enough; a card reading "1859" is
  // a card.
  { live: true, make: (i) => ({ question: 1800 + i, answer: i }) },
  // The editor, mid-edit: a side cleared to empty, or to whitespace.
  { live: false, make: (i) => ({ question: `Q${i}`, answer: "" }) },
  { live: false, make: (i) => ({ question: "   ", answer: `A${i}` }) },
  // Unvalidated model output, from before the generator checked itself.
  { live: false, make: () => ({ question: { text: "nested" }, answer: ["a"] }) },
  { live: false, make: () => ({ answer: "orphan" }) },
  { live: false, make: () => null },
  { live: false, make: () => "card" },
  { live: false, make: () => 7 },
];

/** A column value, and what is known about it without reading it as cards. */
type Column = { value: unknown; slots: number; live: boolean[] };

function corpus(): Column[] {
  const rand = rng(0x5ba7ed);
  const out: Column[] = [];

  // The column isn't a list at all. jsonb takes any of these.
  for (const value of [null, undefined, "flashcards", 5, true, {}, { flashcards: [] }]) {
    out.push({ value, slots: 0, live: [] });
  }

  for (let n = 0; n < 120; n++) {
    const length = Math.floor(rand() * 12);
    const live: boolean[] = [];
    const items: unknown[] = [];
    for (let i = 0; i < length; i++) {
      const pick = ITEMS[Math.floor(rand() * ITEMS.length)];
      live.push(pick.live);
      items.push(pick.make(i));
    }
    out.push({ value: items, slots: length, live });
  }
  return out;
}

const COLUMNS = corpus();

/** Columns the two readers disagree about — the ones that can see the defect. */
const DISAGREE = COLUMNS.filter((c) => c.live.some((l) => !l));

/** …and those where a live card sits behind a dead one, so dropping shifts it. */
const SHIFTED = DISAGREE.filter((c) => {
  const dead = c.live.indexOf(false);
  return dead >= 0 && c.live.slice(dead + 1).some((l) => l);
});

test("the corpus can tell the two readers apart", () => {
  // Every property below is a loop, and the way a loop lies is by running over
  // inputs that agree no matter who reads them.
  assert.ok(COLUMNS.length >= 100, `only ${COLUMNS.length} columns`);
  assert.ok(DISAGREE.length >= 40, `only ${DISAGREE.length} columns hold a card that can't be rendered`);
  assert.ok(SHIFTED.length >= 20, `only ${SHIFTED.length} columns would have a card move`);
  for (const c of DISAGREE) {
    assert.ok(
      coerceCards(c.value).length < c.slots,
      `${JSON.stringify(c.value)} is not a column the dropping reader shortens`,
    );
  }
});

// ── The rule ───────────────────────────────────────────────────────────────

test("a deck read back out of the database keeps every slot", () => {
  for (const c of COLUMNS) {
    const cards = coerceStoredCards(c.value);
    assert.equal(
      cards.length,
      c.slots,
      `${JSON.stringify(c.value)} came back a different length than the column`,
    );
    // And a slot that survived survived as a card. Keeping the position and
    // leaving a hole in it is the same defect one layer down: the page renders
    // both sides of whatever is at that index, and `null` is not a side.
    cards.forEach((card, i) => {
      assert.equal(typeof card.question, "string", `card ${i} of ${JSON.stringify(c.value)} has no question`);
      assert.equal(typeof card.answer, "string", `card ${i} of ${JSON.stringify(c.value)} has no answer`);
    });
  }
});

test("a card that can be rendered is still at the index it was written at", () => {
  for (const c of COLUMNS) {
    const cards = coerceStoredCards(c.value);
    const items = Array.isArray(c.value) ? c.value : [];
    items.forEach((item, i) => {
      if (!c.live[i]) return;
      const o = item as { question: unknown; answer: unknown };
      assert.deepEqual(
        cards[i],
        { question: String(o.question), answer: String(o.answer) },
        `card ${i} of ${JSON.stringify(c.value)} moved`,
      );
    });
  }
});

test("the client re-reading the server's answer changes nothing", () => {
  for (const c of COLUMNS) {
    // What lib/shared-pack.ts put in the response, through the wire it goes
    // over, and back through whatever the page reads it with.
    const sent = coerceStoredCards(c.value);
    const arrived = JSON.parse(JSON.stringify(sent)) as unknown;
    assert.deepEqual(
      coerceStoredCards(arrived),
      sent,
      `${JSON.stringify(c.value)} is a different deck once it has been over the wire`,
    );
  }
});

// ── One link, one number ───────────────────────────────────────────────────

/** A client whose `packs` select answers with one row carrying `flashcards`. */
function clientFor(flashcards: unknown): SupabaseClient {
  const result = { data: [{ id: 3, title: "Cell Biology", flashcards }], error: null };
  const chain = {
    eq: () => chain,
    limit: () => chain,
    then: (res: (v: typeof result) => unknown) => Promise.resolve(result).then(res),
  };
  return { from: () => ({ select: () => chain }) } as unknown as SupabaseClient;
}

test("the count the preview shows is the deck behind it less its removed slots", async () => {
  // `cardCount` is what a link pasted into a group chat says the pack holds,
  // and the deck is what opening that link draws. A slot the owner emptied is
  // still in the deck that comes back, at its index, and is not in the number.
  for (const c of COLUMNS) {
    const result = await readSharedPack("test", "abc123", clientFor(c.value));
    assert.equal(result.status, "ok");
    if (result.status !== "ok") continue;
    // The read itself is untouched: every slot, where it was.
    assert.equal(result.pack.flashcards.length, c.slots, JSON.stringify(c.value));
    assert.deepEqual(result.pack.flashcards, coerceStoredCards(c.value));
    // Counted by hand, not with the function under test.
    const held = result.pack.flashcards.filter((card) => card.question !== "" || card.answer !== "").length;
    assert.equal(result.pack.cardCount, held, JSON.stringify(c.value));
    assert.equal(sharedCardCount(c.value), held, JSON.stringify(c.value));
  }
});

// ── A removed card: kept in the read, gone from the screen, the count and the copy ──

const ATP = { question: "What is ATP?", answer: "The cell's energy currency" };
const DNA = { question: "Where is DNA kept?", answer: "In the nucleus" };
const GONE = { question: "", answer: "" };

test("three cards with the middle one removed are two cards to a classmate", async () => {
  const result = await readSharedPack("test", "abc123", clientFor([ATP, GONE, DNA]));
  assert.equal(result.status, "ok");
  if (result.status !== "ok") return;

  // The link's title and preview image.
  assert.equal(result.pack.cardCount, 2);
  // The read state: the third card is still the third card.
  assert.equal(result.pack.flashcards.length, 3);
  assert.deepEqual(result.pack.flashcards[2], DNA);

  // The same deck once the page has it (over the wire, through its reader).
  const onPage = coerceStoredCards(JSON.parse(JSON.stringify(result.pack.flashcards)));
  assert.deepEqual(onPage[2], DNA);

  // Two tiles, each still known by the index it is stored at.
  assert.deepEqual(drawnCards(onPage), [
    { card: ATP, index: 0 },
    { card: DNA, index: 2 },
  ]);
  // A copy of two, and drawing did not shorten the deck it was given.
  assert.deepEqual(copiedCards(onPage), [ATP, DNA]);
  assert.equal(onPage.length, 3);
});

test("a card with one side cleared is still drawn, counted and copied", async () => {
  const noAnswer = { question: "Half written", answer: "" };
  const noQuestion = { question: "", answer: "Only the back" };
  const deck = [ATP, noAnswer, GONE, noQuestion];
  const result = await readSharedPack("test", "abc123", clientFor(deck));
  assert.equal(result.status, "ok");
  if (result.status !== "ok") return;
  assert.equal(result.pack.cardCount, 3);
  assert.equal(sharedCardCount(deck), 3);
  assert.deepEqual(drawnCards(result.pack.flashcards).map((d) => d.index), [0, 1, 3]);
  assert.deepEqual(copiedCards(result.pack.flashcards), [ATP, noAnswer, noQuestion]);
});

test("across every column the screen, the count and the copy leave out the same slots", () => {
  let removedSomewhere = 0;
  for (const c of COLUMNS) {
    const deck = coerceStoredCards(c.value);
    const drawn = drawnCards(deck);
    // One number in three places.
    assert.equal(drawn.length, sharedCardCount(c.value), JSON.stringify(c.value));
    assert.deepEqual(copiedCards(deck), drawn.map((d) => d.card), JSON.stringify(c.value));
    // Each tile is the card at the index it carries, in stored order.
    drawn.forEach((d, n) => {
      assert.equal(d.card, deck[d.index]);
      if (n > 0) assert.ok(d.index > drawn[n - 1].index);
    });
    // What is left out has nothing on either side, and nothing else is left out.
    const shown = new Set(drawn.map((d) => d.index));
    deck.forEach((card, i) => {
      assert.equal(shown.has(i), card.question !== "" || card.answer !== "", `slot ${i} of ${JSON.stringify(c.value)}`);
    });
    if (drawn.length < deck.length) removedSomewhere++;
  }
  // The loop above proves nothing over decks with no emptied slot in them.
  assert.ok(removedSomewhere >= 30, `only ${removedSomewhere} columns hold a removed slot`);
});

// ── The page reads it with that reader and prints that deck ────────────────

const VIEW = withoutComments(src("app/share/[share_id]/SharePackView.tsx"));

test("the share page reads the pack with the reader the database column has", () => {
  const arm = VIEW.slice(
    VIEW.indexOf("if (r.ok && r.data.pack) {"),
    VIEW.indexOf("else if (!r.ok && r.status !== 404)"),
  );
  assert.ok(arm.length > 0, "the pack arm moved");

  // The whole expression, not a substring of it: `coerceStoredCards(...)` with
  // a `.filter(...)` hung off the end reads the column correctly and then
  // throws away exactly what reading it correctly was for.
  const puts = [...arm.matchAll(/setPack\(/g)];
  assert.equal(puts.length, 1, `${puts.length} calls put a pack on screen`);
  assert.equal(
    arm.slice(puts[0].index, closeParen(arm, puts[0].index + puts[0][0].length - 1)).replace(/\s+/g, " "),
    "setPack({ ...p, flashcards: coerceStoredCards(p.flashcards) })",
    "the deck a shared link hands over is not the deck the response carried",
  );

  // And the name is the reader. An alias would leave the line above reading
  // exactly as it does now.
  assert.doesNotMatch(
    VIEW,
    /(?<![\w$.])coerceCards(?![\w$])/,
    "the page still names the reader that drops a card the owner has",
  );
  // Nothing else touches the response's cards on the way in either.
  for (const m of VIEW.matchAll(/p\.flashcards\s*\.?\s*(\w*)/g)) {
    assert.equal(m[1], "", `p.flashcards.${m[1]} narrows the deck before the page has it`);
  }
});

test("the deck it counts, draws and copies is the deck less its removed slots", () => {
  // Three claims about one pack on one screen, each through lib/shared-deck.ts
  // or the count the owner's page uses. Any of them read off the bare array is
  // the empty box back: drawn, counted, or saved into a stranger's library.
  assert.match(VIEW, /t\("share\.flashcardCount", \{ count: cardsLeft\(pack\.flashcards\) \}\)/);
  assert.match(VIEW, /\{drawnCards\(pack\.flashcards\)\.map\(\(\{ card, index \}\) => \(\s*<FlashcardItem key=\{index\} question=\{card\.question\} answer=\{card\.answer\} \/>/);
  assert.match(VIEW, /flashcards: copiedCards\(pack\.flashcards\),/);
  // The three are the functions the tests above ran, not namesakes.
  assert.match(VIEW, /import \{ cardsLeft \} from "@\/lib\/pack-edit";/);
  assert.match(VIEW, /import \{ copiedCards, drawnCards \} from "@\/lib\/shared-deck";/);
  // And nothing reads the deck any other way: no bare `.length`, `.map` or
  // `.filter` hung off it, and every mention is an argument to one of the three.
  const uses = [...VIEW.matchAll(/pack\.flashcards/g)];
  assert.equal(uses.length, 3, `${uses.length} reads of pack.flashcards`);
  for (const m of VIEW.matchAll(/pack\.flashcards\s*\.\s*(\w+)/g)) {
    assert.fail(`pack.flashcards.${m[1]} reads the deck with its removed slots in it`);
  }
  for (const m of VIEW.matchAll(/(\w+)\(pack\.flashcards\)/g)) {
    assert.ok(["cardsLeft", "drawnCards", "copiedCards"].includes(m[1]), `${m[1]}(pack.flashcards)`);
  }
  assert.equal([...VIEW.matchAll(/\w+\(pack\.flashcards\)/g)].length, 3);
});

test("the server counts the deck it is handing over less its removed slots", () => {
  const lib = withoutComments(src("lib/shared-pack.ts"));
  assert.match(lib, /const cards = coerceStoredCards\(row\.flashcards\);/);
  assert.match(lib, /cardCount: cardsLeft\(cards\),/);
  assert.match(lib, /flashcards: cards,/);
  assert.match(lib, /import \{ cardsLeft \} from "@\/lib\/pack-edit";/);

  // The invitation's count is the same count, off the column it already read.
  const invite = withoutComments(src("app/api/invite/[token]/route.ts"));
  assert.match(invite, /cardCount: sharedCardCount\(invite\.pack\.flashcards\),/);
  assert.match(invite, /import \{ sharedCardCount \} from "@\/lib\/shared-deck";/);
  assert.doesNotMatch(invite, /storedCardCount/, "the invitation still counts every slot");

  // And the line painted before the scripts run is that number, not a count
  // of its own.
  const layout = withoutComments(src("app/share/[share_id]/layout.tsx"));
  assert.match(layout, /"share\.flashcardCount": share\.pack\.cardCount \}/);
});
