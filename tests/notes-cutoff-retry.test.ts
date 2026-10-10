/**
 * Live Notes after a dropped stream: the rest can be made again, and the
 * lecture is not erased without a question.
 *
 * When /api/generate's stream drops partway, the screen keeps and saves what
 * arrived and says, in amber, that the transcript is still here "so you can
 * make the rest again". Measured in headless Chrome on main (390x844 in
 * English, 320x568 in Korean), two things under that sentence were false:
 *
 *  - Nothing on the screen made anything. The transcript and its Generate
 *    button are drawn only while there is no pack up, and half a pack is a
 *    pack. The controls were Start studying, Open pack and New recording.
 *  - New recording, the one button that looked like the way forward, emptied
 *    the draft on a single tap. The question it asks elsewhere was gated on
 *    `!saved`, and the half pack had saved. The draft went from 495
 *    characters to none.
 *
 * The suite has no DOM, so the notice's button is pinned against the source,
 * and the rule for the question is lifted out of the source and run.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { packWrite, writePack } from "../lib/notes-half-pack";

const NOTES = withoutComments(src("app/notes/page.tsx"));

/** The cut-off notice: from its own condition to the row that follows it. */
function notice(): string {
  const start = NOTES.indexOf("{cutOff && !generating && (");
  assert.notEqual(start, -1, "the cut-off notice is no longer drawn on its own condition");
  const end = NOTES.indexOf("data-saved-row", start);
  assert.notEqual(end, -1, "the saved row follows the cut-off notice");
  const body = NOTES.slice(start, end);
  assert.match(body, /t\("notes\.noticeCutOff"\)/, "the notice lost its sentence");
  return body;
}

/** The button inside the notice that makes the pack again, as its opening tag. */
function retryButton(): { opening: string; before: string; label: string } {
  const body = notice();
  const at = body.indexOf("<button");
  assert.notEqual(at, -1, "the notice says the rest can be made again and offers nothing to make it with");
  const opening = tag(body, at);
  const close = body.indexOf("</button>", at);
  return { opening, before: body.slice(0, at), label: body.slice(at + opening.length, close) };
}

test("the cut-off notice carries a button that makes the pack again", () => {
  const { opening, label } = retryButton();
  assert.match(
    opening, /onClick=\{generateFromTranscript\}/,
    "the notice's button does not run the generation",
  );
  assert.match(label, /t\("common\.retry"\)/, "the button is not labelled Try again");
  assert.match(opening, /\bmin-h-11\b/, "the button is under 44 px tall");
});

test("that button is the single-flight run, so a double tap is one pack", () => {
  // The wrapped name, not `runGenerateFromTranscript`: a second tap inside the
  // frame before `generating` lands would spend a second pack of the month.
  assert.match(
    NOTES, /const generateFromTranscript = useSingleFlight\(runGenerateFromTranscript\);/,
    "the generation is no longer one run at a time",
  );
  assert.doesNotMatch(
    notice(), /runGenerateFromTranscript/,
    "the notice calls the unguarded run",
  );
});

test("the button is offered only for a transcript that can be sent and a half that is saved", () => {
  const { before } = retryButton();
  const guard = before.slice(before.lastIndexOf("</p>"));
  assert.match(guard, /canGenerate\(transcript\)/, "Try again is offered for a transcript the route would refuse");
  // The run empties the screen before it asks for anything. On a half pack
  // whose save failed that would erase the only copy, and the run can still
  // be refused; that half has Save again in the row below.
  // The whole condition, from its brace: `\bsaved &&` alone also matched
  // `!saved &&`, which offers the button on exactly the half it must not.
  assert.match(
    guard, /\{saved && canGenerate\(transcript\) && \(\s*$/,
    "Try again can erase a half pack that is saved nowhere",
  );
});

test("saving the cut-off half on the second try keeps the lecture's draft", () => {
  // Try again appears only once the half is saved, so when the first save
  // failed the way to it is Save again. That save used to empty the draft,
  // leaving the notice's "your transcript is still here" true of this tab's
  // memory and nothing else.
  const at = NOTES.indexOf("async function runRetrySave()");
  assert.notEqual(at, -1);
  const body = NOTES.slice(at, NOTES.indexOf("finally {", at));
  const clears = body.match(/^.*keepDraft\(""\).*$/gm) ?? [];
  assert.equal(clears.length, 1, "Save again clears the draft in one place");
  assert.match(
    clears[0], /^\s*if \(stored && !cutOff\) keepDraft\(""\);$/,
    "Save again erases the draft of a lecture only half of which is in the library",
  );
  // And a save that still fails says so, cut off or not.
  assert.match(body, /else if \(!stored\) setSaveFailed\(true\);/, "a second failed save says nothing");
  // The generation's own cut-off path makes the same promise.
  const cut = NOTES.slice(NOTES.indexOf("setCutOff(true);"), NOTES.indexOf("say(userMessage(err"));
  assert.doesNotMatch(cut, /keepDraft\(/, "the cut-off path clears the draft it says is still here");
});

test("a second run starts by taking the cut-off notice down", () => {
  const at = NOTES.indexOf("async function runGenerateFromTranscript()");
  assert.notEqual(at, -1);
  const head = NOTES.slice(at, NOTES.indexOf("try {", at));
  assert.match(head, /setCutOff\(false\)/, "a whole pack would be drawn under 'the connection dropped'");
  assert.match(head, /setSaved\(false\)/, "the new pack would be drawn as already saved");
  assert.match(head, /setPackId\(null\)/, "Start studying would open the half pack while the new one arrives");
});

/**
 * `asking`, as the page computes it: the right-hand side of the declaration,
 * run over the four things it reads.
 */
function asking(s: { saved: boolean; hasResults: boolean; transcript: string; cutOff: boolean }): boolean {
  const m = /const asking = (.+);\n/.exec(NOTES);
  assert.ok(m, "the screen no longer works out whether anything would be lost");
  const names = (m[1].match(/[A-Za-z_]\w*/g) ?? []).filter((n) => !["trim", "length"].includes(n));
  for (const n of names) {
    assert.ok(["saved", "hasResults", "transcript", "cutOff"].includes(n), `asking reads ${n}, which this test does not know`);
  }
  const fn = new Function("saved", "hasResults", "transcript", "cutOff", `return Boolean(${m[1]});`);
  return fn(s.saved, s.hasResults, s.transcript, s.cutOff) as boolean;
}

test("New recording asks before erasing a lecture whose pack was cut off", () => {
  // The state the screen is in after a dropped stream whose half saved.
  assert.equal(
    asking({ saved: true, hasResults: true, transcript: "the lecture", cutOff: true }), true,
    "half a pack saved, the rest of the lecture only in the draft, and one tap erases it",
  );
  // And when the half did not save.
  assert.equal(asking({ saved: false, hasResults: true, transcript: "the lecture", cutOff: true }), true);
});

test("a whole saved pack still starts a new recording on one tap", () => {
  // Asking where nothing is lost is how a confirmation stops being read.
  assert.equal(asking({ saved: true, hasResults: true, transcript: "the lecture", cutOff: false }), false);
  assert.equal(asking({ saved: true, hasResults: true, transcript: "   ", cutOff: true }), false, "a cut-off pack with no transcript left has nothing more to lose");
});

test("what already asked still asks", () => {
  assert.equal(asking({ saved: false, hasResults: true, transcript: "", cutOff: false }), true, "an unsaved pack");
  assert.equal(asking({ saved: false, hasResults: false, transcript: "a recording", cutOff: false }), true, "a recording with no pack yet");
  assert.equal(asking({ saved: false, hasResults: false, transcript: "", cutOff: false }), false, "an empty screen");
});

test("the question is asked by the button under the notice, and the erase waits for the second tap", () => {
  const row = NOTES.slice(NOTES.indexOf("data-saved-row"));
  assert.match(
    row, /<button onClick=\{discard\}[\s\S]*?asking && confirmDiscard \? t\("notes\.discardConfirm"\) : t\("notes\.newRecording"\)/,
    "New recording no longer goes through the question",
  );
  assert.match(
    NOTES, /function discard\(\) \{\s*if \(asking && !confirmDiscard\) \{ setConfirmDiscard\(true\); return; \}\s*reset\(\);/,
    "the first tap reaches reset()",
  );
});

/* ───────────────────── Try again leaves one pack, not two ─────────────────────
 *
 * w52 gave the cut-off notice its Try again. Measured in headless Chrome on
 * main after it (390x844, English, Pro): a stream cut after 2 cards saved a
 * row, Try again streamed 12 cards and saved another, and the library held
 * "Train pack" twice. Nothing remembered the row the half had gone into.
 *
 * The rule for which write a pack gets is lib/notes-half-pack.ts and is run
 * here against a stand-in for PostgREST that records what it was asked; what
 * the page holds, and when it lets go, is pinned against its source.
 */

type Row = { id: number; user_id: string; title: string; flashcards: unknown[] };
type Call = { op: "insert" | "update" | "look" | "clear"; filters: Record<string, unknown>; body: Record<string, unknown> };

const ME = "user-a";

/**
 * Just enough of supabase-js for `writePack`: packs with insert, update, eq,
 * select and single, the look a shorter second half takes at its row, and the
 * clear of `card_progress` behind a write over a half (both pinned over the
 * wire in tests/notes-half-progress.test.ts).
 */
function library(rows: Row[], opts: { failUpdate?: boolean; failInsert?: boolean } = {}) {
  const calls: Call[] = [];
  let nextId = 900;
  const db = {
    from(table: string) {
      if (table === "card_progress") {
        return {
          delete() {
            const call: Call = { op: "clear", filters: {}, body: {} };
            calls.push(call);
            const chain = {
              eq(col: string, val: unknown) { call.filters[col] = val; return chain; },
              then(done: (answer: { error: null }) => void) { done({ error: null }); },
            };
            return chain;
          },
        };
      }
      assert.equal(table, "packs");
      return {
        select(cols: string) {
          assert.equal(cols, "id");
          const call: Call = { op: "look", filters: {}, body: {} };
          calls.push(call);
          const chain = {
            eq(col: string, val: unknown) { call.filters[col] = val; return chain; },
            async retry(on: boolean) {
              assert.equal(on, false);
              const hit = rows.filter((r) => Object.entries(call.filters).every(([k, v]) => (r as Record<string, unknown>)[k] === v));
              return { data: hit.map((r) => ({ id: r.id })), error: null };
            },
          };
          return chain;
        },
        insert(body: Record<string, unknown>) {
          calls.push({ op: "insert", filters: {}, body });
          const run = () => {
            if (opts.failInsert) return { data: null, error: { message: "insert failed" } };
            const row = { id: nextId++, ...(body as Omit<Row, "id">) };
            rows.push(row);
            return { data: { id: row.id }, error: null };
          };
          return { select: () => ({ single: async () => run() }) };
        },
        update(body: Record<string, unknown>) {
          const call: Call = { op: "update", filters: {}, body };
          calls.push(call);
          const chain = {
            eq(col: string, val: unknown) { call.filters[col] = val; return chain; },
            async select(cols: string) {
              assert.equal(cols, "id");
              if (opts.failUpdate) return { data: null, error: { message: "update failed" } };
              const hit = rows.filter((r) => Object.entries(call.filters).every(([k, v]) => (r as Record<string, unknown>)[k] === v));
              for (const r of hit) Object.assign(r, body);
              return { data: hit.map((r) => ({ id: r.id })), error: null };
            },
          };
          return chain;
        },
      };
    },
  };
  return { db: db as unknown as Parameters<typeof writePack>[0], calls, rows };
}

const pack = (cards: number, title = "Cell respiration") => ({
  title,
  study_guide: [{ step: 1 }],
  key_concepts: [{ term: "ATP" }],
  flashcards: Array.from({ length: cards }, (_, i) => ({ question: `q${i}`, answer: `a${i}` })),
});

test("which write a pack gets", () => {
  assert.equal(packWrite(null, 12, true), "insert", "a lecture with no row yet");
  assert.equal(packWrite(null, 2, false), "insert", "the first half");
  assert.equal(packWrite({ id: 7, cards: 2 }, 12, true), "update", "the whole pack over its half");
  assert.equal(packWrite({ id: 7, cards: 2 }, 5, false), "update", "a longer second half");
  assert.equal(packWrite({ id: 7, cards: 5 }, 5, false), "update", "a second half of the same length is the newer one");
  assert.equal(packWrite({ id: 7, cards: 5 }, 2, false), "keep", "a shorter second half must not shrink the row");
  // A whole pack is the whole pack, however many cards the half had.
  assert.equal(packWrite({ id: 7, cards: 9 }, 8, true), "update");
});

test("a stream cut, then Try again that finishes, is one row holding the whole pack", async () => {
  const lib = library([]);
  const half = await writePack(lib.db, ME, pack(2), null, false);
  assert.ok(half);
  assert.deepEqual(half.held, { id: half.id, cards: 2 }, "the half's row is not remembered");

  const whole = await writePack(lib.db, ME, pack(12), half.held, true);
  assert.ok(whole);
  assert.deepEqual(lib.calls.map((c) => c.op), ["insert", "update", "clear"], "Try again inserted a second pack");
  assert.deepEqual(
    lib.calls[1].filters, { id: half.id, user_id: ME },
    "the write over the half is not scoped to that row and its owner",
  );
  assert.deepEqual(
    Object.keys(lib.calls[1].body).sort(), ["flashcards", "key_concepts", "study_guide", "title"],
    "the update carries the four columns a generation fills and nothing else",
  );
  assert.equal(lib.rows.length, 1, "two packs of one lecture in the library");
  assert.equal(lib.rows[0].flashcards.length, 12);
  assert.equal(whole.id, half.id, "the saved link would open another row");
  assert.equal(whole.held, null, "a finished lecture still holds a row for the next one to overwrite");
});

test("a half the student deleted in the meantime: the whole pack gets a row of its own", async () => {
  const lib = library([]);
  const whole = await writePack(lib.db, ME, pack(12), { id: 41, cards: 2 }, true);
  assert.ok(whole, "an update that matched nothing was read as saved nowhere");
  assert.deepEqual(lib.calls.map((c) => c.op), ["update", "insert"]);
  assert.equal(lib.rows.length, 1);
  assert.equal(lib.rows[0].user_id, ME);
  assert.equal(whole.id, lib.rows[0].id, "the saved link points at the row that is gone");
  assert.equal(whole.wrote, true);
});

test("another account's row is never written over", async () => {
  const lib = library([{ id: 41, user_id: "user-b", title: "Theirs", flashcards: [1, 2, 3] }]);
  const whole = await writePack(lib.db, ME, pack(12), { id: 41, cards: 2 }, true);
  assert.ok(whole);
  assert.equal(lib.rows[0].title, "Theirs");
  assert.equal(lib.rows[0].flashcards.length, 3);
  assert.notEqual(whole.id, 41);
});

test("cut off twice: one row, and it keeps the larger half", async () => {
  // Five cards, then a retry that dropped after two.
  let lib = library([]);
  let first = await writePack(lib.db, ME, pack(5), null, false);
  assert.ok(first);
  let second = await writePack(lib.db, ME, pack(2), first.held, false);
  assert.ok(second, "leaving the row alone is not a failed save");
  assert.deepEqual(lib.calls.map((c) => c.op), ["insert", "look"], "a shorter second half was written");
  assert.equal(lib.rows.length, 1);
  assert.equal(lib.rows[0].flashcards.length, 5, "the retry shrank the pack in the library");
  assert.equal(second.id, first.id);
  assert.equal(second.wrote, false);
  assert.deepEqual(second.held, { id: first.id, cards: 5 }, "the row is still held, at the size it has");

  // Two cards, then a retry that got to five.
  lib = library([]);
  first = await writePack(lib.db, ME, pack(2), null, false);
  assert.ok(first);
  second = await writePack(lib.db, ME, pack(5), first.held, false);
  assert.ok(second);
  assert.deepEqual(lib.calls.map((c) => c.op), ["insert", "update", "clear"]);
  assert.equal(lib.rows.length, 1);
  assert.equal(lib.rows[0].flashcards.length, 5);
  assert.deepEqual(second.held, { id: first.id, cards: 5 }, "a third run would not know the row grew");

  // And the third run, whole, still lands on it.
  const third = await writePack(lib.db, ME, pack(12), second.held, true);
  assert.ok(third);
  assert.equal(lib.rows.length, 1);
  assert.equal(lib.rows[0].flashcards.length, 12);
});

test("a write over the half that fails is not answered with a second row", async () => {
  const rows: Row[] = [{ id: 41, user_id: ME, title: "Cell respiration", flashcards: [1, 2] }];
  const lib = library(rows, { failUpdate: true });
  assert.equal(await writePack(lib.db, ME, pack(12), { id: 41, cards: 2 }, true), null, "a failed save was reported as saved");
  assert.deepEqual(lib.calls.map((c) => c.op), ["update"], "a failed update fell through to an insert");
  assert.equal(rows.length, 1);
  // And a first save that fails holds nothing.
  const empty = library([], { failInsert: true });
  assert.equal(await writePack(empty.db, ME, pack(2), null, false), null);
});

/** One function of the page, from its declaration to its closing brace. */
function pageFn(name: string): string {
  const at = NOTES.indexOf(`  ${name}(`);
  assert.notEqual(at, -1, `${name} is gone from the page`);
  const end = NOTES.indexOf("\n  }\n", at);
  assert.notEqual(end, -1);
  return NOTES.slice(at, end);
}

test("the page saves through that rule, with the row it is holding", () => {
  const save = pageFn("async function savePack");
  assert.match(
    save, /const written = await writePack\(supabase, userData\.user\.id, pack, halfPackRef\.current, !half\);/,
    "savePack no longer hands the held row to the write",
  );
  // Whole unless told otherwise: a caller that says nothing must not leave a
  // finished lecture's row held for the next one to overwrite.
  assert.match(save, /^ {2}async function savePack\(pack: GeneratedPack, half = false\)/, "a save is a half by default");
  assert.match(
    save, /if \(!written\) return false;\s*halfPackRef\.current = written\.held;\s*const savedData = \{ id: written\.id \};/,
    "what the write hands back is not kept for the next run",
  );
  assert.match(save, /setPackId\(savedData\.id\);/, "the saved link is not the row written");
  // No write to the library from this screen that the rule does not see.
  assert.doesNotMatch(NOTES, /\.from\("packs"\)/, "the page writes a pack row on its own again");
});

test("each save says whether the stream finished", () => {
  const run = pageFn("async function runGenerateFromTranscript");
  assert.match(run, /stored = await savePack\(data\);/, "a finished pack is not saved as whole");
  assert.match(run, /stored = await savePack\(partial, true\);/, "a cut-off pack is not saved as a half");
  // Save again is the same save, of whatever is on screen.
  assert.match(pageFn("async function runRetrySave"), /\}, cutOff\);/, "Save again forgets whether its pack was cut off");
});

test("Try again's run keeps the row, and New recording lets go of it", () => {
  // The run empties the screen before it asks for anything. Clearing the held
  // row there with the rest is the whole defect: the pack it then makes has
  // nowhere to land but a second row.
  const run = pageFn("async function runGenerateFromTranscript");
  assert.doesNotMatch(run, /halfPackRef\.current\s*=/, "the retry forgets the half pack's row before it saves over it");
  // Written in one place, by the save, and cleared in one place, by the reset.
  const writes = NOTES.match(/halfPackRef\.current\s*=[^;]*;/g) ?? [];
  assert.deepEqual(
    writes.sort(), ["halfPackRef.current = null;", "halfPackRef.current = written.held;"],
    "the held row is written somewhere this test does not know",
  );
  // A lecture thrown away takes its row's id with it, or the next lecture's
  // pack would be written over the last one's half.
  assert.match(pageFn("function reset"), /halfPackRef\.current = null;/, "New recording leaves the next lecture pointed at this one's row");
});
