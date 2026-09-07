/**
 * The pack a study group shared, which nothing would offer to work on.
 *
 * Accepting an invite is sold on four things: `growth.invite.perkQuiz` says "AI
 * quiz mode on this pack", and the perks beside it promise the deep dives, the
 * podcasts and the tutor. What the member got was the pack screen. Every screen
 * that offers to *do* something with a pack built its list from `packs` filtered
 * `.eq("user_id", …)`, so the pack they had just joined was not on any of them:
 * not in the quiz picker, not in the deep-dive picker, not in the podcast
 * picker, not in the voice tutor's subject menu — and not in the pack context
 * the shell hands the tutor either, which is worse than a missing row, because
 * there the tutor answers anyway as if it had never seen the material.
 *
 * `readOwnedAndShared` is `readStudyPacks` with the select handed back to the
 * caller: six screens want six different column lists off the same union, and
 * supabase-js types a read from the *text* of its select, so the string has to
 * stay a literal at the call site. The reads are checked against a fake — what
 * matters is that both scopes ask for the same columns, that the joined ids are
 * chunked, and what a caller may believe when one of the three reads fails.
 *
 * /knowledge is deliberately not here. Its list is the stat block a level is
 * computed from, and XP in this app is the size of the library you built.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { readOwnedAndShared } from "../lib/study-packs";
import { ID_CHUNK } from "../lib/paged";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");
const src = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

/** A picker's row: a title, a date to sort on, and a count. Never the cards. */
type Row = { id: number; title: string; created_at: string; card_count: number };

function row(id: number, created_at: string, card_count = 5): Row {
  return { id, title: `pack ${id}`, created_at, card_count };
}

type Asked = { table: string; columns: string; ids?: number[]; owner?: unknown };

/**
 * A stand-in for the two tables, driven through the caller's own builder.
 *
 * Separate from the fake in tests/study-packs.test.ts on purpose: that one
 * writes the `packs` query itself, and the thing under test here is the query
 * arriving from the call site — which columns it asks for, and whether the ids
 * it names are the chunk it was handed or the whole list.
 *
 * Ownership is a property of the fixture rather than of the request, so a read
 * that forgot `.eq("user_id", …)` and one that forgot `.in("id", …)` are both
 * visible: the first hands back somebody else's library, the second hands back
 * every pack in the table.
 */
function fakeDb(rows: {
  owned?: Row[];
  members?: { pack_id: number }[];
  joined?: Row[];
  errors?: { owned?: unknown; members?: unknown; joined?: unknown };
}) {
  const asked: Asked[] = [];
  const table: { owner: string; row: Row }[] = [
    ...(rows.owned ?? []).map((r) => ({ owner: "me", row: r })),
    ...(rows.joined ?? []).map((r) => ({ owner: "them", row: r })),
  ];
  const client = {
    from(name: string) {
      return {
        select(columns: string) {
          const record: Asked = { table: name, columns };
          asked.push(record);
          const settle = () => {
            const e = rows.errors ?? {};
            if (name === "pack_members") {
              return { data: e.members ? null : rows.members ?? [], error: e.members ?? null };
            }
            const error = (record.ids ? e.joined : e.owned) ?? null;
            const data = table
              .filter((p) => (record.ids === undefined || record.ids.includes(p.row.id))
                && (record.owner === undefined || record.owner === p.owner))
              .map((p) => p.row);
            return { data: error ? null : data, error };
          };
          const chain = {
            eq(col: string, val: unknown) {
              if (col === "user_id") record.owner = val;
              return chain;
            },
            in(col: string, val: unknown) {
              if (col === "id") record.ids = val as number[];
              return chain;
            },
            order() { return chain; },
            range: () => Promise.resolve(settle()),
          };
          return chain;
        },
      };
    },
  } as unknown as SupabaseClient;
  return { client, asked };
}

/**
 * Exactly the shape every one of the five pickers writes.
 *
 * The select is a literal here for the same reason it is one at every call
 * site: supabase-js types a read from the text of it, and a `string` variable
 * interpolated in its place parses to a `ParserError` that untypes the row.
 */
const read = (rows: Parameters<typeof fakeDb>[0]) => {
  const { client, asked } = fakeDb(rows);
  return readOwnedAndShared<Row>(client, "me", (scope) => {
    const q = client.from("packs").select("id, title, created_at, card_count");
    return "ids" in scope ? q.in("id", scope.ids) : q.eq("user_id", scope.userId);
  }).then((res) => ({ ...res, asked }));
};

// ── the union ─────────────────────────────────────────────────────────

test("a pack somebody shared with you is a pack you can be quizzed on", () => {
  return read({
    owned: [row(1, "2026-01-01T00:00:00.000Z")],
    members: [{ pack_id: 7 }],
    joined: [row(7, "2026-01-02T00:00:00.000Z")],
  }).then((res) => {
    assert.deepEqual(res.rows.map((p) => p.id), [7, 1], "the joined pack is missing from the picker");
    assert.deepEqual([...res.sharedIds], [7]);
    assert.equal(res.complete, true);
    assert.equal(res.error, null);
  });
});

test("both halves of the list are asked for the same columns", () => {
  // The sharp one for a picker. Four of the five read a card count as a column,
  // and the quiz picker will not link a pack it believes has no cards — so a
  // joined read that asked for fewer columns than the owned one puts the shared
  // pack on screen greyed out, saying it is empty, next to the classmate who
  // filled it.
  return read({
    owned: [row(1, "2026-01-01T00:00:00.000Z")],
    members: [{ pack_id: 7 }],
    joined: [row(7, "2026-01-02T00:00:00.000Z")],
  }).then((res) => {
    const packReads = res.asked.filter((a) => a.table === "packs");
    assert.equal(packReads.length, 2, "the joined packs were never read");
    assert.equal(packReads[0].columns, packReads[1].columns);
    assert.match(packReads[0].columns, /card_count/);
  });
});

test("newest first across the two reads, not owned-then-shared", () => {
  // The order is the one the query used to ask for, and it has to survive being
  // assembled from two answers: a student's newest pack is the one they are
  // studying, and on a menu read down a phone screen it is the one they mean.
  return read({
    owned: [row(1, "2026-03-01T00:00:00.000Z"), row(2, "2026-01-01T00:00:00.000Z")],
    members: [{ pack_id: 7 }, { pack_id: 8 }],
    joined: [row(7, "2026-02-01T00:00:00.000Z"), row(8, "2026-04-01T00:00:00.000Z")],
  }).then((res) => {
    assert.deepEqual(res.rows.map((p) => p.id), [8, 1, 7, 2]);
  });
});

test("the read is aimed at this student, not at everyone", () => {
  return read({
    owned: [row(1, "2026-01-01T00:00:00.000Z")],
    joined: [row(9, "2026-01-02T00:00:00.000Z")],
    members: [],
  }).then((res) => {
    assert.deepEqual(res.rows.map((p) => p.id), [1], "a pack nobody shared is on the list");
    // And with no memberships there is nothing to look up, so the third read
    // never happens: `.in("id", [])` is a round trip to learn what the empty
    // list already said.
    assert.equal(res.asked.filter((a) => a.table === "packs").length, 1);
  });
});

test("a pack you own and somehow also joined is offered once", () => {
  // A pack counted twice is a duplicate row in the picker, and on /voice-tutor
  // it is the same subject listed twice in a menu read aloud.
  return read({
    owned: [row(1, "2026-01-01T00:00:00.000Z")],
    members: [{ pack_id: 1 }],
    joined: [],
  }).then((res) => {
    assert.deepEqual(res.rows.map((p) => p.id), [1]);
    assert.deepEqual([...res.sharedIds], []);
  });
});

test("a membership whose pack is gone leaves nothing behind", () => {
  // Deleted by its owner, or held back by a policy. Either way there is no row
  // to draw, and calling it shared would mark an id nothing on screen can find.
  return read({
    owned: [],
    members: [{ pack_id: 7 }],
    joined: [],
  }).then((res) => {
    assert.deepEqual(res.rows, []);
    assert.deepEqual([...res.sharedIds], []);
    assert.equal(res.complete, true, "an owner deleting their pack is not a failed read");
  });
});

test("the joined ids ride in chunks the request line can carry", () => {
  // PostgREST takes its filters in the query string, so the id list is part of a
  // GET request line — and the failure past its limit is a 414 with no rows,
  // which on a picker reads as none of your shared packs existing.
  const members = Array.from({ length: 150 }, (_, i) => ({ pack_id: i + 1 }));
  const joined = members.map((m, i) => row(m.pack_id, `2026-01-${String((i % 28) + 1).padStart(2, "0")}T00:00:00.000Z`));
  return read({ owned: [], members, joined }).then((res) => {
    const chunks = res.asked.filter((a) => a.ids).map((a) => a.ids!.length);
    assert.deepEqual(chunks, [ID_CHUNK, 50], "the whole list went out in one request");
    assert.equal(res.rows.length, 150, "a chunk was dropped on the way back");
  });
});

// ── what a caller may believe ─────────────────────────────────────────

test("a failed owned read is not an empty library", () => {
  return read({
    owned: [],
    members: [{ pack_id: 7 }],
    joined: [row(7, "2026-01-02T00:00:00.000Z")],
    errors: { owned: { message: "nope" } },
  }).then((res) => {
    assert.equal(res.complete, false);
    assert.deepEqual(res.error, { message: "nope" });
  });
});

test("a failed membership read is not an account with nothing shared", () => {
  // The quiet one: the owned read succeeds, so the screen renders a library —
  // just without the shared packs in it, which is exactly the bug this whole
  // file is about, arriving as a failure instead of as a filter.
  return read({
    owned: [row(1, "2026-01-01T00:00:00.000Z")],
    members: [],
    errors: { members: { message: "nope" } },
  }).then((res) => {
    assert.equal(res.complete, false, "the caller has no way to know the list is short");
    assert.deepEqual(res.error, { message: "nope" });
  });
});

test("a failed joined read is reported even though the screen has packs to draw", () => {
  return read({
    owned: [row(1, "2026-01-01T00:00:00.000Z")],
    members: [{ pack_id: 7 }],
    joined: [row(7, "2026-01-02T00:00:00.000Z")],
    errors: { joined: { message: "nope" } },
  }).then((res) => {
    assert.deepEqual(res.rows.map((p) => p.id), [1]);
    assert.equal(res.complete, false);
    assert.deepEqual(res.error, { message: "nope" });
  });
});

test("the owned read's failure is the one handed back", () => {
  // Every caller renders one message, and the owned read is the one whose
  // failure empties the screen.
  return read({
    owned: [],
    members: [],
    errors: { owned: { message: "owned" }, members: { message: "members" } },
  }).then((res) => {
    assert.deepEqual(res.error, { message: "owned" });
  });
});

// ── the screens ───────────────────────────────────────────────────────

/**
 * The five, and what each of them was refusing a member.
 *
 * By name rather than by a walk over `app/`, because the point is which screens
 * offer to do something with a pack — a judgement, not a shape. A sixth that
 * needs it fails nothing here; the one that must not join this list is
 * /knowledge, and it has a test of its own below.
 */
const PICKERS: [string, string][] = [
  ["app/quiz/page.tsx", "quizzed on"],
  ["app/deepdive/page.tsx", "written about"],
  ["app/podcast/page.tsx", "turned into an episode"],
  ["app/voice-tutor/page.tsx", "asked about"],
  ["app/ai-tutor-chrome.tsx", "known to the tutor"],
];

test("every screen that offers to work on a pack reads the shared ones too", () => {
  for (const [rel, what] of PICKERS) {
    const code = withoutComments(src(rel));
    assert.match(code, /readOwnedAndShared</, `${rel}: a pack shared with the student cannot be ${what}`);
    // And the owner filter is inside the scope branch rather than beside it: a
    // `.eq("user_id", …)` left on the shared half matches nothing at all, which
    // is the same empty list arriving by a different route.
    assert.match(
      code,
      /"ids" in scope \? q\.in\("id", scope\.ids\) : q\.eq\("user_id", scope\.userId\)/,
      `${rel}: the two halves of the union are not the same query`,
    );
  }
});

test("every one of them selects the column the list is sorted on", () => {
  // `created_at` is not drawn on any of these screens. It is the order they are
  // in, and the sort happens here rather than in the query because the rows
  // arrive from two reads — so a select that drops it leaves the picker in
  // whichever order the two requests happened to finish in.
  for (const [rel] of PICKERS) {
    const code = withoutComments(src(rel));
    const at = code.indexOf('from("packs").select(');
    assert.ok(at > 0, `${rel}: no packs read to check`);
    assert.match(code.slice(at, at + 120), /created_at/, `${rel}: the picker has no order`);
  }
});

test("none of them still asks for its packs by owner alone", () => {
  for (const [rel] of PICKERS) {
    const code = withoutComments(src(rel));
    assert.equal(
      code.match(/from\("packs"\)/g)?.length, 1,
      `${rel}: a second packs read, which is where an owner filter comes back`,
    );
  }
});

test("/knowledge stays the library the student built", () => {
  // Not an oversight, and worth a test so it doesn't get "fixed" into one. This
  // screen's cards are the stat block: `xpFromCards` over the list is the XP and
  // the level. The leaderboard computes everyone's XP over `packs.user_id`, and
  // the dashboard and home screen filter `sharedIds` back out before counting —
  // so joining a big pack would level a student up here and nowhere else.
  const code = withoutComments(src("app/knowledge/page.tsx"));
  assert.match(code, /\.eq\("user_id", userId\)/, "shared packs now count towards a level");
  assert.doesNotMatch(code, /readOwnedAndShared/);
  assert.match(code, /xpFromCards/, "the reason this screen is owner-only has gone");
});

test("the shared ids are only ever received, never assembled", () => {
  // tests/paged.test.ts lets `.in("id", scope.ids)` through its unbounded-id
  // scan, and this is what that exemption rests on: the `ids` branch of
  // `PackScope` is built in exactly one place in the tree, out of the chunk
  // `fetchAllIn` hands it. A second producer is a picker naming every shared
  // pack it has in one request line.
  const made: string[] = [];
  for (const rel of [...PICKERS.map(([f]) => f), "lib/study-packs.ts", "app/profile/page.tsx"]) {
    for (const m of withoutComments(src(rel)).matchAll(/\{ ids: [^}]*\}/g)) made.push(`${rel}: ${m[0]}`);
  }
  assert.deepEqual(made, [
    // The declaration, which is the union's own definition and not a value.
    "lib/study-packs.ts: { ids: number[] }",
    "lib/study-packs.ts: { ids: chunk }",
  ]);
  assert.match(
    withoutComments(src("lib/study-packs.ts")),
    /fetchAllIn<T, number>\(sharedIds, \(chunk\) => build\(\{ ids: chunk \}\), "id"\)/,
    "the chunk handed to the caller is no longer a chunk",
  );
});
