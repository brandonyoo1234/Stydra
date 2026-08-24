import test from "node:test";
import assert from "node:assert/strict";
import { type SupabaseClient } from "@supabase/supabase-js";
import { readPackCards, readPackNotes } from "../lib/pack-content";
import { coerceStoredCards } from "../lib/pack-shape";
import { sources, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

/**
 * Three screens generate from one pack and used to load the whole library's
 * text to let the student choose it. This file is the other half of that fix:
 * lib/pack-counts.ts made the picker a list of titles and numbers, and
 * lib/pack-content.ts fetches the text of the pack that was picked.
 *
 * Two things are worth guarding and they pull in opposite directions. The read
 * has to ask for exactly the columns the caller flattens — the point of the
 * change was that it used to ask for all of them — and it has to keep saying
 * which of "that failed" and "that pack is gone" happened, because a generator
 * that treats a dropped connection as an empty pack writes a recap about
 * nothing and charges a student for it.
 */

/** A client that answers one read, and remembers what it was asked. */
function stub(answer: { data: unknown; error: unknown }) {
  const asked: { table?: string; columns?: string; eq?: [string, unknown] } = {};
  const db = {
    from(table: string) {
      asked.table = table;
      return {
        select(columns: string) {
          asked.columns = columns;
          return {
            eq(column: string, value: unknown) {
              asked.eq = [column, value];
              return { maybeSingle: async () => answer };
            },
          };
        },
      };
    },
  };
  return { asked, db: db as unknown as SupabaseClient };
}

const CARDS = [{ question: "q", answer: "a" }];

// ── the cards ───────────────────────────────────────────────────────────────

test("the cards are read by id, from the packs table, one column wide", async () => {
  const { asked, db } = stub({ data: { flashcards: CARDS }, error: null });
  const res = await readPackCards(db, 7);
  assert.equal(asked.table, "packs");
  assert.equal(asked.columns, "flashcards");
  assert.deepEqual(asked.eq, ["id", 7]);
  assert.deepEqual(res, { content: CARDS, error: null });
});

test("cards that aren't cards are the same nothing they are everywhere else", async () => {
  // The column is jsonb holding model output. `coerceStoredCards` is what the
  // study screen puts it through, and a generator writing from a different
  // answer than the screen renders is a bug with no symptom until it ships.
  for (const value of [null, undefined, "[]", 7, { a: 1 }, [{ question: "q" }]]) {
    const { db } = stub({ data: { flashcards: value }, error: null });
    const res = await readPackCards(db, 1);
    assert.deepEqual(res.content, coerceStoredCards(value), `${JSON.stringify(value)}`);
  }
});

test("a pack that is gone comes back empty-handed, and says nothing failed", async () => {
  // Deleted in another tab, in the window between the list being drawn and a
  // button on it being pressed. `maybeSingle` is what makes this a null row
  // rather than PGRST116 — which is also what a duplicate row reports, and is
  // the code this app has been bitten by twice on `profiles`.
  const { db } = stub({ data: null, error: null });
  assert.deepEqual(await readPackCards(db, 1), { content: null, error: null });
});

test("a read that failed says so, and hands back no cards to write from", async () => {
  const dropped = { message: "network error" };
  const { db } = stub({ data: { flashcards: CARDS }, error: dropped });
  const res = await readPackCards(db, 1);
  assert.equal(res.content, null, "a failed read handed back a pack anyway");
  assert.equal(res.error, dropped);
});

// ── the notes ───────────────────────────────────────────────────────────────

test("a recap's three lists are read in one request and nothing else is", async () => {
  const { asked, db } = stub({
    data: {
      study_guide: [{ step: 1, heading: "h", content: "c" }],
      key_concepts: [{ term: "t", definition: "d" }],
      flashcards: CARDS,
    },
    error: null,
  });
  const res = await readPackNotes(db, 3);
  assert.equal(asked.table, "packs");
  assert.equal(asked.columns, "study_guide, key_concepts, flashcards");
  assert.deepEqual(asked.eq, ["id", 3]);
  assert.deepEqual(res.content, {
    study_guide: [{ step: 1, heading: "h", content: "c" }],
    key_concepts: [{ term: "t", definition: "d" }],
    flashcards: CARDS,
  });
  assert.equal(res.error, null);
});

test("all three lists are checked, not just the one that used to be", async () => {
  // A pack saved by an older version of the generator is one `.map` of
  // undefined away from wedging the screen that opened it.
  const { db } = stub({
    data: { study_guide: "steps", key_concepts: 4, flashcards: null },
    error: null,
  });
  const res = await readPackNotes(db, 1);
  assert.deepEqual(res.content, { study_guide: [], key_concepts: [], flashcards: [] });
});

test("a missing pack and a failed read stay different facts here too", async () => {
  const gone = stub({ data: null, error: null });
  assert.deepEqual(await readPackNotes(gone.db, 1), { content: null, error: null });

  const denied = { code: "42501" };
  const failed = stub({ data: { study_guide: [] }, error: denied });
  const res = await readPackNotes(failed.db, 1);
  assert.equal(res.content, null);
  assert.equal(res.error, denied);
});

// ── and the screens it was written for ──────────────────────────────────────

test("neither read asks for the whole row", () => {
  // `select("*")` here would put the change back where it started, one column
  // at a time: `packs` holds the study guide, the key concepts and the cards,
  // and every one of them is model output measured in kilobytes.
  const code = withoutComments(src("lib/pack-content.ts"));
  assert.doesNotMatch(code, /\.select\("\*"\)/);
  assert.equal((code.match(/\.select\(/g) ?? []).length, 2, "a third read appeared");
});

test("the screens that generate from one pack fetch that pack, not the library", () => {
  // Derived rather than listed: a screen that imports from here is a screen
  // that reads one pack's text on demand, and the pairing is what the picker
  // change bought. A fourth screen joining them is welcome; a screen that
  // stopped is a screen that went back to loading everything.
  const readers = sources()
    .filter(([rel]) => rel !== "lib/pack-content.ts")
    .filter(([, raw]) => /from "@\/lib\/pack-content"/.test(raw))
    .map(([rel]) => rel)
    .sort();
  assert.deepEqual(readers, [
    "app/deepdive/page.tsx",
    "app/podcast/page.tsx",
    "app/voice-tutor/page.tsx",
  ]);

  // And none of them asks a list read for the text as well. All three draw a
  // picker over the whole library, which is where a column costs what a column
  // costs times every pack in the account.
  for (const rel of readers) {
    assert.doesNotMatch(
      withoutComments(src(rel)),
      /\.select\([^)]*\b(?:study_guide|key_concepts)\b/,
      `${rel} is back to reading the whole library's notes to draw a list`,
    );
  }
});

test("both screens stop on a read that failed, and on a pack that is gone", () => {
  // The contract above is only worth having if the callers use it. Both of
  // these read one pack and then spend money on what came back: a recap script
  // and a deep-dive article, thirty seconds of model time each. `content: null`
  // means there is nothing to write from — because the request failed, or
  // because the pack was deleted in another tab since this list was drawn — and
  // a caller that checks only `error` sails past the second one and generates
  // an essay about an empty string, which the student is charged for.
  //
  // So the check is on the shape of the call: what it takes off the read, and
  // that the very next line refuses both nulls rather than one of them.
  for (const [rel, fn] of [
    ["app/deepdive/page.tsx", "readPackCards"],
    ["app/podcast/page.tsx", "readPackNotes"],
  ] as const) {
    const code = withoutComments(src(rel));
    const call = code.match(
      new RegExp(`const \\{([^}]*)\\} = await ${fn}\\(supabase, pack\\.id\\);\\s*if \\(([^)]*)\\)`),
    );
    assert.ok(call, `${rel} doesn't read one pack's text and check the answer on the next line`);
    const [, taken, condition] = call;

    /** What this call site named `content` and `error`, renamed or not. */
    const alias = (field: string) => {
      const named = taken.match(new RegExp(`\\b${field}\\b(?:\\s*:\\s*(\\w+))?`));
      assert.ok(named, `${rel} doesn't take ${field} off the read`);
      return named[1] ?? field;
    };

    assert.match(condition, new RegExp(`\\b${alias("error")}\\b`), `${rel} ignores a failed read`);
    assert.match(
      condition, new RegExp(`!\\s*${alias("content")}\\b`),
      `${rel} would generate from a pack that no longer exists`,
    );
    assert.doesNotMatch(
      condition, /&&/,
      `${rel} only stops when both went wrong, so either one alone gets through`,
    );
  }
});

// ── and the third one, which is a conversation rather than one request ──────
/**
 * The voice tutor is the same change with a different shape, and a worse
 * failure to guard.
 *
 * It doesn't generate once from a pack; it holds a spoken conversation about
 * one, a request per sentence. So the cards can't be fetched per turn and can't
 * be fetched for the library either — they are read when the student picks a
 * subject and awaited when they speak. What matters is the awaiting: #101 was
 * this tutor answering fluently from general knowledge while the student
 * believed it was reading their notes, and on a screen whose entire output is
 * speech there is nothing to see that would say otherwise.
 */
const TUTOR = "app/voice-tutor/page.tsx";

test("the tutor's subject menu is a list of titles", () => {
  const code = withoutComments(src(TUTOR));
  assert.doesNotMatch(
    code, /\.select\([^)]*\bflashcards\b/,
    "the tutor is downloading every card of every pack to draw a menu of names",
  );
  // And nothing downstream still expects a picker row to carry them.
  assert.doesNotMatch(code, /\b(?:pack|chosen)\.flashcards\b/);
});

test("a turn is not sent until the pack behind it has arrived", () => {
  const code = withoutComments(src(TUTOR));
  const send = code.indexOf("const sendToAI = useCallback");
  assert.notEqual(send, -1, "sendToAI was renamed");
  const upTo = code.indexOf('fetchWithDeadline("/api/chat"', send);
  assert.notEqual(upTo, -1, "the turn no longer goes to /api/chat");
  const before = code.slice(send, upTo);

  const read = before.indexOf("await packCards(");
  assert.notEqual(read, -1, "the turn is built without reading the pack it is about");
  assert.match(
    before.slice(read), /throw new UserFacingError\(/,
    "a pack that couldn't be read must stop the turn, not become an empty deck",
  );
  // Which is the difference between this and #101: the sentence reaches the
  // student, spoken, instead of the tutor carrying on as though it had the
  // material. `userMessage` only shows a message we wrote.
  assert.match(code.slice(send), /const failed = userMessage\(err,/);
});

test("the read is shared across the turns of one conversation", () => {
  // Once per subject, not once per sentence. A spoken session is a request per
  // sentence, usually on mobile data, and the cards do not change between them.
  const code = withoutComments(src(TUTOR));
  assert.match(code, /if \(cached\?\.packId === packId\) return cached\.load;/);
  // But a failure is not cached: otherwise the first dropped request apologises
  // on every turn for the rest of the session, on a screen whose only cure
  // would be reloading it mid-conversation.
  assert.match(code, /if \(\(res\.error \|\| !res\.content\) && packCardsRef\.current === entry\) packCardsRef\.current = null;/);
});

test("a lecture that can't read its pack says so instead of teaching from nothing", () => {
  const code = withoutComments(src(TUTOR));
  const at = code.indexOf("lectureStartedRef.current ||");
  assert.notEqual(at, -1, "the lecture's auto-start effect is still here");
  const body = code.slice(code.lastIndexOf("useEffect(", at), code.indexOf("}, [packs", at));

  const read = body.indexOf("packCards(pack.id)");
  assert.notEqual(read, -1, "the lecture starts without reading the pack it is about");
  assert.match(
    body.slice(read), /setIdleKey\("voiceTutor\.lectureUnavailable"\)/,
    "a pack whose cards never arrived leaves the student on 'Starting lecture…' forever",
  );
  // `content.slice(0, 8)` until the blanks in it were noticed: a stored deck
  // keeps the cards it could not parse, so the first eight *slots* are not the
  // first eight topics. See tests/topics-a-pack-can-name.test.ts.
  assert.match(
    body.slice(read), /topicsFrom\(content, PROMPT_TOPICS\)/,
    "the lecture plan has to come from what was read, not from a picker row",
  );
});
