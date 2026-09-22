/**
 * The one thing a shared link ever says back to the person who sent it.
 *
 * A pack pasted into a group chat pays its sender nothing. Save makes the
 * reader a fork — a new `packs` row of their own — so the original never
 * moves, `pack_members` belongs to the other loop and a share link can never
 * touch it, and the sender is left with silence whether four people opened the
 * link or nobody did. `share_opens` is a count and a sentence, and that is the
 * entire feature.
 *
 * Which means the number has exactly one job: to be true. Everything below is
 * about the ways it could quietly stop being true —
 *
 *  - by counting the sender. You paste your own link and immediately open it
 *    to check it worked, and a counter that takes that is a number about
 *    yourself. The route is the only place that knows who is reading, so that
 *    is where the exclusion has to live and that is where it is pinned.
 *  - by being a number when we do not know. The column does not exist yet;
 *    today every read of it fails. A failed read that returned 0 would draw
 *    "opened 0 times" on every pack in the app, which is a claim, and a false
 *    one. It returns null, and null draws nothing.
 *  - by costing something. The read is latched off after the first miss, so a
 *    database where the statement is never run pays one failed query per
 *    process and not one per visitor.
 *  - by leaking. It is the sender's number. A stranger holding the link is
 *    never told it.
 */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";

import { countShareOpen, readShareOpens, forgetShareOpensColumn } from "../lib/shared-pack";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

type Row = Record<string, unknown>;
type Result = { data: Row[] | null; error: PostgrestError | null };

const err = (code: string, message = code): PostgrestError =>
  ({ code, message, details: "", hint: "" }) as PostgrestError;

/** The column is not there. Both spellings: Postgres's and PostgREST's cache's. */
const NO_COLUMN = err("42703", `column packs.share_opens does not exist`);
const NO_COLUMN_CACHED = err("PGRST204", "Could not find the 'share_opens' column of 'packs'");

/**
 * A Supabase whose `packs` select and update both answer from a script, and
 * which writes down every query it was asked to run.
 *
 * Both verbs, because this feature is a read *and* a write and the interesting
 * failures are in the seam between them — a write that fires after a read that
 * found nothing, a write that names a column the read already proved is gone.
 */
function fakeClient(script: { select: Result[]; update?: Result[] }) {
  const selects: { columns: string; filters: [string, unknown][]; limit?: number }[] = [];
  const updates: { values: Row; filters: [string, unknown][] }[] = [];
  let nextSelect = 0;
  let nextUpdate = 0;

  const answer = (queue: Result[], i: number): Result =>
    queue[Math.min(i, queue.length - 1)] ?? { data: null, error: null };

  const client = {
    from(table: string) {
      assert.equal(table, "packs", `the counter read ${table}`);
      return {
        select(columns: string) {
          const seen = { columns, filters: [] as [string, unknown][], limit: undefined as number | undefined };
          selects.push(seen);
          const at = nextSelect++;
          const chain = {
            eq(col: string, val: unknown) { seen.filters.push([col, val]); return chain; },
            limit(n: number) { seen.limit = n; return chain; },
            then: (res: (v: Result) => unknown) => Promise.resolve(answer(script.select, at)).then(res),
          };
          return chain;
        },
        update(values: Row) {
          const seen = { values, filters: [] as [string, unknown][] };
          updates.push(seen);
          const at = nextUpdate++;
          const chain = {
            eq(col: string, val: unknown) { seen.filters.push([col, val]); return chain; },
            then: (res: (v: Result) => unknown) =>
              Promise.resolve(answer(script.update ?? [{ data: null, error: null }], at)).then(res),
          };
          return chain;
        },
      };
    },
  } as unknown as SupabaseClient;

  return { client, selects, updates };
}

// The latch is module state, so every case starts from "we have not learned
// anything yet" — otherwise the first missing-column case in this file would
// silently answer every case after it.
beforeEach(forgetShareOpensColumn);

// ── the number ───────────────────────────────────────────────────────────────

test("a count comes back for the one pack behind the link", async () => {
  const { client, selects } = fakeClient({ select: [{ data: [{ share_opens: 4 }], error: null }] });

  assert.equal(await readShareOpens("test", "abc123", client), 4);
  assert.deepEqual(selects[0].filters, [["share_id", "abc123"]]);
  // limit(2), for the reason the pack read uses it: a share id matching two
  // rows has no right answer, and a count read off whichever row PostgREST
  // happened to return first is a number about a pack the owner isn't looking
  // at. Not .single(), which answers "none" and "more than one" the same way.
  assert.equal(selects[0].limit, 2);
});

test("a share id behind no pack, or two, has no count", async () => {
  for (const data of [[], [{ share_opens: 1 }, { share_opens: 9 }]]) {
    forgetShareOpensColumn();
    const { client } = fakeClient({ select: [{ data, error: null }] });
    assert.equal(await readShareOpens("test", "abc123", client), null, `${data.length} rows produced a count`);
  }
});

test("only a whole, countable number is a count", async () => {
  // The column's default is 0 and nothing but this feature writes it, so
  // anything else means the column is not what this thinks it is. "No number"
  // is then the only safe answer: the panel's whole claim is that the number
  // can be believed.
  for (const value of [null, undefined, -1, 2.5, "7", NaN, {}, true]) {
    forgetShareOpensColumn();
    const { client } = fakeClient({ select: [{ data: [{ share_opens: value }], error: null }] });
    assert.equal(
      await readShareOpens("test", "abc123", client),
      null,
      `${JSON.stringify(value)} was accepted as a count`,
    );
  }
  forgetShareOpensColumn();
  const zero = fakeClient({ select: [{ data: [{ share_opens: 0 }], error: null }] });
  assert.equal(await readShareOpens("test", "abc123", zero.client), 0, "a real zero is a real count");
});

test("a share id too long to be one never becomes a query", async () => {
  const { client, selects } = fakeClient({ select: [{ data: [{ share_opens: 4 }], error: null }] });
  assert.equal(await readShareOpens("test", "x".repeat(65), client), null);
  assert.equal(await readShareOpens("test", "", client), null);
  assert.equal(selects.length, 0, "an unbounded share id was sent to the database");
});

test("no credentials is not a count", async () => {
  assert.equal(await readShareOpens("test", "abc123", null), null);
});

// ── the column that isn't there ──────────────────────────────────────────────

test("the missing column is learned once and never asked about again", async () => {
  for (const missing of [NO_COLUMN, NO_COLUMN_CACHED]) {
    forgetShareOpensColumn();
    const { client, selects } = fakeClient({ select: [{ data: null, error: missing }] });

    assert.equal(await readShareOpens("test", "abc123", client), null, `${missing.code} produced a count`);
    assert.equal(await readShareOpens("test", "def456", client), null);
    assert.equal(await readShareOpens("test", "ghi789", client), null);
    // One query for the life of the process, not one per visitor to every
    // shared link in the app. This is the whole cost of shipping the feature
    // before the statement behind it is run.
    assert.equal(selects.length, 1, `${missing.code} was asked about ${selects.length} times`);
  }
});

test("an outage teaches it nothing", async () => {
  // A timeout or a policy denial says nothing about the schema. Latching on
  // one would switch the counter off for the life of the instance over a blip
  // — and on a database that does have the column, silently and for good.
  const { client, selects } = fakeClient({
    select: [{ data: null, error: err("57014", "canceling statement due to statement timeout") },
             { data: [{ share_opens: 3 }], error: null }],
  });

  assert.equal(await readShareOpens("test", "abc123", client), null);
  assert.equal(await readShareOpens("test", "abc123", client), 3, "one failed query switched the counter off");
  assert.equal(selects.length, 2);
});

// ── counting one ─────────────────────────────────────────────────────────────

test("an open is one more than what was there, against the same link", async () => {
  const { client, updates } = fakeClient({ select: [{ data: [{ share_opens: 4 }], error: null }] });

  await countShareOpen("test", "abc123", client);
  assert.equal(updates.length, 1);
  assert.deepEqual(updates[0].values, { share_opens: 5 });
  assert.deepEqual(updates[0].filters, [["share_id", "abc123"]], "the write was not scoped to the link");
});

test("nothing is written when there was nothing to add to", async () => {
  // Read-then-write, so every reason the read has no answer is a reason not to
  // write: a missing column, a share id behind no pack, an outage. A write
  // that guessed a starting point would invent a number, and the one thing
  // this number has to be is true.
  for (const select of [
    { data: null, error: NO_COLUMN },
    { data: [], error: null },
    { data: null, error: err("57014", "timeout") },
    { data: [{ share_opens: "not a number" }], error: null },
  ] as Result[]) {
    forgetShareOpensColumn();
    const { client, updates } = fakeClient({ select: [select] });
    await countShareOpen("test", "abc123", client);
    assert.equal(updates.length, 0, `a write followed ${JSON.stringify(select.error?.code ?? select.data)}`);
  }
});

test("a write that finds the column gone stops the reads too", async () => {
  // The read goes to Postgres and the write's payload goes through PostgREST's
  // schema cache, so there is a window either side of a migration where one
  // sees the column and the other does not. Whichever half finds out, the
  // feature turns itself off.
  const { client, selects } = fakeClient({
    select: [{ data: [{ share_opens: 4 }], error: null }],
    update: [{ data: null, error: NO_COLUMN_CACHED }],
  });

  await countShareOpen("test", "abc123", client);
  assert.equal(selects.length, 1);
  assert.equal(await readShareOpens("test", "abc123", client), null);
  assert.equal(selects.length, 1, "the read kept asking after the write proved the column is gone");
});

test("counting never throws, whatever the database says", async () => {
  // It runs after the response, on the request that hands a stranger their
  // friend's cards. There is no screen it is allowed to take down.
  for (const select of [{ data: null, error: NO_COLUMN }, { data: [{ share_opens: 1 }], error: null }] as Result[]) {
    forgetShareOpensColumn();
    const { client } = fakeClient({ select: [select], update: [{ data: null, error: err("42501", "permission denied") }] });
    await countShareOpen("test", "abc123", client);
  }
  await countShareOpen("test", "abc123", null);
});

// ── whose number it is ───────────────────────────────────────────────────────

const ROUTE = "app/api/share/[share_id]/route.ts";
const ROUTE_SRC = withoutComments(src(ROUTE));

test("the sender's own visit is not an open", async () => {
  // The sentence this number is drawn under is "Your link has been opened", so
  // the sender is the one reader who must not be in it — and opening your own
  // link is what you do the second after you paste it. The route is the only
  // place that can tell, because it is the only place holding both a verified
  // reader id and the owner column, so the exclusion is pinned where it lives.
  assert.match(
    ROUTE_SRC,
    /if \(!owner\) countLater\(share_id\);/,
    `${ROUTE} no longer skips the count for the pack's own author`,
  );
  // And the branch that cannot identify the reader counts, unguarded, because
  // the classmate with no account is the reader this page exists for — and
  // because a reader who is nobody cannot be the owner.
  assert.equal(
    ROUTE_SRC.split("countLater(share_id);").length - 1, 2,
    `${ROUTE} counts an open somewhere other than its two reader branches`,
  );
  assert.match(
    ROUTE_SRC, /\n\s*countLater\(share_id\);/,
    `${ROUTE} no longer counts a reader it could not identify`,
  );
});

test("a stranger holding the link is never told the number", () => {
  // It is the sender's feedback, not a public stat on somebody's notes.
  assert.match(
    ROUTE_SRC,
    /\.\.\.\(owner \? \{ opens: await readShareOpens\("share-api", share_id\) \} : \{\}\)/,
    `${ROUTE} no longer confines the open count to the pack's own author`,
  );
});
