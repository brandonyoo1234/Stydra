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
import {
  START, flipCard, focusIsLost, onSecondLook, rateCard, retired, sessionCounter, sessionProgress, sessionStep,
  type SessionState,
} from "../lib/review-session";
import type { Ease } from "../lib/spaced-repetition";
import { ratingKey } from "../lib/keyboard";
import { blockEnd, tag, tagEnd } from "./source-scan";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");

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

test("only hard counts towards still-a-weak-spot", () => {
  // The counter the mistake journal's summary is derived from — see
  // tests/weak-spots-retired.test.ts. Medium is neither mastered nor still
  // weak, and reporting it as one of the two is what that unit is about.
  assert.equal(rateCard(showing(0), "hard", 10)?.hard, 1);
  assert.equal(rateCard(showing(0), "medium", 10)?.hard, 0);
  assert.equal(rateCard(showing(0), "easy", 10)?.hard, 0);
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
  assert.deepEqual(START, {
    current: 0, flipped: false, finished: false, rated: 0, easy: 0, hard: 0,
    again: [], lap: false, looks: 0,
  });
});

// ── the two numbers under the card ────────────────────────────────────

/**
 * Every state a session passes through, in order, from the first card face
 * down to the summary. Ratings alternate so `easy` and `rated` diverge — and
 * so every other card is a Hard, which takes the walk through the second-look
 * lap on its way to the end (answered Hard again there, which must not matter).
 */
function walk(total: number): SessionState[] {
  const states: SessionState[] = [START];
  let s = START;
  for (let i = 0; !s.finished; i++) {
    assert.ok(i < total * 2, `a session of ${total} is still going after ${i} ratings`);
    s = flipCard(s);
    states.push(s);
    const next = rateCard(s, i % 2 === 0 ? "easy" : "hard", total);
    assert.ok(next, `rating ${i} of ${total} was refused`);
    s = next;
    states.push(s);
  }
  return states;
}

test("the two numbers under the card always add up to the session", () => {
  // 1 is the case the whole bug lives in — the last card is also the first —
  // and it has to be in here for the rest of the assertion to mean anything.
  const totals = [1, 2, 3, 20];
  assert.ok(totals.includes(1), "the one-card session is the boundary case");
  assert.ok(totals.some((n) => n > 1), "and it needs a longer one beside it");

  let mid = 0;
  let ended = 0;
  let laps = 0;
  for (const total of totals) {
    let bar = -1;
    for (const state of walk(total)) {
      const { done, left, percent } = sessionProgress(state, total);
      const at = `${JSON.stringify(state)} of ${total}`;
      // What is left is the rest of the pass and the second looks owed: the
      // session is the pass plus one more step for every Hard in it.
      const owed = state.again.length - state.looks;
      assert.equal(left, total - state.rated + owed, at);
      assert.equal(done + state.looks + left, total + state.again.length, at);
      // The line under the card and the panel at the end are the same count.
      assert.equal(done, state.rated, at);
      assert.equal(percent, ((done + state.looks) / (total + state.again.length)) * 100, at);
      // A Hard adds a step; it must not take the bar back.
      assert.ok(percent >= bar, `the bar went back from ${bar} to ${percent}: ${at}`);
      bar = percent;
      if (state.lap && !state.finished) laps++;
      if (state.finished) ended++;
      else mid++;
    }
  }
  assert.ok(mid > 0 && ended > 0, `${mid} mid-session, ${ended} finished`);
  assert.ok(laps > 0, "none of these walks reached a second look");
});

test("the card on screen has not been done yet", () => {
  // This is the defect. On the last card of a session — face down, unrated,
  // three buttons waiting — the footer said "0 left" and the bar was full.
  // Four of the nine translations render {left} as a bare "remaining", so
  // "0 übrig" was on screen under a card the student still had to answer.
  const last: SessionState = { ...START, current: 19, rated: 19, easy: 12 };
  const { done, left, percent } = sessionProgress(last, 20);
  assert.equal(left, 1);
  assert.equal(done, 19);
  assert.equal(percent, 95);
});

test("a session opens empty, not one card in", () => {
  assert.deepEqual(sessionProgress(START, 20), { done: 0, left: 20, percent: 0 });
});

test("the bar is full only when there is nothing left to rate", () => {
  const totals = [1, 2, 20];
  assert.ok(totals.includes(1), "a one-card session is full the moment it ends");
  assert.ok(totals.some((n) => n > 1), "and it needs a longer one beside it");
  let empty = 0;
  let full = 0;
  for (const total of totals) {
    for (const state of walk(total)) {
      const { left, percent } = sessionProgress(state, total);
      assert.equal(percent === 100, left === 0, `${JSON.stringify(state)} of ${total}`);
      // And nothing is left only once the session is over, which is when the
      // summary replaces this whole header.
      assert.equal(left === 0, state.finished, `${JSON.stringify(state)} of ${total}`);
      if (percent === 0) empty++;
      if (percent === 100) full++;
    }
  }
  assert.ok(empty > 0 && full > 0, `${empty} empty bars, ${full} full ones`);
});

test("an empty queue divides by nothing", () => {
  const { done, left, percent } = sessionProgress(START, 0);
  assert.equal(done, 0);
  assert.equal(left, 0);
  assert.equal(percent, 0);
});

test("a queue that shrank under the session does not count backwards", () => {
  // Same shortened-queue case rateCard guards against: the cards are a prop.
  const past: SessionState = { ...START, current: 9, rated: 9 };
  const { done, left, percent } = sessionProgress(past, 3);
  assert.equal(done, 3);
  assert.equal(left, 0);
  assert.equal(percent, 100);
});

test("the session draws its bar and its count from the same place", () => {
  // Both used to be spelled out at the point of use, which is how they came to
  // disagree with each other and with the summary.
  assert.match(REVIEW, /sessionProgress\(session, total\)/);
  assert.match(REVIEW, /width: `\$\{percent\}%`/);
  assert.match(REVIEW, /sessionFooter", \{ reviewed: session\.rated, left \}/);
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

/**
 * The keydown effect of a study loop, found by the listener rather than by
 * where it sits in the file.
 */
function keyEffect(source: string): { body: string; deps: string } {
  const listen = source.indexOf('window.addEventListener("keydown"');
  assert.ok(listen > 0, "this study loop no longer listens for the shortcuts");
  const start = source.lastIndexOf("useEffect(", listen);
  const open = source.indexOf("{", source.indexOf("=>", start));
  const end = blockEnd(source, open);
  return { body: source.slice(open, end), deps: source.slice(end, source.indexOf("]", end) + 1) };
}

/**
 * The flag the session-complete screen is drawn behind, read off the screen.
 *
 * Named nowhere here on purpose: `finished` on one loop and `allDone` on the
 * other, and a rule that spells either stops applying to the third one.
 */
function doneFlag(source: string, summary: string): string {
  const at = source.indexOf(summary);
  assert.ok(at > 0, `no session-complete screen around ${summary}`);
  const gates = [...source.slice(0, at).matchAll(/(?:if \(|\{)\s*(\w+)\s*(?:\)\s*\{|\?\s*\()/g)];
  const flag = gates[gates.length - 1]?.[1];
  assert.ok(flag, `nothing decides whether ${summary} is on screen`);
  return flag;
}

/** What's wrong with a study loop's shortcuts, or null if nothing is. */
function shortcutFault(source: string, summary: string): string | null {
  const done = doneFlag(source, summary);
  const { body, deps } = keyEffect(source);
  if (!new RegExp(`^\\{\\s*if \\(${done}[^)]*\\) return;`).test(body)) {
    return "arms the rating keys before it checks whether there is a card to rate";
  }
  if (!new RegExp(`\\b${done}\\b`).test(deps)) {
    return "never puts the keys back when the session restarts";
  }
  return null;
}

/** A study loop, written out so the rule above can be pointed at both answers. */
function loop({ guard = "", deps = "flipped", before = "", inside = "" } = {}): string {
  return `function Loop() {
  ${before}
  useEffect(() => {${guard}
    function onKey(e) { ${inside} if (ratingKey(e)) rate(); }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [${deps}]);
  if (over) {
    return <p>{t("x.complete")}</p>;
  }
}`;
}

const SUMMARY = 't("x.complete")';

test("the rule can tell a guarded study loop from one still listening", () => {
  // The rule is the only thing standing between the third study loop and the
  // write this unit is about, so it is checked against both answers rather
  // than trusted to be looking.
  assert.equal(shortcutFault(loop({ guard: "\n    if (over) return;", deps: "flipped, over" }), SUMMARY), null);
  assert.match(shortcutFault(loop(), SUMMARY) ?? "", /arms the rating keys/);
  assert.match(shortcutFault(loop({ guard: "\n    if (over) return;" }), SUMMARY) ?? "", /puts the keys back/);
  // The near miss: the check moved inside the handler, below the branch that
  // turns the card over. Space still flips a card nobody can see, and which
  // of the three branches the check covers is now a question the source has
  // to be re-read to answer. Not registering answers it once.
  assert.match(
    shortcutFault(loop({ inside: 'if (e.code === "Space") { flip(); return; } if (over) return;', deps: "flipped, over" }), SUMMARY) ?? "",
    /arms the rating keys/,
  );
});

test("the flag comes from the screen the summary is drawn on, not the first one in the file", () => {
  // A loading gate above the session is the ordinary case, and reading that
  // one instead would ask the listener to stop while the pack is loading —
  // true of every loop already, and so a rule that passes without looking.
  assert.equal(doneFlag(loop({ before: "if (loading) { return <Spinner />; }" }), SUMMARY), "over");
});

test("neither study loop is still listening on the screen that has no card", () => {
  // The pack screen's summary replaced the card and left the listener up, so
  // Space turned a card nobody could see over and a digit rated it — a real
  // write to card_progress, from the screen that says the session is over,
  // against the last card of a session the student has walked away from. The
  // shortcuts are printed on the rating buttons, so the digits are the keys
  // this screen taught them to press.
  const LOOPS = [
    ["review", REVIEW, 't("review.completeSub"'],
    ["pack", PACK, 't("pack.sessionComplete")'],
  ] as const;
  for (const [name, source, summary] of LOOPS) {
    assert.equal(shortcutFault(source, summary), null, name);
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
  // Keyed on the step, not the card's index: see the second look, below.
  assert.match(RATE, /if \(!next \|\| ratedAt\.current === step\) return;/);
  assert.match(RATE, /ratedAt\.current = step;/);
  assert.match(REVIEW, /const ratedAt = useRef\(-1\);/);
  assert.match(REVIEW, /const step = sessionStep\(session\);/);
});

// ── the second look ───────────────────────────────────────────────────
//
// A card rated Forgot on /review or in the mistake journal used to leave with
// the rest: the last rating set `finished`, the summary celebrated, and the
// card was gone until tomorrow. The pack's study screen had been dealing such
// a card once more since w34 (tests/study-deck-second-look.test.ts), so the
// two study surfaces disagreed about what a miss is worth.

/** Flip and rate, in order; the queue index each rating was given to. */
function play(eases: readonly Ease[], total: number): { end: SessionState; dealt: number[]; second: boolean[] } {
  let s = START;
  const dealt: number[] = [];
  const second: boolean[] = [];
  for (const ease of eases) {
    dealt.push(s.current);
    second.push(onSecondLook(s));
    const next = rateCard(flipCard(s), ease, total);
    assert.ok(next, `rating ${dealt.length} (${ease}) was refused`);
    s = next;
  }
  return { end: s, dealt, second };
}

test("a card rated Forgot comes back once before the summary", () => {
  const pass = play(["hard", "easy", "hard"], 3);
  // This is the defect: `finished` was true here, with two misses unseen.
  assert.equal(pass.end.finished, false, "the session ended on the last card of the pass");
  assert.equal(onSecondLook(pass.end), true);
  assert.equal(pass.end.current, 0, "the first miss is the first second look");
  assert.equal(pass.end.flipped, false, "it arrives face down");

  const all = play(["hard", "easy", "hard", "easy", "easy"], 3);
  assert.deepEqual(all.dealt, [0, 1, 2, 0, 2], "the misses, in queue order, after the pass");
  assert.deepEqual(all.second, [false, false, false, true, true]);
  assert.equal(all.end.finished, true);
  assert.equal(onSecondLook(all.end), false, "the summary is not a second look");
});

test("a session with nothing rated Forgot ends where it always did", () => {
  const { end, dealt } = play(["easy", "medium", "easy"], 3);
  assert.equal(end.finished, true);
  assert.deepEqual(dealt, [0, 1, 2]);
  assert.equal(end.current, 2);
});

test("Forgot on the second look does not deal the card a third time", () => {
  const { end, dealt } = play(["hard", "easy", "hard", "hard", "hard"], 3);
  assert.deepEqual(dealt, [0, 1, 2, 0, 2]);
  assert.equal(end.finished, true);
  assert.equal(rateCard({ ...end, flipped: true }, "hard", 3), null, "and nothing is left to rate");
  // The one-card session, where the lap is the same index straight away.
  const one = play(["hard", "hard"], 1);
  assert.deepEqual(one.dealt, [0, 0]);
  assert.equal(one.end.finished, true);
});

test("the summary's numbers are the first pass, whatever the second look said", () => {
  const pass = play(["hard", "easy", "hard"], 3).end;
  for (const looks of [["easy", "easy"], ["hard", "hard"], ["medium", "easy"]] as const) {
    const { end } = play(["hard", "easy", "hard", ...looks], 3);
    assert.equal(end.rated, 3, `${looks}`);
    assert.equal(end.easy, 1, `${looks}`);
    assert.equal(end.hard, 2, `${looks}`);
    // The mistake journal's "retired" — an Easy on a second look writes
    // nothing, so the card is still on the list and must not be counted off it.
    assert.equal(retired(end), retired(pass), `${looks}`);
    assert.equal(retired(end), 1, `${looks}`);
  }
});

test("a second look still needs an answer on screen before it takes a rating", () => {
  const lap = play(["hard", "hard"], 2).end;
  assert.equal(onSecondLook(lap), true);
  assert.equal(rateCard(lap, "easy", 2), null, "face down");
  const first = rateCard(flipCard(lap), "easy", 2);
  assert.ok(first);
  assert.equal(first.current, 1);
  // The double press: the same rating again, against the state the first made.
  assert.equal(rateCard(first, "easy", 2), null);
});

test("every rating of a session is its own step, the same card's second one included", () => {
  // The component's in-batch guard is keyed on this. Keyed on the card's index
  // it refused the second look of a one-card session outright — index 0 both
  // times — and the student was left on a card no button would answer.
  for (const total of [1, 2, 3, 20]) {
    const steps = walk(total).filter((s) => s.flipped).map(sessionStep);
    assert.equal(new Set(steps).size, steps.length, `${total}: ${steps}`);
  }
  const one = play(["hard"], 1).end;
  assert.equal(one.current, 0);
  assert.notEqual(sessionStep(one), sessionStep(START));
});

test("a Forgot is still to do, and the bar says so", () => {
  // Three cards, the first one missed: after its rating two of the pass are
  // left and so is the look it now owes.
  const s = play(["hard"], 3).end;
  assert.deepEqual(sessionProgress(s, 3), { done: 1, left: 3, percent: 25 });
  // On the lap: the pass is done, one look is owed, and the bar is not full.
  const lap = play(["hard", "easy", "easy"], 3).end;
  assert.deepEqual(sessionProgress(lap, 3), { done: 3, left: 1, percent: 75 });
  assert.deepEqual(sessionProgress(play(["hard", "easy", "easy", "hard"], 3).end, 3), { done: 3, left: 0, percent: 100 });
});

test("the count beside the title is the second looks during the lap, not a place in a pass gone by", () => {
  assert.deepEqual(sessionCounter(START, 8), { at: 1, of: 8 });
  assert.deepEqual(sessionCounter(play(["easy", "hard"], 8).end, 8), { at: 3, of: 8 });
  const lap = play(["hard", "easy", "hard"], 3).end;
  assert.deepEqual(sessionCounter(lap, 3), { at: 1, of: 2 });
  assert.deepEqual(sessionCounter(play(["hard", "easy", "hard", "easy"], 3).end, 3), { at: 2, of: 2 });
});

test("a second look writes nothing: not the card, not the day, not today's count", () => {
  // Its ease would overwrite the Forgot and take the card out of the mistake
  // journal seconds after the miss; its date would not move under the
  // early-review rule anyway. The card moves first, as on any rating.
  const stop = RATE.indexOf("if (secondLook) return;");
  assert.ok(stop > 0, "rate() has no early return for a second look");
  assert.ok(RATE.indexOf("setSession(next);") < stop, "the card has to move before the return");
  assert.ok(RATE.indexOf("if (next.finished) setConfetti(true);") < stop, "the last second look ends the session");
  for (const write of ["incrementReviewedToday(", "logStudySession(supabase", "markFirstSessionDone(", "gradeQueuedCard(", "saveCardRating(supabase", "setLanded("]) {
    const at = RATE.indexOf(write);
    assert.ok(at > stop, `${write} runs before the second-look return`);
  }
  assert.match(REVIEW, /const secondLook = onSecondLook\(session\);/);
});

test("the card on a second look says so, in the words the pack screen uses", () => {
  const code = withoutComments(MIDSESSION);
  assert.match(code, /\{secondLook \? \(\s*<span[^>]*>\s*\{t\("pack\.secondLook"\)\}\s*<\/span>\s*\) : card\.isNew && \(/);
  assert.match(code, /\{counter\.at\} \/ \{counter\.of\}/);
  assert.match(REVIEW, /const counter = sessionCounter\(session, total\);/);
  assert.doesNotMatch(code, /\{current \+ 1\} \/ \{total\}/);
});

test("a rating that never saved is recorded rather than shrugged off", () => {
  // It used to be cleared by the next card that saved, which told a student
  // their schedule was fine about the one card it had lost.
  //
  // Since w43 a failure the outbox kept (`queued`) raises the flag alone, and
  // one it didn't — a refusal — raises `writeRefused` with it, which nothing
  // sends again (lib/rating-outbox.ts). Either way the flag goes up.
  assert.match(RATE, /if \(error\) \(queued \? failed : refused\)\(\);/);
  assert.match(RATE, /const refused = \(\) => \{ raise\("writeFailed"\); raise\("writeRefused"\); \};/);
  assert.doesNotMatch(RATE, /setWriteError\([^)]*null\)/);
  // A write that rejects outright is the same failure as one that reports an
  // error, and used to be an unhandled rejection with nothing on screen. It
  // was never queued, so it is a refusal.
  assert.match(RATE, /\}, refused\);/);
});

/**
 * The summary screen, which `finished` returns from before reaching the rest.
 *
 * The test above used to be called "…is still said so at the end of the
 * session", and every assertion in it is a regex over the text of `rate()` —
 * which stops at the first `useEffect` and has never contained any JSX. It
 * checked that the failure was *recorded*. Whether anything then said it, and
 * on which screen, is what it was named for and the one thing it left alone.
 *
 * That gap is exactly where the bug was. `writeError` was rendered only in the
 * mid-session return, so the last card's failed write set a state nothing was
 * left to draw, and a failure from earlier in the session was unmounted by the
 * summary. Both tests passed the whole time.
 */
const FINISHED = REVIEW.slice(REVIEW.indexOf("if (finished) {"), REVIEW.indexOf("return (\n    <div>"));

test("the screen a session ends on can say a rating was lost", () => {
  assert.ok(FINISHED.length > 200, "couldn't find the finished branch");
  assert.match(FINISHED, /\{notice\}/, "the summary screen has nothing to show a failed write with");
});

/** Everything the summary branch returns before: the cards themselves. */
const MIDSESSION = REVIEW.slice(REVIEW.indexOf("return (\n    <div>"));

test("the screen the cards are on can say it too", () => {
  // The way this fix could break on its way past the bug: lifting the banner
  // out of this return is what makes it available to the summary, and leaving
  // it lifted without putting it back here would move the bug, not fix it.
  // This is also the screen the great majority of failures are seen on.
  assert.ok(MIDSESSION.length > 200, "couldn't find the mid-session return");
  assert.match(MIDSESSION, /\{notice\}/, "the screen the rating was made on has nothing to show a failed write with");
});

test("the warning is one element, so the two screens can't drift", () => {
  // Copied into both, they diverge: the bug being fixed here is a screen that
  // was missed once, and a second copy is a second chance to miss it.
  assert.equal(
    REVIEW.match(/\{t\("pack\.progressNotSaved"\)\}/g)?.length,
    1,
    "the message is written out more than once",
  );
  assert.match(REVIEW, /const notice = raised\.writeFailed && \(/);
});

test("the warning is not the colour of the panel it sits on", () => {
  // The summary card's own background is S.surface, which is what this banner
  // used for its background back when it only ever appeared elsewhere.
  const banner = REVIEW.slice(REVIEW.indexOf("const notice = raised.writeFailed"), REVIEW.indexOf("if (finished) {"));
  assert.doesNotMatch(banner, /background: S\.surface/);
  assert.match(banner, /#F87171/);
  assert.match(banner, /role="status"/, "a message that appears without being asked for has to be announced");
});

test("the lost rating is read before the count that contradicts it", () => {
  // session.rated counts cards this screen advanced past, not cards Postgres
  // kept, so the tiles are what the sentence is arguing with.
  assert.ok(
    FINISHED.indexOf("{notice}") < FINISHED.indexOf('t("review.reviewed")'),
    "the summary reports how much was reviewed before admitting some of it wasn't saved",
  );
});

test("the session state has one home rather than five", () => {
  // Five separate useStates were how the advance and the write could disagree.
  assert.match(REVIEW, /const \[session, setSession\] = useState\(START\);/);
  assert.doesNotMatch(REVIEW, /useState\(0\);/);
  assert.doesNotMatch(REVIEW, /setCurrent\(/);
  assert.doesNotMatch(REVIEW, /setFlipped\(/);
});

// ── the card is a new card on every advance ───────────────────────────

/**
 * The flip card's inner div animates its rotation (240ms). Rating sets the next
 * card and `flipped: false` in one render, so an unkeyed card turned the same
 * node back from 180deg to 0 while its back face — the side facing the student
 * for the first half of that turn — already held the NEXT card's answer. A
 * headless run at 390px caught two or three such frames on every rating of
 * /review and /weak-spots. The pack overlay never had it: `<button
 * key={current}` remounts its card. Keyed on the step rather than `current`
 * because a second look can deal the index that was just rated.
 */
test("the flip card is remounted on every advance, so it never turns back over the next card's answer", () => {
  const at = REVIEW.indexOf("onClick={() => setSession(flipCard)} aria-expanded={flipped}");
  assert.ok(at >= 0, "the flip card has moved");
  const card = tag(REVIEW, REVIEW.lastIndexOf("<button", at));
  assert.match(card, /\bkey=\{step\}/, "the card keeps its node across a rating and animates the next answer into view");
  assert.match(REVIEW, /const step = sessionStep\(session\);/);
});

test("the step the card is keyed on changes on every rating, a second look of the same index included", () => {
  // One card, rated Forgot: the second look deals index 0 again, so `current`
  // stays put — a key on `current` would keep the node and leak the answer.
  let s: SessionState = { ...START, flipped: true };
  const next = rateCard(s, "hard", 1);
  assert.ok(next && !next.finished);
  assert.equal(next.current, s.current, "the lap no longer re-deals the same index; this test needs a new case");
  assert.notEqual(sessionStep(next), sessionStep(s));

  // And across a whole session with a lap, strictly increasing.
  const eases: Ease[] = ["hard", "medium", "hard", "easy", "hard", "medium", "hard"];
  s = START;
  const seen = [sessionStep(s)];
  for (let i = 0; !s.finished; i++) {
    const r = rateCard({ ...s, flipped: true }, eases[i % eases.length], 4);
    assert.ok(r);
    s = r;
    if (!s.finished) seen.push(sessionStep(s));
  }
  assert.ok(seen.length > 4, "the session never reached its lap");
  for (let i = 1; i < seen.length; i++) assert.ok(seen[i] > seen[i - 1], `step repeated: ${seen.join(",")}`);
});

// ── Where focus goes after a rating ─────────────────────────────────────────
//
// The rating that was pressed is unmounted with its row and the card is a new
// node, so focus fell to <body> after every card: a keyboard or switch student
// started from the top of the page each time. The next card takes it, and only
// when nothing else holds it.

const el = (over: Partial<{ isConnected: boolean; disabled: boolean }> = {}) => ({
  isConnected: over.isConnected ?? true,
  matches: (selector: string) => selector === ":disabled" && (over.disabled ?? false),
});

test("focus is lost when nothing holds it: the body, no element, a removed one, a disabled one", () => {
  const body = el();
  assert.equal(focusIsLost(body, body), true);
  assert.equal(focusIsLost(null, body), true);
  assert.equal(focusIsLost(el({ isConnected: false }), body), true, "the rating button that was unmounted");
  assert.equal(focusIsLost(el({ disabled: true }), body), true, "a button disabled while the write is in flight");
});

test("a control the student went to keeps focus through a rating", () => {
  const body = el();
  // The tutor's field, the Exit link: connected, enabled, and not the body.
  assert.equal(focusIsLost(el(), body), false);
});

test("the session moves focus to the new card after a rating, only when it was lost, without scrolling", () => {
  const code = withoutComments(readFileSync(join(process.cwd(), "components/ReviewSession.tsx"), "utf8"));
  assert.match(
    code,
    /const focusedStep = useRef\(step\);\s*useEffect\(\(\) => \{\s*if \(focusedStep\.current === step\) return;\s*focusedStep\.current = step;\s*if \(focusIsLost\(document\.activeElement, document\.body\)\) firstCard\.current\?\.focus\(\{ preventScroll: true \}\);\s*\}, \[step\]\);/,
  );
  // The card on screen is the one the ref names, remounted per step.
  assert.match(code, /ref=\{firstCard\}/);
});
