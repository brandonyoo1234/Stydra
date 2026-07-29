/**
 * The double-press that lost a card.
 *
 * The daily review used to await the network write before advancing, so on a
 * slow connection the card a student had just rated stayed on screen with its
 * answer showing and its three rating buttons live. The second press that
 * invites — the ordinary human reaction to a button that didn't seem to do
 * anything — rated the *same* card again: a duplicate write, the session
 * counters ahead by one, and `setCurrent((c) => c + 1)` run twice, so the card
 * after it was never shown at all. Nothing on screen said so. A student rating
 * quickly on hotel wifi could skip a third of a session and only find out
 * tomorrow, when the cards they'd never seen came back as ones they'd failed.
 *
 * So the state moves first and the write follows it, which makes `flipped` the
 * guard: a rating needs an answer on screen, and rating turns the card over.
 *
 * The same session also read `e.key === "1"` for the shortcut printed on its
 * own buttons. On the AZERTY keyboard most of France types on, that key
 * unshifted is "&"; on a Russian layout it is a letter. The pack screen had
 * always read `e.code`. The app ships in nine languages, and the two study
 * loops now read the same keys through `ratingKey`.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { START, flipCard, rateCard, type SessionState } from "../lib/review-session";
import { ratingKey } from "../lib/keyboard";
import { tag, tagEnd } from "./source-scan";

const ROOT = join(import.meta.dirname, "..");

/** The same code with its comments taken out, so prose can't satisfy a guard. */
function withoutComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
}

function read(rel: string): string {
  return withoutComments(readFileSync(join(ROOT, rel), "utf8"));
}

const REVIEW = read("components/ReviewSession.tsx");
const PACK = read("app/pack/[id]/page.tsx");

/** An answer showing on card `current`, mid-session. */
function showing(current: number, rest: Partial<SessionState> = {}): SessionState {
  return { ...START, current, flipped: true, ...rest };
}

/** A keyboard event. The real type is a DOM interface. */
function press(code: string, key = ""): KeyboardEvent {
  return { code, key } as KeyboardEvent;
}

// ── the reducer ───────────────────────────────────────────────────────

test("a second press while the write is in flight does not rate the card twice", () => {
  const first = rateCard(showing(0), "easy", 10);
  assert.ok(first);
  // This is the bug, in one line: the same press again, against the state the
  // first one produced. It has to come back with nothing to do.
  assert.equal(rateCard(first, "easy", 10), null);
});

test("the card after the one just rated is not skipped", () => {
  const first = rateCard(showing(0), "hard", 10);
  assert.equal(first?.current, 1);
  // Twice through, the queue used to be at card 3 with card 2 never shown.
  assert.equal(rateCard(first!, "hard", 10)?.current ?? 1, 1);
});

test("the answer is turned back over before the next question arrives", () => {
  assert.equal(rateCard(showing(0), "medium", 10)?.flipped, false);
});

test("a rating needs an answer on screen, which is what makes it a guard", () => {
  assert.equal(rateCard({ ...START, flipped: false }, "easy", 10), null);
});

test("rating the last card ends the session instead of running off the queue", () => {
  const done = rateCard(showing(9), "easy", 10);
  assert.equal(done?.finished, true);
  assert.equal(done?.current, 9);
});

test("a session that is over ignores the keys still being pressed", () => {
  assert.equal(rateCard({ ...START, flipped: true, finished: true }, "easy", 10), null);
});

test("every rating counts towards the reviewed total, not just the good ones", () => {
  for (const ease of ["easy", "medium", "hard"] as const) {
    assert.equal(rateCard(showing(0), ease, 10)?.rated, 1, ease);
  }
});

test("only easy counts towards mastered", () => {
  assert.equal(rateCard(showing(0), "easy", 10)?.easy, 1);
  assert.equal(rateCard(showing(0), "medium", 10)?.easy, 0);
  assert.equal(rateCard(showing(0), "hard", 10)?.easy, 0);
});

test("an empty queue has nothing to rate", () => {
  assert.equal(rateCard({ ...START, flipped: true }, "easy", 0), null);
});

test("a card index past the end of the queue rates nothing", () => {
  // The queue is a prop: a parent that re-reads and hands back a shorter one
  // must not leave the session pointing at a card that isn't there.
  assert.equal(rateCard(showing(5), "easy", 3), null);
  // And one step past the last card, which is where a shortened queue lands.
  assert.equal(rateCard(showing(3), "easy", 3), null);
});

test("turning a card over is not a rating", () => {
  const flipped = flipCard(showing(2, { rated: 2, easy: 1 }));
  assert.equal(flipped.flipped, false);
  assert.equal(flipped.current, 2);
  assert.equal(flipped.rated, 2);
  assert.equal(flipCard(flipped).flipped, true);
});

test("a finished session has no card left to turn over", () => {
  const done: SessionState = { ...START, finished: true };
  assert.deepEqual(flipCard(done), done);
});

test("a session opens on the first card, face down and nothing rated", () => {
  assert.deepEqual(START, { current: 0, flipped: false, finished: false, rated: 0, easy: 0 });
});

// ── the shortcut printed on the buttons ───────────────────────────────

test("the rating keys work on a keyboard where the digit needs Shift", () => {
  // AZERTY, unshifted top row. `e.key` here is "&", "é", '"' — which is why
  // the shortcut did nothing at all for the French locale.
  assert.equal(ratingKey(press("Digit1", "&")), "hard");
  assert.equal(ratingKey(press("Digit2", "é")), "medium");
  assert.equal(ratingKey(press("Digit3", '"')), "easy");
});

test("the numeric keypad rates too", () => {
  assert.equal(ratingKey(press("Numpad1", "1")), "hard");
  assert.equal(ratingKey(press("Numpad2", "2")), "medium");
  assert.equal(ratingKey(press("Numpad3", "3")), "easy");
});

test("a key that is not one of the three rates nothing", () => {
  for (const code of ["Digit4", "Digit0", "KeyA", "Space", "Enter", "ArrowRight"]) {
    assert.equal(ratingKey(press(code)), null, code);
  }
});

test("both study loops read the same keys", () => {
  for (const [name, src] of [["review", REVIEW], ["pack", PACK]] as const) {
    assert.match(src, /ratingKey\(e\)/, name);
    assert.doesNotMatch(src, /e\.key === "[123]"/, name);
  }
});

test("the numeral on a rating button is a shortcut, not part of its name", () => {
  // The 1, 2 and 3 are printed inside the buttons, which is how a mouse user
  // ever learns the shortcut exists — but they were plain text in the button,
  // so the accessible name was "Hard 1". A rating that sounds like it carries a
  // value, on the only control a card is answered with, said three times per
  // card for a whole session.
  //
  // The glyph is hidden from the name and the shortcut moves to
  // aria-keyshortcuts, which is the attribute assistive tech reads *as* a
  // shortcut rather than reciting as a word. Both loops, because they already
  // share ratingKey and a student moves between them.
  const RATINGS = [
    ["hard", 1],
    ["medium", 2],
    ["easy", 3],
  ] as const;
  for (const [name, source, call] of [
    ["review", REVIEW, "rate"],
    ["pack", PACK, "handleRate"],
  ] as const) {
    for (const [rating, digit] of RATINGS) {
      const at = source.indexOf(`${call}("${rating}")`);
      assert.ok(at > 0, `${name}: no ${rating} button`);
      const open = source.lastIndexOf("<button", at);
      assert.match(
        tag(source, open),
        new RegExp(`aria-keyshortcuts="${digit}"`),
        `${name}: ${rating} never says which key rates it`,
      );
      // Everything between the tags — the accessible name is built from this,
      // and the numeral has to be excluded from it rather than absent.
      const label = source.slice(tagEnd(source, open), source.indexOf("</button>", at));
      assert.match(
        label,
        new RegExp(`aria-hidden>${digit}<`),
        `${name}: the ${digit} on ${rating} is read out as part of "${rating}"`,
      );
      // And it is the only digit the label holds, so a second one can't creep
      // back in outside the hidden span.
      assert.equal(
        label.replace(/<span[^>]*aria-hidden>\d<\/span>/, "").match(/\d/g)?.join("") ?? "",
        "",
        `${name}: ${rating} still spells a number into its label`,
      );
    }
  }
});

// ── the wiring, which has no DOM here to check it through ─────────────

/** `rate`, from its declaration to the effect that listens for the keys. */
const RATE = REVIEW.slice(
  REVIEW.indexOf("const rate = useCallback"),
  REVIEW.indexOf("useEffect((")
);

test("the daily review does not wait for the network before moving on", () => {
  assert.ok(RATE.length > 100, "couldn't find rate()");
  assert.doesNotMatch(RATE, /await saveCardRating/);
  assert.match(RATE, /setSession\(next\);/);
  assert.ok(
    RATE.indexOf("setSession(next);") < RATE.indexOf("saveCardRating(supabase"),
    "the card has to move before the write, or it is on screen to be rated again"
  );
});

test("the press that lands inside the same batch is turned away too", () => {
  assert.match(RATE, /if \(!next \|\| ratedAt\.current === current\) return;/);
  assert.match(RATE, /ratedAt\.current = current;/);
  assert.match(REVIEW, /const ratedAt = useRef\(-1\);/);
});

test("a rating that never saved is still said so at the end of the session", () => {
  // It used to be cleared by the next card that saved, which told a student
  // their schedule was fine about the one card it had lost.
  assert.match(RATE, /if \(error\) failed\(\);/);
  assert.doesNotMatch(RATE, /setWriteError\([^)]*null\)/);
  // A write that rejects outright is the same failure as one that reports an
  // error, and used to be an unhandled rejection with nothing on screen.
  assert.match(RATE, /\}, failed\);/);
});

test("the session state has one home rather than five", () => {
  // Five separate useStates were how the advance and the write could disagree.
  assert.match(REVIEW, /const \[session, setSession\] = useState\(START\);/);
  assert.doesNotMatch(REVIEW, /useState\(0\);/);
  assert.doesNotMatch(REVIEW, /setCurrent\(/);
  assert.doesNotMatch(REVIEW, /setFlipped\(/);
});
