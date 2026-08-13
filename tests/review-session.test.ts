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
import { START, flipCard, rateCard, sessionProgress, type SessionState } from "../lib/review-session";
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
  assert.deepEqual(START, { current: 0, flipped: false, finished: false, rated: 0, easy: 0, hard: 0 });
});

// ── the two numbers under the card ────────────────────────────────────

/**
 * Every state a session passes through, in order, from the first card face
 * down to the summary. Ratings alternate so `easy` and `rated` diverge.
 */
function walk(total: number): SessionState[] {
  const states: SessionState[] = [START];
  let s = START;
  for (let i = 0; i < total; i++) {
    s = flipCard(s);
    states.push(s);
    const next = rateCard(s, i % 2 === 0 ? "easy" : "hard", total);
    assert.ok(next, `card ${i} of ${total} refused a rating`);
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
  for (const total of totals) {
    for (const state of walk(total)) {
      const { done, left, percent } = sessionProgress(state, total);
      assert.equal(done + left, total, `${JSON.stringify(state)} of ${total}`);
      // The line under the card and the panel at the end are the same count.
      assert.equal(done, state.rated, `${JSON.stringify(state)} of ${total}`);
      assert.equal(percent, (done / total) * 100);
      if (state.finished) ended++;
      else mid++;
    }
  }
  assert.ok(mid > 0 && ended > 0, `${mid} mid-session, ${ended} finished`);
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
  assert.match(RATE, /if \(!next \|\| ratedAt\.current === current\) return;/);
  assert.match(RATE, /ratedAt\.current = current;/);
  assert.match(REVIEW, /const ratedAt = useRef\(-1\);/);
});

test("a rating that never saved is recorded rather than shrugged off", () => {
  // It used to be cleared by the next card that saved, which told a student
  // their schedule was fine about the one card it had lost.
  assert.match(RATE, /if \(error\) failed\(\);/);
  assert.doesNotMatch(RATE, /setWriteError\([^)]*null\)/);
  // A write that rejects outright is the same failure as one that reports an
  // error, and used to be an unhandled rejection with nothing on screen.
  assert.match(RATE, /\}, failed\);/);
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
