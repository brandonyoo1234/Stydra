/**
 * readSharedPack — the one read behind a share link.
 *
 * Three server surfaces answer for one shared link (the page's metadata, the
 * OG image, the API route) and they had three copies of this read. One of them
 * used the publishable key, which RLS denies on `packs`, so the link-preview
 * image — the whole reason a share is worth anything — rendered its "no such
 * pack" fallback for every link ever pasted.
 *
 * The cases below are about the three answers staying distinguishable: a pack,
 * no such pack, and "we couldn't find out". The last one used to collapse into
 * the second, which tells a first-time visitor their friend's pack doesn't
 * exist because a query timed out.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";
import { cardsLeft } from "../lib/pack-edit";
import { readSharedPack } from "../lib/shared-pack";

type Row = Record<string, unknown>;

/** A client whose packs select resolves to the given rows or error. */
function fakeClient(result: { data: Row[] | null; error: PostgrestError | null }) {
  const seen: {
    table?: string;
    columns?: string;
    filters: [string, unknown][];
    limit?: number;
  } = { filters: [] };

  const client = {
    from(table: string) {
      seen.table = table;
      return {
        select(columns: string) {
          seen.columns = columns;
          const chain = {
            eq(col: string, val: unknown) {
              seen.filters.push([col, val]);
              return chain;
            },
            limit(n: number) {
              seen.limit = n;
              return chain;
            },
            then: (res: (v: typeof result) => unknown) => Promise.resolve(result).then(res),
          };
          return chain;
        },
      };
    },
  } as unknown as SupabaseClient;

  return { client, seen };
}

const ok = (data: Row[]) => fakeClient({ data, error: null });

const OWNER = "22222222-2222-4222-8222-222222222222";

const CARDS = [
  { question: "What is 2+2?", answer: "4" },
  { question: "Capital of Peru?", answer: "Lima" },
];

test("one row is the pack, scoped to the share id", async () => {
  const { client, seen } = ok([{ id: 7, user_id: OWNER, title: "Cell Biology", flashcards: CARDS }]);
  const result = await readSharedPack("test", "abc123", client);

  assert.equal(result.status, "ok");
  assert.equal(seen.table, "packs");
  assert.deepEqual(seen.filters, [["share_id", "abc123"]]);
  if (result.status !== "ok") return;
  // Whole, not field by field: a shape that grows a field nobody meant to send
  // is the thing this catches. `ownerId` is the pack's author, kept for the one
  // caller that compares it against a verified reader — see
  // tests/own-pack-is-not-offered-back.test.ts for where it goes and where it
  // may not.
  //
  // A row without a guide or concepts is a pack with neither, not a failure:
  // most packs made before either existed look like this one.
  assert.deepEqual(result.pack, {
    id: 7,
    title: "Cell Biology",
    cardCount: 2,
    flashcards: CARDS,
    studyGuide: [],
    keyConcepts: [],
    ownerId: OWNER,
  });
});

test("the guide and concepts come back too, through the same readers as a generated pack", async () => {
  // Save on the share page copies both into the reader's account, and it copies
  // what this returns — so what this returns has to be something /pack/[id] can
  // draw. A step with no content and a concept that is a bare string are what a
  // model gets wrong; they are dropped here, the way `coercePack` drops them.
  const { client, seen } = ok([{
    id: 7,
    user_id: OWNER,
    title: "Cell Biology",
    flashcards: CARDS,
    study_guide: [{ step: 1, heading: "Cells", content: "The unit of life." }, { heading: "No content" }],
    key_concepts: [{ term: "Mitosis", definition: "Cell division." }, "junk"],
  }]);
  const result = await readSharedPack("test", "abc123", client);

  assert.match(seen.columns ?? "", /\bstudy_guide\b/);
  assert.match(seen.columns ?? "", /\bkey_concepts\b/);
  assert.equal(result.status, "ok");
  if (result.status !== "ok") return;
  assert.deepEqual(result.pack.studyGuide, [{ step: 1, heading: "Cells", content: "The unit of life." }]);
  assert.deepEqual(result.pack.keyConcepts, [{ term: "Mitosis", definition: "Cell division." }]);
});

test("it reads two rows so it can tell 'none' from 'more than one'", async () => {
  // .single() answers both with the same PGRST116. limit(2) is the whole
  // mechanism for keeping them apart, so it's worth asserting.
  const { client, seen } = ok([{ id: 7, title: "T", flashcards: [] }]);
  await readSharedPack("test", "abc123", client);
  assert.equal(seen.limit, 2);
});

test("an unknown share id is missing, not unavailable", async () => {
  const { client } = ok([]);
  assert.deepEqual(await readSharedPack("test", "nope", client), { status: "missing" });
});

test("two packs behind one link is missing — neither row is the right one", async () => {
  const { client } = ok([
    { id: 1, title: "Mine", flashcards: CARDS },
    { id: 2, title: "Someone else's", flashcards: CARDS },
  ]);
  assert.deepEqual(await readSharedPack("test", "collision", client), { status: "missing" });
});

test("a failed read is unavailable, so the page doesn't call a live link dead", async () => {
  const { client } = fakeClient({
    data: null,
    error: { message: "timeout", details: "", hint: "", code: "57014" } as PostgrestError,
  });
  assert.deepEqual(await readSharedPack("test", "abc123", client), { status: "unavailable" });
});

test("no service credentials is unavailable, not missing", async () => {
  // An explicit null is a test saying "the environment has no key" — the case
  // that used to make every share page announce the pack was gone.
  assert.deepEqual(await readSharedPack("test", "abc123", null), { status: "unavailable" });
});

test("an empty or oversized share id never becomes a query", async () => {
  const { client, seen } = ok([]);
  assert.deepEqual(await readSharedPack("test", "", client), { status: "missing" });
  assert.deepEqual(await readSharedPack("test", "x".repeat(65), client), { status: "missing" });
  assert.equal(seen.table, undefined);
});

test("a title that isn't a string comes back empty rather than [object Object]", async () => {
  // Titles are model output. One stored as an object rendered as
  // "[object Object]" in a preview card, and threw "Objects are not valid as a
  // React child" inside the image route — a wrong preview became no preview.
  const { client } = ok([{ id: 7, title: { text: "Cell Biology" }, flashcards: CARDS }]);
  const result = await readSharedPack("test", "abc123", client);

  assert.equal(result.status, "ok");
  if (result.status !== "ok") return;
  assert.equal(result.pack.title, "");
});

test("a numeric title is kept — a pack named 1984 is a pack named 1984", async () => {
  const { client } = ok([{ id: 7, title: 1984, flashcards: [] }]);
  const result = await readSharedPack("test", "abc123", client);

  assert.equal(result.status, "ok");
  if (result.status !== "ok") return;
  assert.equal(result.pack.title, "1984");
});

test("a flashcards column that isn't a list counts zero instead of throwing", async () => {
  const { client } = ok([{ id: 7, title: "Cell Biology", flashcards: "not a list" }]);
  const result = await readSharedPack("test", "abc123", client);

  assert.equal(result.status, "ok");
  if (result.status !== "ok") return;
  assert.equal(result.pack.cardCount, 0);
  assert.deepEqual(result.pack.flashcards, []);
});

test("the count matches the cards it hands back", async () => {
  // The count and the deck came from two different expressions before this,
  // and the OG image's count disagreed with the page's for the same pack.
  const { client } = ok([
    { id: 7, title: "Mixed", flashcards: [CARDS[0], "junk", { question: "Q" }] },
  ]);
  const result = await readSharedPack("test", "abc123", client);

  assert.equal(result.status, "ok");
  if (result.status !== "ok") return;
  // Every slot comes back, and the count is the slots that hold something:
  // "junk" reads as a slot with nothing on either side, which is what a
  // removed card is, and a card with only a question is still a card.
  assert.equal(result.pack.flashcards.length, 3);
  assert.equal(result.pack.cardCount, 2);
  assert.equal(result.pack.cardCount, cardsLeft(result.pack.flashcards));
});
