/**
 * saveCardRating, when the connection drops a request.
 *
 * A rating used to be sent once. On a phone that is one blip away from a card
 * that comes back as new and a session that ends on "progress not saved". These
 * tests are the rule for sending it again: a failure that is not an answer is
 * retried twice, an answer (a refusal, a constraint) and a cancel never are.
 *
 * The second half runs the real supabase-js over a fetch that never leaves the
 * process, because the rule reads the shapes postgrest-js gives a rejected
 * fetch and a 5xx, and a fake of those shapes would only agree with itself.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import { RETRY_DELAYS_MS, saveCardRating, worthKeeping, worthRetrying } from "../lib/card-progress";
import { pending } from "../lib/rating-outbox";
import { SupabaseDeadlineError } from "../lib/supabase-deadline";
import { fakeWriteClient } from "./fake-write-client";

const RATING = {
  userId: "user-1",
  packId: 42,
  cardIndex: 3,
  ease: "easy" as const,
  reviewCount: 1,
  nextReview: "2026-08-01",
};

/** What postgrest-js makes of a fetch that rejected with a TypeError. */
const DROPPED = { error: { code: "", message: "TypeError: Failed to fetch" } };

const FOUND = { data: [{ user_id: "user-1" }] };

/** A sleep that waits for nothing and remembers what it was asked for. */
function recordedSleep() {
  const waits: number[] = [];
  return {
    waits,
    sleep: (ms: number) => {
      waits.push(ms);
      return Promise.resolve();
    },
  };
}

/** A sleep that waits until the test lets go. */
function heldSleep() {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { sleep: () => held, release: () => release() };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

test("a rating whose first request was dropped is sent again and lands", async () => {
  const { client, calls } = fakeWriteClient([DROPPED, FOUND]);
  const { waits, sleep } = recordedSleep();
  const { error, created } = await saveCardRating(client, RATING, { sleep });

  assert.equal(error, null);
  assert.equal(created, false);
  assert.deepEqual(calls.map((c) => c.op), ["update", "update"]);
  assert.deepEqual(calls[1].payload, calls[0].payload, "the same absolute values, not a second step");
  assert.deepEqual(calls[1].filters, calls[0].filters);
  assert.deepEqual(waits, [800]);
});

test("three dropped requests are the end of it, and the error reaches the screen", async () => {
  const { client, calls } = fakeWriteClient([DROPPED, DROPPED, DROPPED, FOUND]);
  const { waits, sleep } = recordedSleep();
  const { error, created } = await saveCardRating(client, RATING, { sleep });

  assert.equal(error?.message, "TypeError: Failed to fetch", "the warning both screens raise depends on this");
  assert.equal(created, false);
  assert.equal(calls.length, 3, "exactly three tries");
  assert.deepEqual(waits, [800, 2500]);
  assert.deepEqual(waits, [...RETRY_DELAYS_MS]);
});

test("a refusal is an answer: asked once", async () => {
  for (const code of ["42501", "PGRST301", "23503", "23514", "22P02"]) {
    const { client, calls } = fakeWriteClient([{ error: { code, message: "no" } }, FOUND]);
    const { waits, sleep } = recordedSleep();
    const { error } = await saveCardRating(client, RATING, { sleep });

    assert.equal(error?.code, code);
    assert.equal(calls.length, 1, `${code} was retried`);
    assert.deepEqual(waits, []);
  }
});

test("a cancel or a spent deadline is not retried", async () => {
  for (const message of [
    "AbortError: This operation was aborted",
    "AbortError: Supabase request to /rest/v1/card_progress timed out after 30 s",
  ]) {
    const { client, calls } = fakeWriteClient([{ error: { code: "", message } }, FOUND]);
    const { waits, sleep } = recordedSleep();
    const { error } = await saveCardRating(client, RATING, { sleep });

    assert.equal(error?.message, message);
    assert.equal(calls.length, 1);
    assert.deepEqual(waits, []);
  }
});

test("which failures are the connection or the platform", () => {
  const yes = [
    { message: "TypeError: Failed to fetch", code: "" },
    { message: "TypeError: Load failed", code: "" },
    { message: "<html>502 Bad Gateway</html>" },
    { message: "Could not connect with the database", code: "PGRST000" },
    { message: "Could not query the database for the schema cache", code: "PGRST002" },
    { message: "Timed out acquiring connection from connection pool", code: "PGRST003" },
    { message: "connection failure", code: "08006" },
    { message: "too many connections", code: "53300" },
    { message: "terminating connection due to administrator command", code: "57P01" },
    { message: "internal error", code: "XX000" },
  ];
  const no = [
    { message: "new row violates row-level security policy", code: "42501" },
    { message: "JWT expired", code: "PGRST301" },
    { message: "duplicate key value", code: "23505" },
    { message: "Could not find the table", code: "PGRST205" },
    { message: "AbortError: This operation was aborted", code: "" },
    { message: "AbortError: signal is aborted without reason" },
  ];
  for (const e of yes) assert.equal(worthRetrying(e), true, JSON.stringify(e));
  for (const e of no) assert.equal(worthRetrying(e), false, JSON.stringify(e));
});

test("which failures are kept for later: everything worth retrying, and a spent deadline", () => {
  const yes = [
    { message: "TypeError: Failed to fetch", code: "" },
    { message: "<html>502 Bad Gateway</html>" },
    { message: "Could not connect with the database", code: "PGRST000" },
    { message: "too many connections", code: "53300" },
    { message: "AbortError: Supabase request to /rest/v1/card_progress timed out after 30 s", code: "" },
    { message: "AbortError: Supabase request to /rest/v1/study_sessions timed out after 15 s" },
  ];
  const no = [
    { message: "new row violates row-level security policy", code: "42501" },
    { message: "JWT expired", code: "PGRST301" },
    { message: "duplicate key value", code: "23505" },
    { message: "AbortError: This operation was aborted", code: "" },
    { message: "AbortError: signal is aborted without reason" },
    // An answer from the database that happens to use the words is still an answer.
    { message: "AbortError: Supabase request to /rest/v1/card_progress timed out after 30 s", code: "42501" },
  ];
  for (const e of yes) assert.equal(worthKeeping(e), true, JSON.stringify(e));
  for (const e of no) assert.equal(worthKeeping(e), false, JSON.stringify(e));
  // The deadline is the one failure the two rules read differently.
  assert.equal(worthRetrying(yes[4]), false, "a spent deadline is not sent again at once");
});

test("a first rating whose insert landed with its reply lost is still reported as created", async () => {
  // trackFirstStudy reads `created`, and this is the first rating an account
  // ever makes. The retry's UPDATE finds the row the lost INSERT made.
  const { client, calls } = fakeWriteClient([{ data: [] }, DROPPED, FOUND]);
  const { error, created } = await saveCardRating(client, RATING, recordedSleep());

  assert.equal(error, null);
  assert.deepEqual(calls.map((c) => c.op), ["update", "insert", "update"]);
  assert.equal(created, true);
});

test("a retry that inserts for the first time says so, and one that only updated does not", async () => {
  const inserted = fakeWriteClient([DROPPED, { data: [] }, {}]);
  const first = await saveCardRating(inserted.client, RATING, recordedSleep());
  assert.deepEqual(inserted.calls.map((c) => c.op), ["update", "update", "insert"]);
  assert.deepEqual(first, { error: null, created: true });

  // No INSERT was ever sent, so the row the retry found is not this call's.
  const updated = fakeWriteClient([DROPPED, FOUND]);
  const second = await saveCardRating(updated.client, RATING, recordedSleep());
  assert.deepEqual(second, { error: null, created: false });
});

test("a retry stands down once the same card has been rated again", async () => {
  // Rated, dropped, then Prev and rated again: the old rating's retry would
  // fire seconds later and write the old ease over the new one.
  const { client, calls } = fakeWriteClient([DROPPED, FOUND, FOUND]);
  const { sleep, release } = heldSleep();
  const older = saveCardRating(client, { ...RATING, ease: "hard", reviewCount: 0 }, { sleep });
  await tick();
  assert.equal(calls.length, 1, "the older rating has failed once and is waiting");

  const newer = await saveCardRating(client, RATING, recordedSleep());
  assert.deepEqual(newer, { error: null, created: false });
  release();

  assert.deepEqual(await older, { error: null, created: false }, "the newer rating reports for the card");
  assert.equal(calls.length, 2, "the old rating was not sent again");
  assert.equal(calls[1].payload.ease, "easy");
});

test("a retry does not stand down for a rating of another card", async () => {
  const { client, calls } = fakeWriteClient([DROPPED, FOUND, FOUND]);
  const { sleep, release } = heldSleep();
  const first = saveCardRating(client, RATING, { sleep });
  await tick();
  await saveCardRating(client, { ...RATING, cardIndex: 4 }, recordedSleep());
  release();

  assert.equal((await first).error, null);
  assert.deepEqual(calls.map((c) => c.filters[2][1]), [3, 4, 3]);
});

// ---------------------------------------------------------------------------
// The real client. Every request is answered by `answers`, in this process.
// ---------------------------------------------------------------------------

type Answer = (() => Response) | Error;

function realClient(answers: Answer[]) {
  const sent: { method: string; path: string }[] = [];
  const answer = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    assert.equal(url.host, "db.invalid", "nothing leaves the process");
    sent.push({ method: init?.method ?? "GET", path: url.pathname });
    const next = answers[sent.length - 1];
    if (!next) throw new Error("no answer left");
    if (next instanceof Error) throw next;
    return next();
  };
  const client = createClient("http://db.invalid", "anon-key", {
    global: { fetch: answer as typeof globalThis.fetch },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return { client, sent };
}

const json = (status: number, body: unknown) => () =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const MATCHED = json(200, [{ user_id: "user-1", pack_id: 42, card_index: 3 }]);

test("real client: a fetch that rejects once is sent again", async () => {
  const { client, sent } = realClient([new TypeError("Failed to fetch"), MATCHED]);
  const { waits, sleep } = recordedSleep();
  const { error } = await saveCardRating(client, RATING, { sleep });

  assert.equal(error, null);
  assert.deepEqual(sent.map((s) => s.method), ["PATCH", "PATCH"]);
  assert.deepEqual(waits, [800]);
});

test("real client: a gateway 502 and a PostgREST 503 are sent again", async () => {
  const { client, sent } = realClient([
    () => new Response("<html>502 Bad Gateway</html>", { status: 502 }),
    json(503, { code: "PGRST002", message: "Could not query the database for the schema cache. Retrying.", details: null, hint: null }),
    MATCHED,
  ]);
  const { error } = await saveCardRating(client, RATING, recordedSleep());

  assert.equal(error, null);
  assert.equal(sent.length, 3);
});

test("real client: an RLS refusal and an expired token are asked once", async () => {
  for (const refusal of [
    json(403, { code: "42501", message: "new row violates row-level security policy", details: null, hint: null }),
    json(401, { code: "PGRST301", message: "JWT expired", details: null, hint: null }),
  ]) {
    const { client, sent } = realClient([refusal, MATCHED]);
    const { waits, sleep } = recordedSleep();
    const { error } = await saveCardRating(client, RATING, { sleep });

    assert.ok(error?.code);
    assert.equal(sent.length, 1);
    assert.deepEqual(waits, []);
  }
});

test("real client: an abort and the app's own deadline are asked once", async () => {
  for (const abort of [
    new DOMException("This operation was aborted", "AbortError"),
    new SupabaseDeadlineError(30_000, "/rest/v1/card_progress"),
  ]) {
    const { client, sent } = realClient([abort, MATCHED]);
    const { waits, sleep } = recordedSleep();
    const { error } = await saveCardRating(client, RATING, { sleep });

    assert.match(error?.message ?? "", /^AbortError: /);
    assert.equal(sent.length, 1);
    assert.deepEqual(waits, []);
  }
});

test("real client: the app's own deadline is kept for later and a cancel is not", async () => {
  // The rule reads the words postgrest-js leaves of the real error, so this
  // goes red if either the error or the client rewords them.
  const stalled = realClient([new SupabaseDeadlineError(30_000, "/rest/v1/card_progress"), MATCHED]);
  const kept = await saveCardRating(stalled.client, { ...RATING, userId: "deadline-real" }, recordedSleep());
  assert.ok(kept.error && worthKeeping(kept.error), kept.error?.message);
  assert.equal(kept.queued, true);
  assert.equal(stalled.sent.length, 1);
  assert.deepEqual(pending("deadline-real"), { ratings: 1, days: 0 });

  const cancelled = realClient([new DOMException("This operation was aborted", "AbortError"), MATCHED]);
  const letGo = await saveCardRating(cancelled.client, { ...RATING, userId: "cancel-real" }, recordedSleep());
  assert.equal(letGo.queued, false);
  assert.deepEqual(pending("cancel-real"), { ratings: 0, days: 0 });
});

test("real client: a first rating whose insert reply was lost is created, not failed", async () => {
  const { client, sent } = realClient([json(200, []), new TypeError("Failed to fetch"), MATCHED]);
  const { error, created } = await saveCardRating(client, RATING, recordedSleep());

  assert.equal(error, null);
  assert.equal(created, true);
  assert.deepEqual(sent.map((s) => s.method), ["PATCH", "POST", "PATCH"]);
  assert.ok(sent.every((s) => s.path === "/rest/v1/card_progress"));
});
