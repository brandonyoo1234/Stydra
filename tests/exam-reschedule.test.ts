/**
 * The exam date typed after the pack was studied.
 *
 * `clampToExam` only speaks when a card is rated. A student who studied a pack
 * first — Easy on every card, each one days or weeks out — and set the exam for
 * next Friday afterwards kept every one of those dates. The summary went on
 * reading "Next review" for a day after the exam, the dashboard said nothing
 * was due through the week that decides the grade, and the reminder had nothing
 * to send.
 *
 * So saving a date now brings the pack's cards in to the exam's ceiling: one
 * statement, behind `saveExamDate`, that only ever shortens. These tests hold
 * three things about it:
 *
 * - the ceiling is the scheduler's own — the day an Easy at the top of the
 *   ladder would be given today with that exam set — and not a second rule;
 * - the statement is the narrow one: one PATCH, `next_review` only, this user
 *   AND this pack, `next_review=gt.<ceiling>` so a card due sooner is never
 *   matched;
 * - it cannot fail the save. The date is stored by then.
 *
 * The request is read off a stub PostgREST through a real supabase-js client,
 * as tests/plan-gate.test.ts does: what matters is the query that is sent, and
 * a mock of the builder would only say what was called on the mock.
 */
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { saveExamDate } from "../lib/profile";
import { clampToExam, examCeilingDate, gradeCard, pullInToCeiling } from "../lib/spaced-repetition";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

/** Noon, so no test here is about which side of midnight it ran on. */
const at = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12, 0, 0);
const NOW = at(2026, 10, 2);
const plusDays = (now: Date, n: number) => {
  const d = new Date(now);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/* ── The ceiling ── */

test("the ceiling is the day an Easy at the top of the ladder is given with that exam set", () => {
  // The furthest out any rating could put a card today. A prior count far past
  // the end of the ladder, so the unclamped interval is the longest there is.
  for (const daysOut of [2, 7, 30]) {
    const exam = plusDays(NOW, daysOut);
    const easyAtTheTop = gradeCard("easy", 50, NOW, exam).nextReview;
    assert.equal(examCeilingDate(exam, NOW), easyAtTheTop, `exam ${daysOut} days out`);
    // And it is before the exam, which is the whole point of it.
    assert.ok(easyAtTheTop < exam, `exam ${daysOut} days out: ${easyAtTheTop} is not before ${exam}`);
  }
  // The three days, written out, so a change to the rule shows as a date.
  assert.equal(examCeilingDate("2026-10-04", NOW), "2026-10-03");
  assert.equal(examCeilingDate("2026-10-09", NOW), "2026-10-05");
  assert.equal(examCeilingDate("2026-11-01", NOW), "2026-10-17");
});

test("an exam that asks for nothing has no ceiling", () => {
  assert.equal(examCeilingDate("2026-10-01", NOW), null, "yesterday");
  assert.equal(examCeilingDate("2026-10-02", NOW), null, "today");
  assert.equal(examCeilingDate("2025-01-01", NOW), null, "long past");
  assert.equal(examCeilingDate(null, NOW), null);
  assert.equal(examCeilingDate(undefined, NOW), null);
  assert.equal(examCeilingDate("", NOW), null);
  // Tomorrow is the nearest exam that still asks for something: one day.
  assert.equal(examCeilingDate("2026-10-03", NOW), "2026-10-03");
});

test("the clamp still gives every rating what it gave before", () => {
  // `clampToExam` now reads its ceiling from the same place. Its answers are
  // not allowed to move.
  const cases: [number, string | null, number][] = [
    [30, null, 30],
    [30, "2026-10-01", 30],
    [30, "2026-10-02", 30],
    [30, "2026-10-03", 1],
    [30, "2026-10-04", 1],
    [30, "2026-10-09", 3],
    [2, "2026-10-09", 2],
    [30, "2026-11-01", 15],
    [7, "2026-11-01", 7],
  ];
  for (const [days, exam, want] of cases) {
    assert.equal(clampToExam(days, exam, NOW), want, `${days} days, exam ${exam}`);
  }
});

/* ── The rows a screen holds ── */

test("rows due after the ceiling come in to it, and nothing else about them moves", () => {
  const rows = [
    { card_index: 0, ease: "easy", review_count: 4, next_review: "2026-11-01" },
    { card_index: 1, ease: "medium", review_count: 1, next_review: "2026-10-05" },
    { card_index: 2, ease: "easy", review_count: 0, next_review: "2026-10-03" },
    { card_index: 3, ease: "hard", review_count: 0, next_review: "2026-10-01" },
    { card_index: 4, ease: "easy", review_count: 2, next_review: null },
    // A timestamp in the column reads as its day.
    { card_index: 5, ease: "easy", review_count: 2, next_review: "2026-10-20T00:00:00+00:00" },
  ];
  const pulled = pullInToCeiling(rows, "2026-10-05");
  assert.deepEqual(pulled.map((r) => r.next_review), [
    "2026-10-05", "2026-10-05", "2026-10-03", "2026-10-01", null, "2026-10-05",
  ]);
  // The rung and the rating are what the student knows; a deadline is not
  // evidence about that.
  assert.deepEqual(pulled.map((r) => [r.card_index, r.ease, r.review_count]), rows.map((r) => [r.card_index, r.ease, r.review_count]));
  // A row that did not move is the same object, and the input is untouched.
  assert.equal(pulled[1], rows[1]);
  assert.equal(rows[0].next_review, "2026-11-01");
});

test("nothing to move is the same array back, so a setState with it is not a render", () => {
  const rows = [{ next_review: "2026-10-03" }, { next_review: "2026-10-01" }];
  assert.equal(pullInToCeiling(rows, "2026-10-05"), rows);
  assert.equal(pullInToCeiling(rows, null), rows, "no ceiling: the reschedule did not land");
});

/* ── The statement ── */

type Seen = { method: string; table: string; query: URLSearchParams; body: unknown };
const seen: Seen[] = [];
/** How the stub answers the bulk card_progress PATCH. */
let reschedule: "ok" | "refused" = "ok";
/** How it answers the exam_dates write. */
let examSave: "ok" | "refused" = "ok";

/** The table as the brief gives it: due after, on, and before the ceiling, and overdue. */
const DUE = ["2026-11-01", "2026-10-05", "2026-10-03", "2026-10-01"];
let stored: { card_index: number; next_review: string }[] = [];

const server: Server = createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://stub");
  const table = url.pathname.replace("/rest/v1/", "");
  let raw = "";
  req.on("data", (chunk) => (raw += chunk));
  req.on("end", () => {
    const body = raw ? JSON.parse(raw) : null;
    seen.push({ method: req.method ?? "", table, query: url.searchParams, body });
    const json = (status: number, payload: unknown) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(payload));
    };
    if (table === "exam_dates") {
      if (examSave === "refused") return json(403, { code: "42501", message: "permission denied" });
      // The update finds the row: one statement, no insert to follow.
      return json(200, [{ id: 7 }]);
    }
    if (table === "card_progress" && req.method === "PATCH") {
      if (reschedule === "refused") return json(500, { code: "XX000", message: "boom" });
      // Apply it the way PostgREST would, so the test can read the table after.
      const gt = (url.searchParams.get("next_review") ?? "").replace(/^gt\./, "");
      const to = (body as { next_review: string }).next_review;
      stored = stored.map((r) => (r.next_review > gt ? { ...r, next_review: to } : r));
      res.writeHead(204);
      return res.end();
    }
    return json(404, { message: "the stub was not expecting this" });
  });
});

let client: SupabaseClient;
before(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  client = createClient(`http://127.0.0.1:${port}`, "stub-key", { auth: { persistSession: false } });
});
after(() => server.close());
beforeEach(() => {
  seen.length = 0;
  reschedule = "ok";
  examSave = "ok";
  stored = DUE.map((next_review, card_index) => ({ card_index, next_review }));
});

const progressWrites = () => seen.filter((s) => s.table === "card_progress");

test("saving an exam date sends one PATCH for the cards due after its ceiling, on this user's pack", async () => {
  const { error, pulledTo } = await saveExamDate(client, "user-1", 42, "2026-10-09", NOW);
  assert.equal(error, null);
  assert.equal(pulledTo, "2026-10-05");

  const writes = progressWrites();
  assert.equal(writes.length, 1, "exactly one statement, however many cards the pack has");
  const [patch] = writes;
  assert.equal(patch.method, "PATCH");
  // Only later than the ceiling: a card due sooner, today or overdue is not
  // matched, so it cannot be pushed out.
  assert.equal(patch.query.get("next_review"), "gt.2026-10-05");
  // Both, or it reschedules another pack's cards — or another student's.
  assert.equal(patch.query.get("user_id"), "eq.user-1");
  assert.equal(patch.query.get("pack_id"), "eq.42");
  assert.deepEqual([...patch.query.keys()].sort(), ["next_review", "pack_id", "user_id"], "no other filter");
  // The day and nothing else: not the rung, not the rating.
  assert.deepEqual(patch.body, { next_review: "2026-10-05" });

  // And the table after it: the far card came in, the other three are as they were.
  assert.deepEqual(stored.map((r) => r.next_review), ["2026-10-05", "2026-10-05", "2026-10-03", "2026-10-01"]);

  // After the date is stored, not before: a reschedule for a date that then
  // failed to save would be a schedule for an exam the app does not know of.
  assert.deepEqual(seen.map((s) => `${s.method} ${s.table}`), ["PATCH exam_dates", "PATCH card_progress"]);
});

test("a refused reschedule does not fail the save", async (t) => {
  reschedule = "refused";
  const logged = t.mock.method(console, "error", () => {});
  const { error, pulledTo } = await saveExamDate(client, "user-1", 42, "2026-10-09", NOW);
  // The date is stored. Saying it was not invites a second press.
  assert.equal(error, null);
  // And the screen is told nothing moved, so it does not draw a schedule the
  // table does not hold.
  assert.equal(pulledTo, null);
  assert.equal(progressWrites().length, 1, "tried once, not retried");
  assert.deepEqual(stored.map((r) => r.next_review), DUE);
  assert.equal(logged.mock.callCount(), 1, "and it is in the log");
});

test("a client that throws on the reschedule does not fail the save either", async (t) => {
  const logged = t.mock.method(console, "error", () => {});
  const throwing = {
    from(table: string) {
      if (table === "card_progress") throw new Error("offline");
      return client.from(table);
    },
  } as unknown as SupabaseClient;
  const { error, pulledTo } = await saveExamDate(throwing, "user-1", 42, "2026-10-09", NOW);
  assert.equal(error, null);
  assert.equal(pulledTo, null);
  assert.equal(logged.mock.callCount(), 1);
});

test("a date that failed to save reschedules nothing", async () => {
  examSave = "refused";
  const { error, pulledTo } = await saveExamDate(client, "user-1", 42, "2026-10-09", NOW);
  assert.equal(error?.code, "42501");
  assert.equal(pulledTo, null);
  assert.equal(progressWrites().length, 0);
});

test("an exam already sat, or today, sends nothing to the cards", async () => {
  for (const exam of ["2026-10-01", "2026-10-02"]) {
    const { error, pulledTo } = await saveExamDate(client, "user-1", 42, exam, NOW);
    assert.equal(error, null);
    assert.equal(pulledTo, null);
  }
  assert.equal(progressWrites().length, 0);
  assert.deepEqual(stored.map((r) => r.next_review), DUE);
});

/* ── The screen ── */

test("the pack screen moves the rows it holds by the same ceiling the save reported", () => {
  const PACK = withoutComments(src("app/pack/[id]/page.tsx"));
  assert.match(PACK, /const \{ error, pulledTo \} = await saveExamDate\(supabase, userId, pack\.id, date\);/);
  assert.match(PACK, /setCardProgress\(\(prev\) => pullInToCeiling\(prev, pulledTo\)\);/);
  // The reschedule lives behind the save, so the dashboard — which also sets a
  // date — does it without knowing. One implementation, in lib/profile.ts.
  const users = ["app/pack/[id]/page.tsx", "app/dashboard/page.tsx"].filter((f) => /saveExamDate\(/.test(withoutComments(src(f))));
  assert.deepEqual(users, ["app/pack/[id]/page.tsx", "app/dashboard/page.tsx"]);
});
