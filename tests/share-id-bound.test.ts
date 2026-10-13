/**
 * A share link cannot be killed by copying its id onto another pack.
 *
 * A share id is public: it is the link. And `packs.share_id` is a column an
 * owner writes on their own row from the browser, with no unique index behind
 * it. So a student who had opened somebody's link could write that same id
 * onto a pack of their own, and from then on the reader found two rows, could
 * not say which was meant, and answered "not available" to everyone — while
 * the sharer's own pack page went on saying the link was live.
 *
 * An id minted now starts with the number of the pack it was minted for, and
 * the reader asks for that row and no other. A copy on another pack is then a
 * row the question never reaches.
 *
 * The store below is a real one in the only sense that matters here: it holds
 * rows and applies every filter it is given. A fake that answers from a script
 * would pass with the filter written down and never applied.
 */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";

import { boundPackId, newShareId } from "../lib/share-link";
import {
  countShareOpen,
  forgetShareOpensColumn,
  readShareOpens,
  readSharedPack,
} from "../lib/shared-pack";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

type Row = Record<string, unknown>;
type Filter = [string, unknown];

function store(rows: Row[]) {
  const selects: { filters: Filter[]; limit?: number }[] = [];
  const updates: { values: Row; filters: Filter[]; touched: number[] }[] = [];
  const matching = (filters: Filter[]) =>
    rows.filter((row) => filters.every(([col, val]) => row[col] === val));

  const client = {
    from(table: string) {
      assert.equal(table, "packs");
      return {
        select() {
          const seen = { filters: [] as Filter[], limit: undefined as number | undefined };
          selects.push(seen);
          const chain = {
            eq(col: string, val: unknown) { seen.filters.push([col, val]); return chain; },
            limit(n: number) { seen.limit = n; return chain; },
            then: (res: (v: { data: Row[]; error: null }) => unknown) =>
              Promise.resolve({
                data: matching(seen.filters).slice(0, seen.limit ?? Infinity).map((r) => ({ ...r })),
                error: null,
              }).then(res),
          };
          return chain;
        },
        update(values: Row) {
          const seen = { values, filters: [] as Filter[], touched: [] as number[] };
          updates.push(seen);
          const chain = {
            eq(col: string, val: unknown) { seen.filters.push([col, val]); return chain; },
            then: (res: (v: { data: null; error: null }) => unknown) => {
              for (const row of matching(seen.filters)) {
                Object.assign(row, values);
                seen.touched.push(row.id as number);
              }
              return Promise.resolve({ data: null, error: null }).then(res);
            },
          };
          return chain;
        },
      };
    },
  } as unknown as SupabaseClient;

  return { client, selects, updates, rows };
}

const pack = (id: number, shareId: string | null, title: string, opens = 0): Row => ({
  id,
  user_id: `owner-of-${id}`,
  title,
  flashcards: [{ question: `q${id}`, answer: `a${id}` }],
  study_guide: [],
  key_concepts: [],
  share_id: shareId,
  share_opens: opens,
});

const RANDOM = "[0-9abcdefghjkmnpqrstvwxyz]{12}";
const LEGACY = "0123456789ab";

beforeEach(forgetShareOpensColumn);

test("a minted id starts with its pack's own id and reads back to it", () => {
  for (const packId of [1, 7, 4102, 987654321]) {
    const id = newShareId(packId);
    assert.match(id, new RegExp(`^${packId}-${RANDOM}$`));
    assert.equal(boundPackId(id), packId);
    assert.ok(id.length <= 64, "the reader refuses anything over 64 characters");
  }
});

test("an id is not minted for something that is not a pack", () => {
  for (const bad of [0, -3, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1, Infinity]) {
    assert.throws(() => newShareId(bad), `${bad} was given a share id`);
  }
});

test("only the minted shape names a pack", () => {
  const tail = "0123456789ab";
  const hostile: [string, string][] = [
    ["pack zero", `0-${tail}`],
    ["a leading zero", `07-${tail}`],
    ["no pack id", `-${tail}`],
    ["a short tail", "12-short"],
    ["eleven characters", `12-${tail.slice(1)}`],
    ["thirteen characters", `12-${tail}0`],
    ["an exponent", `1e3-${tail}`],
    ["a seventeen-digit id", `12345678901234567-${tail}`],
    ["a sixteen-digit id no number can hold", `9999999999999999-${tail}`],
    ["uppercase", `12-0123456789AB`],
    ["a letter left out of the alphabet", `12-0123456789ai`],
    ["a legacy twelve-character id", LEGACY],
    ["an older base-36 id", "k3x9z0q"],
    ["a second hyphen", `12-3-${tail}`],
    ["a hyphen in the tail", `12-012345-789ab`],
    ["a sign", `+12-${tail}`],
    ["a space before", ` 12-${tail}`],
    ["a newline after", `12-${tail}\n`],
    ["a prefix before", `x12-${tail}`],
    ["a decimal", `12.0-${tail}`],
    ["nothing", ""],
  ];
  for (const [what, id] of hostile) {
    assert.equal(boundPackId(id), null, `${what} (${JSON.stringify(id)}) was read as a pack id`);
  }
});

test("a copy of the id on another pack does not dead-link the share page", async () => {
  const id = newShareId(7);
  const { client, selects } = store([pack(7, id, "Mine"), pack(9, id, "A copy")]);

  const result = await readSharedPack("probe", id, client);

  assert.equal(result.status, "ok");
  assert.ok(result.status === "ok");
  assert.equal(result.pack.id, 7);
  assert.equal(result.pack.title, "Mine");
  assert.equal(result.pack.ownerId, "owner-of-7");
  assert.deepEqual(selects[0].filters, [["share_id", id], ["id", 7]]);
});

test("the copy cannot crowd the true row out by coming first", async () => {
  const id = newShareId(7);
  const { client } = store([pack(3, id, "Copy"), pack(5, id, "Copy"), pack(7, id, "Mine")]);
  const result = await readSharedPack("probe", id, client);
  assert.ok(result.status === "ok");
  assert.equal(result.pack.id, 7);
});

test("an id sitting only on a pack it was not minted for opens nothing", async () => {
  const id = newShareId(7);
  // The owner of 7 stopped sharing; somebody else still carries the string.
  const { client } = store([pack(7, null, "Mine"), pack(9, id, "A copy")]);
  assert.deepEqual(await readSharedPack("probe", id, client), { status: "missing" });
});

test("the opens read is about the pack the id was minted for", async () => {
  const id = newShareId(7);
  const { client, selects } = store([pack(9, id, "A copy", 50), pack(7, id, "Mine", 4)]);
  assert.equal(await readShareOpens("probe", id, client), 4);
  assert.deepEqual(selects[0].filters, [["share_id", id], ["id", 7]]);
});

test("an open is counted on one row, the pack the id was minted for", async () => {
  const id = newShareId(7);
  const { client, updates, rows } = store([pack(9, id, "A copy", 50), pack(7, id, "Mine", 4)]);

  await countShareOpen("probe", id, client);

  assert.equal(updates.length, 1);
  assert.deepEqual(updates[0].filters, [["share_id", id], ["id", 7]]);
  assert.deepEqual(updates[0].touched, [7]);
  assert.equal(rows.find((r) => r.id === 7)?.share_opens, 5);
  assert.equal(rows.find((r) => r.id === 9)?.share_opens, 50, "the copy's counter moved");
});

test("a link from before this keeps resolving exactly as it did", async () => {
  const one = store([pack(7, LEGACY, "Mine", 2), pack(9, "zzzzzzzzzzzz", "Other")]);
  const result = await readSharedPack("probe", LEGACY, one.client);
  assert.ok(result.status === "ok");
  assert.equal(result.pack.id, 7);
  assert.deepEqual(one.selects[0].filters, [["share_id", LEGACY]], "a legacy id grew a filter");
  assert.equal(one.selects[0].limit, 2);

  assert.equal(await readShareOpens("probe", LEGACY, one.client), 2);
  await countShareOpen("probe", LEGACY, one.client);
  assert.deepEqual(one.updates[0].filters, [["share_id", LEGACY]]);
  assert.equal(one.rows[0].share_opens, 3);
});

test("a legacy id on two packs still has no right answer", async () => {
  const two = store([pack(7, LEGACY, "Mine", 2), pack(9, LEGACY, "A copy", 9)]);
  assert.deepEqual(await readSharedPack("probe", LEGACY, two.client), { status: "missing" });
  assert.equal(await readShareOpens("probe", LEGACY, two.client), null);
  await countShareOpen("probe", LEGACY, two.client);
  assert.equal(two.updates.length, 0, "an open was counted on a link that resolves to nothing");
});

test("a string that only looks bound is asked for as it is written", async () => {
  // Nothing mints these, but an owner can write any string to their own row.
  // It is their pack and their link; what it must never do is reach a row by
  // number.
  const odd = "07-0123456789ab";
  const { client, selects } = store([pack(7, "elsewhere", "Seven"), pack(9, odd, "Nine")]);
  const result = await readSharedPack("probe", odd, client);
  assert.ok(result.status === "ok");
  assert.equal(result.pack.id, 9);
  assert.deepEqual(selects[0].filters, [["share_id", odd]]);
});

test("the pack page mints the id for the pack it then writes it to", () => {
  // The two halves have to name the same row: an id minted for one pack and
  // written to another is a link that opens nothing, to a sharer who has just
  // been shown it.
  const page = withoutComments(src("app/pack/[id]/page.tsx"));
  const mints = page.match(/newShareId\(([^)]*)\)/g) ?? [];
  assert.deepEqual(mints, ["newShareId(pack.id)"]);
  assert.match(page, /writeShareId\(supabase, pack\.id, userId, shareId\)/);
});
