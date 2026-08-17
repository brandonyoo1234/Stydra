/**
 * A shared pack's cards never came back round.
 *
 * The invite screen promises "Your own spaced repetition progress — tracked
 * separately", and half of that was true. A member opening a shared pack does
 * get their own `card_progress` rows — the pack screen reads them by `pack_id`
 * and `user_id`, so the ratings save and the pack's own due count is right.
 *
 * Every screen that works across packs then dropped them. /review, /weak-spots,
 * the home and the dashboard each read the progress rows for the whole account
 * and joined them to a `packs` read filtered `.eq("user_id", …)`, and
 * `buildReviewQueue` and `ratedCardsByPack` join by pack id — so a progress row
 * whose pack is not in that list has nothing to attach to and is skipped in
 * silence. The cards a student rated Hard in their study group's pack were never
 * offered back, never appeared in weak spots, and were never counted on the
 * button that says how many are due. Spaced repetition is the one thing that has
 * to happen away from the pack screen, and for a shared pack it was the one
 * thing that didn't.
 *
 * `readStudyPacks` is the joining side made as wide as the progress side. The
 * reads are checked against a fake: what matters is which rows each request is
 * aimed at, what a caller may believe when one of them fails, and which of the
 * packs that come back the student actually owns — because the screens draw
 * those two differently and one of them decides XP.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { readStudyPacks } from "../lib/study-packs";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");
const src = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

type Pack = { id: number; title: string; created_at: string; flashcards: unknown };

/** A pack row, with only the fields a test cares about spelled out. */
function pack(id: number, created_at: string, title = `pack ${id}`): Pack {
  return { id, title, created_at, flashcards: [{ question: "q", answer: "a" }] };
}

type Asked = { table: string; columns: string; filters: [string, unknown][] };

/**
 * A read-only stand-in for the two tables this reads.
 *
 * `packs` answers by applying the filters it was given to one table rather than
 * by handing back a canned list per call, and the table knows who owns each row:
 * the `owned` fixtures belong to the student and the `joined` ones belong to
 * somebody else, which is what being joined to a pack means. Anything less is a
 * fake that cannot tell the joined read apart from the owned one — a
 * `.eq("user_id", …)` added to the joined read matches nothing in the real
 * database, and against a fake keyed on the id list alone it looks fine while
 * every shared pack quietly disappears.
 *
 * Which read failed is decided the same way, by the shape of the request rather
 * than by call order: the read naming ids is the joined one.
 */
function fakeDb(rows: {
  owned?: Pack[];
  members?: { pack_id: number }[];
  joined?: Pack[];
  errors?: { owned?: unknown; members?: unknown; joined?: unknown };
}) {
  const asked: Asked[] = [];
  const table: { owner: string; row: Pack }[] = [
    ...(rows.owned ?? []).map((row) => ({ owner: "me", row })),
    ...(rows.joined ?? []).map((row) => ({ owner: "them", row })),
  ];
  const client = {
    from(name: string) {
      return {
        select(columns: string) {
          const record: Asked = { table: name, columns, filters: [] };
          asked.push(record);
          const settle = () => {
            const e = rows.errors ?? {};
            if (name === "pack_members") {
              return { data: e.members ? null : rows.members ?? [], error: e.members ?? null };
            }
            const ids = record.filters.find(([col]) => col === "id")?.[1] as number[] | undefined;
            const owner = record.filters.find(([col]) => col === "user_id")?.[1];
            const error = (ids ? e.joined : e.owned) ?? null;
            const data = table
              .filter((p) => (ids === undefined || ids.includes(p.row.id))
                && (owner === undefined || owner === p.owner))
              .map((p) => p.row);
            return { data: error ? null : data, error };
          };
          const chain = {
            eq(col: string, val: unknown) { record.filters.push([col, val]); return chain; },
            in(col: string, val: unknown) { record.filters.push([col, val]); return chain; },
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

const read = (rows: Parameters<typeof fakeDb>[0]) =>
  readStudyPacks(fakeDb(rows).client, "me");

// ── the union ─────────────────────────────────────────────────────────

test("a pack somebody shared with you is a pack you study", () => {
  return read({
    owned: [pack(1, "2026-01-01T00:00:00.000Z")],
    members: [{ pack_id: 7 }],
    joined: [pack(7, "2026-01-02T00:00:00.000Z")],
  }).then((res) => {
    assert.deepEqual(res.rows.map((p) => p.id), [7, 1]);
    // And which is which, because the dashboard's library grid and the home
    // screen's XP are about what this student made, not what they were sent.
    assert.deepEqual([...res.sharedIds], [7]);
    assert.equal(res.complete, true);
    assert.equal(res.error, null);
  });
});

test("a joined pack arrives with its cards, not with a count", () => {
  // The dashboard used to read the joined packs as a title and a number, which
  // is the shape that made this bug: there is no finding a due card without the
  // deck it is in, so a count cannot be joined to a progress row.
  return read({
    members: [{ pack_id: 7 }],
    joined: [pack(7, "2026-01-02T00:00:00.000Z")],
  }).then((res) => {
    assert.deepEqual(res.rows[0].flashcards, [{ question: "q", answer: "a" }]);
  });
});

test("newest first, across the seam between the two reads", () => {
  // Not cosmetic: /review reads this list, and the order is what decides which
  // never-seen cards today's session introduces. The two halves are separate
  // requests, so no `.order()` the database could be asked for sorts one
  // against the other.
  return read({
    owned: [pack(1, "2026-01-01T00:00:00.000Z"), pack(2, "2026-01-05T00:00:00.000Z")],
    members: [{ pack_id: 7 }, { pack_id: 8 }],
    joined: [pack(7, "2026-01-03T00:00:00.000Z"), pack(8, "2026-01-09T00:00:00.000Z")],
  }).then((res) => {
    assert.deepEqual(res.rows.map((p) => p.id), [8, 2, 7, 1]);
  });
});

// ── what the second request asks for ──────────────────────────────────

test("both reads are the signed-in student's", () => {
  const { client, asked } = fakeDb({ owned: [], members: [] });
  return readStudyPacks(client, "me").then(() => {
    for (const record of asked) {
      assert.ok(
        record.filters.some(([col, val]) => col === "user_id" && val === "me"),
        `the ${record.table} read is not filtered to the student`,
      );
    }
  });
});

test("a pack named twice by two membership rows is asked for once", () => {
  // Every id in that list rides in the request line. A duplicate buys nothing
  // and costs width, and the width is what a 414 is made of.
  const { client, asked } = fakeDb({
    members: [{ pack_id: 7 }, { pack_id: 7 }],
    joined: [pack(7, "2026-01-02T00:00:00.000Z")],
  });
  return readStudyPacks(client, "me").then((res) => {
    const ids = asked.find((a) => a.filters.some(([col]) => col === "id"))!
      .filters.find(([col]) => col === "id")![1];
    assert.deepEqual(ids, [7]);
    assert.deepEqual(res.rows.map((p) => p.id), [7]);
  });
});

test("a membership row on your own pack doesn't hand it back twice", () => {
  // A pack counted twice is every card in it offered twice in one session, and
  // a library count one too high on a screen that says how much you've made.
  const { client, asked } = fakeDb({
    owned: [pack(1, "2026-01-01T00:00:00.000Z")],
    members: [{ pack_id: 1 }],
    joined: [pack(1, "2026-01-01T00:00:00.000Z")],
  });
  return readStudyPacks(client, "me").then((res) => {
    assert.deepEqual(res.rows.map((p) => p.id), [1]);
    // And it is not marked shared, so the home screen still counts it as this
    // student's own — which it is.
    assert.deepEqual([...res.sharedIds], []);
    assert.equal(asked.filter((a) => a.table === "packs").length, 1,
      "a request went out for a pack the owned read had already returned");
  });
});

test("no memberships costs no second request", () => {
  const { client, asked } = fakeDb({ owned: [pack(1, "2026-01-01T00:00:00.000Z")], members: [] });
  return readStudyPacks(client, "me").then((res) => {
    assert.equal(asked.filter((a) => a.table === "packs").length, 1);
    assert.deepEqual(res.rows.map((p) => p.id), [1]);
  });
});

test("a membership whose pack is gone is not a shared pack", () => {
  // Built from what came back rather than from what was asked for. A pack that
  // has since been deleted — or one RLS won't hand over — leaves an id in the
  // list and no row to go with it, and calling that shared would mark an id
  // nothing on any screen can find.
  return read({
    owned: [pack(1, "2026-01-01T00:00:00.000Z")],
    members: [{ pack_id: 7 }],
    joined: [],
  }).then((res) => {
    assert.deepEqual(res.rows.map((p) => p.id), [1]);
    assert.deepEqual([...res.sharedIds], []);
  });
});

// ── what a caller may believe ─────────────────────────────────────────

test("a failed owned read is a failure, not an empty library", () => {
  const boom = { message: "network error" };
  return read({ errors: { owned: boom }, members: [] }).then((res) => {
    assert.equal(res.error, boom);
    assert.equal(res.complete, false);
  });
});

test("a failed membership read is a failure, not a student in no study groups", () => {
  const boom = { message: "network error" };
  return read({ owned: [pack(1, "2026-01-01T00:00:00.000Z")], errors: { members: boom } })
    .then((res) => {
      assert.equal(res.error, boom);
      assert.equal(res.complete, false);
      // The owned packs still come back: the screens draw what did arrive with
      // the warning above it rather than blanking on a partial answer.
      assert.deepEqual(res.rows.map((p) => p.id), [1]);
    });
});

test("a failed joined read is a failure too", () => {
  const boom = { message: "network error" };
  return read({
    owned: [pack(1, "2026-01-01T00:00:00.000Z")],
    members: [{ pack_id: 7 }],
    errors: { joined: boom },
  }).then((res) => {
    assert.equal(res.error, boom);
    assert.equal(res.complete, false);
  });
});

test("the owned read's failure is the one reported when both fail", () => {
  // It is the one whose failure empties the screen; a membership read that also
  // fell over is the same outage said twice.
  const owned = { message: "owned" };
  const members = { message: "members" };
  return read({ errors: { owned, members } }).then((res) => {
    assert.equal(res.error, owned);
  });
});

// ── and the screens that read through it ──────────────────────────────

/**
 * The four screens that join progress rows to packs.
 *
 * Named rather than found, because the point is a screen that stops using this
 * — a fifth `.from("packs")` filtered to `user_id` beside a whole-account
 * progress read is the bug coming back, and it comes back silently.
 */
const CROSS_PACK = [
  "app/review/page.tsx",
  "app/weak-spots/page.tsx",
  "app/signed-in-home.tsx",
  "app/dashboard/page.tsx",
];

test("every screen that studies across packs gets its packs from here", () => {
  for (const rel of CROSS_PACK) {
    const code = withoutComments(src(rel));
    assert.match(code, /readStudyPacks\(supabase, /, `${rel}: reads the library some other way`);
    assert.doesNotMatch(
      code, /\.from\("packs"\)/,
      `${rel}: reads packs directly again, which is the narrower half of the join`,
    );
  }
});

test("the numbers that are a claim about what a student made stay owned-only", () => {
  // XP is the sharp one — the level, the ring and the leaderboard are computed
  // from it — so counting a pack somebody shared would let a student level up
  // by accepting an invite and rank above the person whose cards they were.
  const home = withoutComments(src("app/signed-in-home.tsx"));
  assert.match(
    home, /const packs = packsRes\.rows\.filter\(\(p\) => !packsRes\.sharedIds\.has\(p\.id\)\);/,
    "the home screen's library count and XP are no longer owned-only",
  );
  // Loose about what comes before `packs.reduce` — the write is conditional
  // now, because a library nobody could read is a `null` rather than a zero —
  // and strict about the list being reduced, which is what this is about.
  assert.match(home, /setTotalCards\([^;]*\bpacks\.reduce\(/, "XP is counted from something other than `packs`");
  // And the dashboard's library grid, which carries a Delete button per card —
  // a member has no business being offered one on somebody else's pack.
  const dash = withoutComments(src("app/dashboard/page.tsx"));
  // Named on its own line rather than filtered inside the setter, because the
  // header's "{count} total" is counted from the same list — see
  // tests/library-total-counted.test.ts. Both halves are still held: the split
  // is that filter, and the grid is drawn from the split and nothing else.
  assert.match(
    dash, /const owned = packsRes\.rows\.filter\(\(r\) => !packsRes\.sharedIds\.has\(r\.id\)\);/,
    "the dashboard's owned library is no longer owned-only",
  );
  assert.match(
    dash, /setPacks\(coerceStoredPacks\(owned\)\)/,
    "the dashboard's library grid is drawn from something other than the owned split",
  );
});

test("the two buttons that open a session count what the session will hold", () => {
  // The invariant lib/review-queue.ts states: the advertised number and the
  // screen it opens are one list. /review and /weak-spots both show the union
  // now, so the counts beside them have to be over the union too.
  const dash = withoutComments(src("app/dashboard/page.tsx"));
  assert.match(dash, /const totalDue = buildReviewQueue\(studyPacks, /);
  assert.match(dash, /const hardByPack = ratedCardsByPack\(studyPacks, /);
  const home = withoutComments(src("app/signed-in-home.tsx"));
  assert.match(home, /setDueCount\(buildReviewQueue\(packsRes\.rows as QueuePack\[\], /);
});
