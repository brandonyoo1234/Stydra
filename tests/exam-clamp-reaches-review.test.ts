/**
 * The exam clamp has to reach the screen where the ratings actually happen.
 *
 * `clampToExam` is tested on its own in tests/spaced-repetition.test.ts. This
 * file is about the wiring, because the rule is worth nothing on a helper
 * nobody calls: the pack screen holds one exam date in state and passes it
 * straight down, but `/review` and `/weak-spots` rate cards from every pack in
 * the library at once, so they need a lookup — and ReviewSession.tsx says so
 * itself, in the comment above the write: "this one, the daily review, is where
 * most ratings actually happen."
 *
 * Two contracts, and the second is the one worth a test of its own.
 *
 * `readExamDates` answers a Map and never rejects. It sits inside the same
 * `Promise.all` as the packs and progress reads, and a rejection there takes
 * the queue down with it — a blank study screen because an exam date was
 * missing is a strictly worse trade than no clamp.
 *
 * And a failed exam read must never raise `loadFailed`. Every other read on
 * those two pages decides what is *in* the session, so a short one is a queue
 * that lies and the banner is correct. This one doesn't: a pack that didn't get
 * its date gets today's interval on cards that were in the queue anyway. Wiring
 * it into `setLoadFailed` would put "We couldn't load this" — and the Retry that
 * throws the session away — over a queue that loaded perfectly.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readExamDates } from "../lib/exam-dates";
import { src } from "./source-scan";

/** Enough of a PostgREST client for `fetchAllRows`, over a fixed set of rows. */
function client(rows: unknown[] | null, error: unknown = null) {
  const q = {
    select: () => q,
    eq: () => q,
    order: () => q,
    range: () => Promise.resolve({ data: rows, error }),
  };
  return { from: () => q } as never;
}

test("the dates come back keyed by pack", async () => {
  const map = await readExamDates(client([
    { pack_id: 7, exam_date: "2026-07-08" },
    { pack_id: 9, exam_date: "2026-12-01" },
  ]), "u1");
  assert.equal(map.get(7), "2026-07-08");
  assert.equal(map.get(9), "2026-12-01");
  assert.equal(map.size, 2);
});

test("a full timestamp is read down to the day the column was written as", async () => {
  // Same reason as everywhere else that reads a date out of this database: the
  // repo holds migration snippets, not the schema, so the column can come back
  // as a timestamp. `dayKey` takes the first ten characters and the clamp
  // counts local days from there.
  const map = await readExamDates(client([
    { pack_id: 1, exam_date: "2026-07-08T00:00:00+00:00" },
  ]), "u1");
  assert.equal(map.get(1), "2026-07-08");
});

test("a date nothing can parse is left out rather than carried as an empty string", async () => {
  // `clampToExam` would ignore it either way — `getDaysUntilExam` answers 0 and
  // the `left > 0` gate hands the ladder straight back — but a Map that only
  // holds real day keys is one a caller cannot mistake "" in for a date set.
  const map = await readExamDates(client([
    { pack_id: 1, exam_date: "not a date" },
    { pack_id: 2, exam_date: "" },
    { pack_id: 3, exam_date: "2026-07-08" },
  ]), "u1");
  assert.deepEqual([...map], [[3, "2026-07-08"]]);
});

test("a failed read is an empty Map, not a rejection", async () => {
  // The `Promise.all` case. supabase-js reports a dropped connection in
  // `error` rather than by throwing, so this is the arm that actually fires in
  // production; the throwing client below is the unexpected one.
  const quiet = console.error;
  console.error = () => {};
  try {
    assert.equal((await readExamDates(client(null, { message: "down" }), "u1")).size, 0);
    const throws = { from() { throw new Error("no network"); } } as never;
    assert.equal((await readExamDates(throws, "u1")).size, 0);
  } finally {
    console.error = quiet;
  }
});

test("both study screens pass the dates to the session", () => {
  for (const rel of ["app/review/page.tsx", "app/weak-spots/page.tsx"]) {
    const code = src(rel);
    // /review starts its reads on the stored session's id, beside the session
    // check, so there the id is the `uid` its reads are handed
    // (tests/review-load.test.ts is what ties that to the confirmed student).
    // And there it is `readExamDatesResult`, the same read with whether it
    // worked, which a quiet re-read needs to keep the dates it already has
    // (tests/review-quiet-exam-dates.test.ts).
    assert.match(code, /readExamDates(?:Result)?\(supabase, (?:userData\.user\.id|uid)\)/,
      `${rel} should read the exam dates`);
    assert.match(code, /examDates=\{examDates\}/,
      `${rel} reads the dates and has to hand them to <ReviewSession>, or the clamp stops at the read`);
  }
  // Through `gradeQueuedCard`, which is `gradeCard` with the card's own due
  // date added (tests/weak-spots-due.test.ts); the exam date goes in unchanged.
  assert.match(src("components/ReviewSession.tsx"), /gradeQueuedCard\(\s*card, ease, new Date\(\), examDates\?\.get\(card\.packId\) \?\? null,\s*\)/,
    "the session's write is where the clamp is applied — see lib/spaced-repetition.ts");
});

test("a failed exam read never raises the banner that stops a session", () => {
  // Read rather than rendered, the same way tests/failed-read-study.test.ts
  // checks this family of wiring. The two pages set `loadFailed` from one
  // expression each, and the exam read must not be in it.
  for (const rel of ["app/review/page.tsx", "app/weak-spots/page.tsx"]) {
    const code = src(rel);
    const calls = [...code.matchAll(/setLoadFailed\(([^;]*?)\);/g)].map((m) => m[1]);
    assert.ok(calls.length > 0, `${rel}: no setLoadFailed found — has the screen been rewritten?`);
    for (const arg of calls) {
      assert.doesNotMatch(arg, /exam/i,
        `${rel}: setLoadFailed(${arg.trim()}) folds the exam read into the load failure. ` +
        "A missing exam date costs a longer interval on cards that are in the queue either way; " +
        "it must not put a Retry over a queue that loaded.");
    }
  }
});
