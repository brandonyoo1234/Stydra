/**
 * The edits /upload used to keep only on screen.
 *
 * A generated pack is editable the moment it appears: click a step, rewrite it,
 * click the next one. Every field's `onChange` set React state, so the change
 * was there instantly and looked exactly like a change that had been saved. The
 * only thing that ever sent one to Postgres was the Save button inside that
 * particular editor — so clicking the next card, clicking "New pack", or simply
 * leaving the page kept the rewrite on screen and threw it away. `/pack/[id]`
 * then showed the original, which is the first the student heard of it.
 *
 * The file's own comment had already stated the contract it wasn't keeping:
 * "there is no Save button to press again, so a silently dropped write means
 * the user's rewritten card is gone the moment they navigate away and they
 * never had a hint."
 *
 * An autosave closes that and opens two holes of its own, and both are the same
 * decision — which is why the decision is a function in lib/ rather than three
 * conditions spread across two effects and a click handler:
 *
 *   - It can write when there is nothing to write to. "New pack" clears the
 *     four arrays and nulls the pack id in one React batch, so an autosave
 *     watching content alone would send four empty arrays over the pack the
 *     student just spent a month's quota generating.
 *   - It can write when nothing changed. The generation stream calls
 *     `setFlashcards` once per card, and the flush asks the same question again
 *     on every tab switch, so without a comparison a whole pack goes over the
 *     wire again and again for nothing.
 *
 * The rest of this file is about the wiring in `app/upload/page.tsx`, which has
 * no `?mock` entry point and can't be reached in a browser without a paid
 * generation. What is checkable from here is the shape: that the payload sent
 * is the payload compared, that the columns are named once, and that the stamp
 * never moves on an unconfirmed write.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { pendingWrite, stamp, type Draft } from "../lib/autosave";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const OWNER = "8f14e45f-ceea-467a-9f4d-4e0b3f0a1a11";

type Pack = {
  title: string;
  study_guide: { step: number; heading: string; content: string }[];
  key_concepts: { term: string; definition: string }[];
  flashcards: { question: string; answer: string }[];
};

function pack(over: Partial<Pack> = {}): Pack {
  return {
    title: "Photosynthesis",
    study_guide: [{ step: 1, heading: "Light reactions", content: "In the thylakoid membrane." }],
    key_concepts: [{ term: "Photolysis", definition: "Water split by light." }],
    flashcards: [{ question: "Where does the Calvin cycle happen?", answer: "The stroma." }],
    ...over,
  };
}

const EMPTY: Pack = { title: "", study_guide: [], key_concepts: [], flashcards: [] };

const draft = (over: Partial<Draft<Pack>> = {}): Draft<Pack> => ({
  target: 41,
  owner: OWNER,
  payload: pack(),
  ...over,
});

// ── Nothing to write to ──

test("clearing the screen cannot blank the pack it just cleared", () => {
  // "New pack" nulls the id and empties the four arrays in the same batch, so
  // what the autosave sees next is an empty pack that still has a row id in
  // scope one render earlier. If it wrote, it would write *this*.
  assert.equal(pendingWrite({ target: null, owner: OWNER, payload: EMPTY }, stamp(pack())), null);
});

test("a pack that was never inserted has nowhere to go", () => {
  // The insert failed and the retry banner is up: content on screen, no row.
  assert.equal(pendingWrite(draft({ target: null }), null), null);
});

test("a write nobody owns is not sent", () => {
  // The id names the row and the user id names the owner — see
  // tests/owned-writes. Without a signed-in user there is no second filter, and
  // a write with only half its filter is the thing that test exists to stop.
  assert.equal(pendingWrite(draft({ owner: null }), null), null);
  assert.equal(pendingWrite(draft({ owner: "" }), null), null);
});

test("row zero is not a row this app can produce", () => {
  // Documenting the falsy guard rather than defending it: `packs.id` is an
  // identity column starting at 1, so the only thing widening this test to
  // `!== null` could let through is a write guaranteed to match no rows.
  assert.equal(pendingWrite(draft({ target: 0 }), null), null);
});

// ── Nothing to write ──

test("a pack the database has already confirmed is left alone", () => {
  const p = pack();
  assert.equal(pendingWrite(draft({ payload: p }), stamp(p)), null);
});

test("the same pack rebuilt from scratch is not a change", () => {
  // The one that matters at runtime. Every keystroke clones the array it edits
  // and every streamed card replaces all of them, so the payload is a different
  // object on every single render — comparing identity would write forever.
  const written = stamp(pack());
  assert.equal(pendingWrite(draft({ payload: pack() }), written), null);
});

test("what it hands back is what to remember it by", () => {
  const w = pendingWrite(draft(), null);
  assert.ok(w);
  // Feeding the stamp straight back is exactly what the page does once the
  // database confirms, and it has to settle.
  assert.equal(pendingWrite(draft(), w.stamp), null);
});

// ── Something to write ──

test("a pack nobody has confirmed yet is a write", () => {
  const p = pack();
  const w = pendingWrite(draft({ payload: p }), null);
  assert.ok(w);
  assert.equal(w.target, 41);
  assert.equal(w.owner, OWNER);
  // By reference: the object compared is the object sent, so there is no second
  // shape that could be built differently from the one that was stamped.
  assert.equal(w.payload, p);
  assert.equal(w.stamp, stamp(p));
});

test("every field a student can edit counts as an edit", () => {
  const written = stamp(pack());
  const changes: [string, Pack][] = [
    ["the title", pack({ title: "Photosynthesis — rewritten" })],
    ["a step heading", pack({
      study_guide: [{ step: 1, heading: "The light-dependent reactions", content: "In the thylakoid membrane." }],
    })],
    ["a step's body", pack({
      study_guide: [{ step: 1, heading: "Light reactions", content: "In the thylakoid membrane of the chloroplast." }],
    })],
    ["a concept's definition", pack({
      key_concepts: [{ term: "Photolysis", definition: "Water split by light into O₂, H⁺ and electrons." }],
    })],
    ["a card's answer", pack({
      flashcards: [{ question: "Where does the Calvin cycle happen?", answer: "The stroma of the chloroplast." }],
    })],
  ];
  for (const [what, payload] of changes) {
    assert.ok(pendingWrite(draft({ payload }), written), `${what} went unnoticed`);
  }
});

test("a change buried in the second card is still a change", () => {
  // A field-by-field comparison written by hand is the version that misses
  // this. Stamping the whole payload is what makes depth free.
  const before = pack({
    flashcards: [
      { question: "Where does the Calvin cycle happen?", answer: "The stroma." },
      { question: "What splits water?", answer: "Light." },
    ],
  });
  const after = pack({
    flashcards: [
      { question: "Where does the Calvin cycle happen?", answer: "The stroma." },
      { question: "What splits water?", answer: "Light, in photolysis." },
    ],
  });
  assert.ok(pendingWrite(draft({ payload: after }), stamp(before)));
});

test("the same cards in a different order is a different pack", () => {
  const cards = [
    { question: "Where does the Calvin cycle happen?", answer: "The stroma." },
    { question: "What splits water?", answer: "Light." },
  ];
  const before = pack({ flashcards: cards });
  const after = pack({ flashcards: [cards[1], cards[0]] });
  assert.ok(pendingWrite(draft({ payload: after }), stamp(before)));
});

test("emptying a pack that still has a row is a write", () => {
  // The mirror of the "New pack" case above, and the reason the guard is on the
  // id rather than on the content: a student who deletes every card of a saved
  // pack means it.
  assert.ok(pendingWrite(draft({ payload: EMPTY }), stamp(pack())));
});

// ── How the upload screen wires it up ──

const PAGE = withoutComments(src("app/upload/page.tsx"));

test("the pack's columns are named in exactly one place", () => {
  // `stamp` compares JSON, so key order is part of the answer. A second literal
  // naming these columns — a new write, or a fifth editable field added to one
  // of them — is a payload that can drift from the one being compared, and the
  // symptom is either an autosave that fires forever or one that never fires.
  for (const column of ["study_guide", "key_concepts"]) {
    const named = PAGE.split(`${column}:`).length - 1;
    assert.equal(named, 2, `${column} is written in ${named} places, not the type and packUpdate()`);
  }
  assert.match(PAGE, /function packUpdate\(/, "packUpdate() is where that one place is");
});

test("the write sends the payload that was stamped", () => {
  assert.match(PAGE, /\.update\(w\.payload\)/, "the update must send the object pendingWrite stamped");
  // An object literal here is the drift the test above is about, arriving by
  // the other door.
  assert.doesNotMatch(PAGE, /\.update\(\{/, "build the payload through packUpdate(), not inline");
});

test("the stamp only moves once the database has confirmed", () => {
  // Moving it on the attempt turns one failed write into a permanently lost
  // edit: nothing afterwards would ever find anything left to send.
  const lines = PAGE.split("\n").filter((l) => l.includes("written.current = w.stamp"));
  assert.ok(lines.length >= 2, `expected the autosave and the flush to both stamp, found ${lines.length}`);
  for (const line of lines) {
    assert.match(line.trim(), /^if \(/, `unguarded stamp: ${line.trim()}`);
  }
});

test("a generated pack is stamped as it is inserted", () => {
  // Otherwise the first render after a generation compares a full pack against
  // a stamp of null, and the screen's opening move is to write the pack it was
  // just given straight back over itself.
  //
  // Found by the local each insert spreads rather than by its name. The
  // generation path's was `row` until the empty-pack check started being asked
  // about the same four fields that get saved, and is that object now — what
  // this holds is that the stamp is of whatever actually went to Postgres, not
  // that it is called anything in particular.
  const inserts = [...PAGE.matchAll(/\.insert\(\{ user_id: \w+, \.\.\.(\w+) \}\)/g)];
  // One insert is written here, the generation's. The retry's went into
  // `savePackOnce` (lib/unsaved-pack.ts), which looks for the row an earlier
  // insert left before writing another — and a row it found is the pack as
  // first sent, not the screen, so that one is deliberately left unstamped
  // for the autosave to bring up to date.
  assert.equal(inserts.length, 1, "the generation's insert has to be here to stamp");
  assert.match(PAGE, /const once = await savePackOnce\(supabase, \{\s*userId: uid, row, sent,/, "the retry no longer saves through savePackOnce");
  assert.ok(
    PAGE.includes("written.current = once.adopted ? null : stamp(row);"),
    "the retry doesn't stamp the row it inserted, or stamps one it only found",
  );
  for (const [, local] of inserts) {
    assert.ok(
      PAGE.includes(`written.current = stamp(${local});`),
      `the insert of \`${local}\` doesn't stamp what it wrote`,
    );
  }
});

test("an edit nobody clicked Save on still gets written", () => {
  const ms = Number(PAGE.match(/const AUTOSAVE_MS = (\d+)/)?.[1]);
  // A tuning number with two real edges. Under a couple of hundred
  // milliseconds every keystroke is its own round trip to Postgres; over a few
  // seconds the window this is meant to close is wide enough to walk through,
  // and the flush on the way out becomes the thing doing the saving.
  assert.ok(ms >= 300 && ms <= 3000, `the debounce is ${ms}ms`);
  assert.match(PAGE, /setTimeout\(\s*\(\)\s*=>\s*\{[\s\S]*?\},\s*AUTOSAVE_MS\)/, "armed by the effect");
  // The timer is cancelled by the *next* edit, not by the render that armed
  // it. A `clearTimeout` anywhere but in the returned cleanup disarms the
  // autosave the instant it is set, and the screen looks exactly the same.
  const from = PAGE.indexOf("const timer = setTimeout(");
  // To the effect's own dependency list, named by its last entry. The anchor
  // used to be `t]);` — which stopped being the last entry the moment the
  // failure path stopped building a sentence with `t()`, and an anchor that
  // isn't found slices to the end of the file and counts every `clearTimeout`
  // in it.
  const end = PAGE.indexOf("flashcards]);", from);
  assert.ok(end > from, "the autosave effect's dependency list moved");
  const arming = PAGE.slice(from, end);
  const clears = arming.split("clearTimeout(").length - 1;
  assert.equal(clears, 1, `${clears} clearTimeout calls around the debounce, expected the cleanup's`);
  assert.match(arming, /return \(\) => \{[^}]*clearTimeout\(timer\);[^}]*\};/, "the only one has to be the cleanup");
});

test("leaving the page sends what the debounce was still holding", () => {
  // The hole a debounce always leaves: type, then go, inside the window. On a
  // phone "go" is rarely an unmount — the browser gets backgrounded or the tab
  // is swiped away, and `beforeunload` is not reliably delivered for either.
  assert.match(
    PAGE,
    /document\.addEventListener\("visibilitychange", onHide\);/,
    "nothing is listening for the tab going away",
  );
  assert.match(
    PAGE,
    /if \(document\.visibilityState === "hidden"\) flush\(\);/,
    "coming back to the tab is not a reason to write",
  );
  assert.match(
    PAGE,
    /removeEventListener\("visibilitychange", onHide\);\s*flush\(\);/,
    "the teardown that clears the debounce has to send what it was still holding",
  );
});

// ── When it doesn't land ──

/**
 * The state the failure is kept in, named by the line that sets it rather than
 * by hand — a test that hard-codes the name passes against a page that renders
 * a *different* flag, which is exactly the shape of the bug below.
 */
function failureFlag(): { read: string; write: string } {
  // Through the debounce's own success line, so this finds the flag the
  // autosave really answers with rather than any flag the page happens to hold.
  // The `if (…)` in between is the stale-run guard — tests/stale-effect is what
  // holds that in place, and this only has to survive it being there.
  const setter = /written\.current = w\.stamp;\s*if \(\w+\) (set[A-Z]\w*)\(!saved\);/.exec(PAGE);
  assert.ok(setter, "the autosave never records that a write was refused");
  const write = setter[1];
  const held = new RegExp(`const \\[(\\w+), ${write}\\] = useState`).exec(PAGE);
  assert.ok(held, `${write} writes somewhere this page never reads`);
  return { read: held[1], write };
}

test("a refused write is recorded somewhere the pack's own screen renders", () => {
  // The bug: both failure paths set `error`, and `error` has exactly two render
  // sites — one inside `!hasContent`, one inside `!saved`. An autosave only
  // runs once `pendingWrite` has a target, which is the same moment `saved`
  // turned true and the pack filled the screen. So the sentence was set on
  // every dropped edit and drawn on none of them.
  const { read } = failureFlag();
  const rendered = PAGE.split(`{${read} && (`).length - 1;
  assert.equal(rendered, 1, `${read} is set but rendered in ${rendered} places`);

  // And it is rendered where the pack is, not where the form is. `hasContent`
  // gates the form off; the pack's half of the screen is the other branch.
  const panel = PAGE.indexOf(`{${read} && (`);
  const results = PAGE.indexOf("{(hasContent || streaming) && (");
  assert.ok(results !== -1 && panel > results, "the notice sits outside the screen it is about");
});

/** The panel itself, from its own condition to the end of its first element. */
function panel(): string {
  const from = PAGE.indexOf(`{${failureFlag().read} && (`);
  return PAGE.slice(from, PAGE.indexOf("</div>", from));
}

test("the dropped edit says so out loud, in the reader's language", () => {
  assert.match(panel(), /role="alert"/, "a silent notice is the bug, one step quieter");
  assert.match(panel(), /t\("upload\.editSaveFailed"\)/, "and not an English literal");
});

test("there is a way to press Save again", () => {
  // The whole premise of the autosave is that there is no second Save button
  // behind the first. A notice with nothing to press leaves the student
  // retyping a card they can already see on the screen.
  assert.match(panel(), /onClick=\{saveEdits\}/, "the retry has to send what is on screen now");
  assert.match(panel(), /t\("upload\.retrySave"\)/);
});

test("a write that lands takes the notice away with it", () => {
  // Set on failure and left alone on success is a banner that stays up over a
  // pack that saved on the very next keystroke — and then the student stops
  // believing it. Both paths answer with the negation of the same answer they
  // stamp on, so neither can drift.
  const { write } = failureFlag();
  const answers = PAGE.split(new RegExp(`${write}\\(!(?:ok|saved)\\)`)).length - 1;
  assert.equal(answers, 2, "the click handler and the debounce both have to clear it");
});

test("a new pack does not inherit the last one's warning", () => {
  const { write } = failureFlag();
  const cleared = PAGE.match(new RegExp(`${write}\\(false\\)`, "g")) ?? [];
  assert.equal(cleared.length, 2, "generating and 'New pack' both replace the pack the warning is about");
});

test("the flush on the way out still says nothing", () => {
  // Deliberate: the screen is already gone. The stamp only moves on success, so
  // the write is retried rather than forgotten, and a banner set on a tree that
  // is unmounting is a React warning no student would ever see.
  const from = PAGE.indexOf("const flush = () => {");
  assert.ok(from !== -1, "the flush on the way out is gone");
  const flush = PAGE.slice(from, PAGE.indexOf("};", from));
  assert.doesNotMatch(flush, new RegExp(`${failureFlag().write}\\(`));
});

test("the button that erases an unsaved pack asks first", () => {
  // Everything on that screen is also in the library — except when the insert
  // failed, and then it is nowhere else and has already been paid for.
  assert.match(PAGE, /const asking = !saved && \(/, "asking is derived from whether the pack was saved");
  assert.match(PAGE, /if \(asking && !confirmNew\) \{ setConfirmNew\(true\); return; \}/);
  assert.match(PAGE, /t\("upload\.newPackConfirm"\)/, "and says so in the reader's language");
});
