/**
 * The milestone between holding a pack and using one.
 *
 * `first_pack` says an account has material of its own, and for months that was
 * the last thing the funnel could see. It is not the number the retention work
 * is about: most accounts that built a pack built exactly one and were never
 * seen again, and "built a pack" and "sat down with it" were reported as the
 * same event. `first_study` is the second one, and the whole of its difficulty
 * is that it is a claim about the past — most of the students who will rate a
 * card tomorrow have been rating cards for weeks, and a mark in this browser
 * cannot tell them from a beginner.
 *
 * So it asks the database, and these are the answers it is allowed to act on.
 * Everything else — a refused read, two rows, a browser with no account —
 * sends nothing, because a missing row is a gap in a denominator and a wrong
 * one is a retention number that says students are starting to study when they
 * are not.
 */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { FIRST_STUDY_KEY, trackFirstStudy } from "../lib/first-study";
import { CAPI_EVENTS } from "../lib/capi";
import { FUNNEL_EVENTS } from "../lib/funnel";
import { scopedKey } from "../lib/user-scope";
import { fakeWriteClient, type Result } from "./fake-write-client";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const ALICE = "11111111-1111-4111-8111-111111111111";
const BOB = "22222222-2222-4222-8222-222222222222";

/** One stored rating, as narrowly as the read asks for it. */
const ROW = { user_id: ALICE };

/** A localStorage that behaves, plus the switch that makes it a private mode. */
function fakeStorage() {
  const map = new Map<string, string>();
  let blocked = false;
  return {
    map,
    block: (on: boolean) => { blocked = on; },
    store: {
      getItem(k: string) { if (blocked) throw new Error("SecurityError"); return map.get(k) ?? null; },
      setItem(k: string, v: string) { if (blocked) throw new Error("QuotaExceededError"); map.set(k, v); },
      removeItem(k: string) { if (blocked) throw new Error("SecurityError"); map.delete(k); },
      key(i: number) { if (blocked) throw new Error("SecurityError"); return [...map.keys()][i] ?? null; },
      get length() { if (blocked) throw new Error("SecurityError"); return map.size; },
    },
  };
}

let storage: ReturnType<typeof fakeStorage>;
let sent: string[];

beforeEach(() => {
  storage = fakeStorage();
  sent = [];
  const g = globalThis as Record<string, unknown>;
  g.localStorage = storage.store;
  g.document = { cookie: "" };
  // `window.localStorage` and the bare global are two different reads in
  // lib/funnel.ts, and only one of them is the one consent and the stored
  // first touch go through. Both point at the same store here, or a test
  // that seeds either would pass by reaching neither.
  g.window = { location: { pathname: "/review", search: "", href: "https://x/review" }, localStorage: storage.store };
  // Defined rather than assigned: node's own `navigator` is a getter-only
  // property, and this needs to be the browser's for the length of a test.
  Object.defineProperty(g, "navigator", { configurable: true, value: {
    sendBeacon: (_url: string, blob: Blob) => {
      sent.push((blob as unknown as { __body?: string }).__body ?? "");
      return true;
    },
  } });
  const RealBlob = globalThis.Blob;
  g.Blob = class extends RealBlob {
    __body: string;
    constructor(parts: BlobPart[], options?: BlobPropertyBag) {
      super(parts, options);
      this.__body = String(parts[0]);
    }
  };
});

function events(): string[] {
  return sent.map((body) => (JSON.parse(body) as { event: string }).event);
}

/** The client the tracker reads through, answering one read with `answer`. */
function client(answer: Result) {
  return fakeWriteClient([answer]);
}

test("the account whose only stored rating is this one is the only one counted", async () => {
  const { client: db, calls } = client({ data: [ROW] });
  await trackFirstStudy(db, ALICE, true);
  assert.deepEqual(events(), ["first_study"]);
  // And the read is the narrow, bounded, account-scoped one it claims to be:
  // two rows is the entire question, and `card_progress` has no unique index
  // outside db/one-row-per-key.sql, so a wider read would still not be a count
  // of cards — nor does it name a card, which is what keeps an existence probe
  // out of the duplicate-row corpus in tests/duplicate-progress-order.test.ts.
  assert.equal(calls.length, 1);
  assert.equal(calls[0].table, "card_progress");
  assert.deepEqual(calls[0].filters, [["user_id", ALICE]]);
  assert.equal(calls[0].limit, 2);
});

test("a second row is a student who was already studying, and says nothing", async () => {
  // The case this whole file exists for. Someone who has been rating cards for
  // a month rates one more, `saveCardRating` inserts a row for a card they had
  // never seen, and a mark-only guard would report their first study today.
  const { client: db } = client({ data: [ROW, ROW] });
  await trackFirstStudy(db, ALICE, true);
  assert.deepEqual(events(), []);
});

test("a rating that replaced a row never asks", async () => {
  // `created` is false, so this account demonstrably had progress on this card
  // already. The point of the gate is that the read below it never runs on the
  // ordinary rating path.
  const { client: db, calls } = client({ data: [ROW] });
  await trackFirstStudy(db, ALICE, false);
  assert.deepEqual(events(), []);
  assert.deepEqual(calls, []);
  assert.equal(storage.map.size, 0, "and nothing is remembered about a non-event");
});

test("no account is no read and no event, rather than an event about nobody", async () => {
  for (const nobody of [null, undefined, ""]) {
    const { client: db, calls } = client({ data: [ROW] });
    await trackFirstStudy(db, nobody, true);
    assert.deepEqual(calls, [], `${String(nobody)} reached the database`);
  }
  assert.deepEqual(events(), []);
});

test("the question is asked once per account per browser, not once per rating", async () => {
  const first = client({ data: [ROW] });
  await trackFirstStudy(first.client, ALICE, true);
  const second = client({ data: [ROW] });
  await trackFirstStudy(second.client, ALICE, true);
  assert.deepEqual(events(), ["first_study"]);
  assert.deepEqual(second.calls, [], "the second rating went back to the database");
  assert.ok(storage.map.has(scopedKey(FIRST_STUDY_KEY, ALICE)!));
});

test("the mark is one account's, not the browser's", async () => {
  // A school computer. The second student's first recall is still their first,
  // and an unscoped mark would swallow it.
  await trackFirstStudy(client({ data: [ROW] }).client, ALICE, true);
  await trackFirstStudy(client({ data: [ROW] }).client, BOB, true);
  assert.deepEqual(events(), ["first_study", "first_study"]);
  assert.ok(storage.map.has(scopedKey(FIRST_STUDY_KEY, BOB)!));
});

test("a read that failed is not a first study", async () => {
  // The one place this differs from `trackFirstPack`, which fails towards
  // sending. There, a duplicate row is removed by the readout for free; here a
  // wrong row is indistinguishable from a right one forever.
  const { client: db } = client({ error: { code: "PGRST301", message: "nope" } });
  await trackFirstStudy(db, ALICE, true);
  assert.deepEqual(events(), []);
});

test("a browser that refuses storage still answers, and still only from the database", async () => {
  // Nothing can be remembered, so the read happens on every rating — which is
  // wasteful and never wrong, because the count only reads as one row once.
  storage.block(true);
  await trackFirstStudy(client({ data: [ROW] }).client, ALICE, true);
  await trackFirstStudy(client({ data: [ROW, ROW] }).client, ALICE, true);
  assert.deepEqual(events(), ["first_study"]);
});

test("first_study is a denominator and never reaches Meta", () => {
  assert.ok((FUNNEL_EVENTS as readonly string[]).includes("first_study"));
  assert.ok(!("first_study" in CAPI_EVENTS), "an ad account cannot optimise on this");
});

test("both screens that rate a card report the first one", () => {
  // The wiring is the part no unit test can see, and both halves of it are
  // silent when wrong: a call without `created` fires on every rating a student
  // ever makes, and a missing call makes the denominator the daily review's
  // share of the app — which is most of it.
  for (const rel of ["app/pack/[id]/page.tsx", "components/ReviewSession.tsx"]) {
    const code = withoutComments(src(rel));
    assert.match(code, /trackFirstStudy\(supabase, userId, created\)/, `${rel}: passes the insert flag`);
    assert.match(code, /\bcreated\b[^\n]*=\s*await saveCardRating|\{ error, created(?:, queued)? \}/, `${rel}: takes it from the save`);
  }
});
