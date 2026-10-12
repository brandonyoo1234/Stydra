/**
 * The end of a pack's own study session, its rating row and its history banner.
 *
 * Three things on app/pack/[id]/page.tsx, the first session every new account
 * has:
 *
 * - It ended flat. The daily review bursts confetti on the rating that
 *   finishes it and a perfect quiz does too; six cards all rated here ended on
 *   a still icon. The decision is `finishCelebrates` (lib/study-finish.ts),
 *   run below against real deals; where the screen asks it is pinned against
 *   the source, the way tests/pack-study-today.test.ts pins this screen's
 *   entrances, because there is no DOM in this suite.
 * - The three rating buttons were 42 px in a slot whose other tenants, Prev
 *   and Next, are 44 px, so the card moved a pixel on every flip.
 * - The history banner's sentence had a 12rem floor: wider than its row on a
 *   320 px phone with text enlarged, where it stood past the red box.
 *
 * And three more, a wave later:
 *
 * - Recall burst at 0 of 6. Its finish is graded, so it needs one answer that
 *   was right or partly right (`known`).
 * - Study again during the burst left the canvas falling over the new pass's
 *   first card. Both restarts take the flag down.
 * - The study card had no "3 in a row". The list behind it is `runAfterPress`,
 *   run below the way `handleRate` feeds it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Ease } from "../lib/spaced-repetition";
import { dealOver, newDeal, rateInDeal, type Deal } from "../lib/study-deck";
import { finishCelebrates, NO_RUN, quietRun, runAfterPress, runEases, type PackRun } from "../lib/study-finish";
import { ratingRun } from "../lib/study-fx";
import { src } from "./source-scan";
import { withoutComments, withoutCssComments } from "./strip-comments";

const PACK = withoutComments(src("app/pack/[id]/page.tsx"));

/** The text of a block that starts at `open` and runs to the first `close` after it. */
function block(open: string, close: string): string {
  const at = PACK.indexOf(open);
  assert.notEqual(at, -1, `the pack screen no longer has \`${open}\``);
  const end = PACK.indexOf(close, at);
  assert.notEqual(end, -1, `no \`${close}\` after \`${open}\``);
  return PACK.slice(at, end + close.length);
}

/** Press the ratings in order, the way `handleRate` does, and say which presses burst. */
function bursts(eases: Ease[], total: number): boolean[] {
  let deal: Deal<null> = newDeal<null>();
  return eases.map((ease) => {
    const { next } = rateInDeal(deal, ease, total, undefined);
    const fired = finishCelebrates({
      wasOver: dealOver(deal, total), isOver: dealOver(next, total), rated: next.rated.size,
    });
    deal = next;
    return fired;
  });
}

test("the rating that finishes the deck bursts, and only that one", () => {
  assert.deepEqual(bursts(["easy", "easy", "easy", "easy", "easy", "easy"], 6), [false, false, false, false, false, true]);
  assert.deepEqual(bursts(["medium"], 1), [true]);
});

test("a pass that ends with a Hard card owed its second look waits for the lap", () => {
  // Card one Forgot: after the sixth rating the first card is on screen again,
  // and a burst over a card still being asked is a celebration of nothing.
  assert.deepEqual(bursts(["hard", "easy", "easy", "easy", "easy", "easy"], 6), [false, false, false, false, false, false]);
  // The second look finishes it, whatever is pressed on it.
  assert.deepEqual(bursts(["hard", "easy", "easy", "easy", "easy", "easy", "hard"], 6).at(-1), true);
  // Two owed: the first second look is not the end either.
  assert.deepEqual(bursts(["hard", "hard", "easy", "easy", "easy"], 3), [false, false, false, false, true]);
});

test("nothing bursts on a session already over, one not over, or one that rated nothing", () => {
  assert.equal(finishCelebrates({ wasOver: false, isOver: true, rated: 6 }), true);
  assert.equal(finishCelebrates({ wasOver: true, isOver: true, rated: 6 }), false, "a finished session burst a second time");
  assert.equal(finishCelebrates({ wasOver: false, isOver: false, rated: 5 }), false, "a session with a card left burst");
  assert.equal(finishCelebrates({ wasOver: false, isOver: true, rated: 0 }), false, "a session that rated nothing burst");
});

test("both overlays draw the burst from a flag that starts down and comes down when it is done", () => {
  assert.match(PACK, /import \{ Confetti \} from "@\/components\/Confetti";/);
  const drawn = PACK.match(/<Confetti fire=\{confetti\} onDone=\{\(\) => setConfetti\(false\)\} \/>/g) ?? [];
  assert.equal(drawn.length, 2, "one <Confetti> in the study overlay and one in recall");
  assert.equal((PACK.match(/<Confetti\b/g) ?? []).length, 2, "a <Confetti> that is not fired from the flag");
  const flags = PACK.match(/const \[confetti, setConfetti\] = useState\((\w*)\);/g) ?? [];
  // `useState(false)`: a flag that starts up is a burst on every mount — every
  // reload, every reopened session.
  assert.deepEqual(flags, Array(2).fill("const [confetti, setConfetti] = useState(false);"));
});

test("the flag goes up in the press that finishes the session and nowhere else", () => {
  const raises = PACK.match(/^.*setConfetti\(true\).*$/gm) ?? [];
  assert.equal(raises.length, 2, "the burst is raised in exactly two places: the rating handler and recall's Next");
  for (const line of raises) assert.match(line, /^\s*if \(finishCelebrates\(\{.*\}\)\) setConfetti\(true\);$/, `raised without asking finishCelebrates: ${line.trim()}`);

  // Study: inside `handleRate`, on the deal before the press and the deal after it.
  const handleRate = block("const handleRate = useCallback((ease: Ease) => {", "}, [current, total, onRate, deck.done, backGuard, deal, liveProgress]);");
  assert.match(handleRate, /finishCelebrates\(\{ wasOver: dealOver\(deal, total\), isOver: dealOver\(next, total\), rated: next\.rated\.size \}\)/);

  // Recall: inside `next`, on the branch that ends the deck, counted off the answers marked.
  const next = block("function next() {", "\n  }\n");
  // And off what was right or partly right, not off what was answered.
  assert.match(next, /\} else \{\s*setDone\(true\);\s*if \(finishCelebrates\(\{ wasOver: done, isOver: true, rated: answered, known: tally\.correct \+ tally\.partial \}\)\) setConfetti\(true\);/);

  // Never from Exit (both overlays' `exit` draw a summary too), never from an
  // effect — an effect on `passDone` or `done` fires on a mount that restores
  // one — and never from Restart.
  for (const m of PACK.matchAll(/const exit = useCallback\(\(\) => \{[\s\S]*?\n {2}\}, \[/g)) assert.doesNotMatch(m[0], /setConfetti/);
  assert.equal([...PACK.matchAll(/const exit = useCallback\(/g)].length >= 2, true);
  for (const m of PACK.matchAll(/useEffect\(\(\) => \{[\s\S]*?\n {2}\}, \[[^\]]*\]\);/g)) assert.doesNotMatch(m[0], /setConfetti\(true\)/, "the burst is raised from an effect");
});

test("each rating button is as tall as the Prev and Next it takes the place of", () => {
  for (const key of ["1", "2", "3"]) {
    const button = PACK.match(new RegExp(`aria-keyshortcuts="${key}"\\s+className="([^"]*)"`));
    assert.ok(button, `no rating button on key ${key}`);
    const classes = button[1].split(/\s+/);
    assert.ok(classes.includes("min-h-11"), `rating ${key} is ${button[1]} — 42 px beside a 44 px Prev, so the card moves on every flip`);
    assert.ok(classes.includes("tap-y") && classes.includes("flex-1"), `rating ${key} lost its tap area or its share of the row`);
  }
});

test("the history banner's sentence cannot be wider than its row", () => {
  assert.doesNotMatch(PACK, /min-w-\[12rem\]/, "a bare 12rem floor: 230 px at 120% text, in a row 244 px wide that also holds Retry");
  assert.match(PACK, /<span className="flex-1 min-w-\[min\(12rem,100%\)\]">\{t\("pack\.historyFailed"\)\}<\/span>/);
});

test("a recall round with nothing right or partly right does not burst", () => {
  // Six typed answers, all marked "Not quite": 160 pieces of confetti over a
  // summary that reads 0 correct.
  assert.equal(finishCelebrates({ wasOver: false, isOver: true, rated: 6, known: 0 }), false, "a round with nothing right burst");
  assert.equal(finishCelebrates({ wasOver: false, isOver: true, rated: 6, known: 1 }), true, "one partly right answer is something to celebrate");
  assert.equal(finishCelebrates({ wasOver: false, isOver: true, rated: 6, known: 6 }), true);
  // The other three conditions still hold with something known.
  assert.equal(finishCelebrates({ wasOver: true, isOver: true, rated: 6, known: 6 }), false);
  assert.equal(finishCelebrates({ wasOver: false, isOver: false, rated: 5, known: 5 }), false);
  // The flashcards pass none: a rating is the student's own word, and six
  // cards all rated Forgot are still a finished pass.
  assert.equal(finishCelebrates({ wasOver: false, isOver: true, rated: 6 }), true);
  const study = block("const handleRate = useCallback((ease: Ease) => {", "}, [current, total, onRate, deck.done, backGuard, deal, liveProgress]);");
  assert.doesNotMatch(study, /known:/, "the flashcard finish was given a grade it does not have");
});

/** The body of each `function restart() { … }` on the screen, study first. */
function restarts(): string[] {
  return [...PACK.matchAll(/\n {2}function restart\(\) \{\n[\s\S]*?\n {2}\}\n/g)].map((m) => m[0]);
}

test("Study again and Recall again end the burst of the round before", () => {
  const bodies = restarts();
  assert.equal(bodies.length, 2, "one restart in the study overlay and one in recall");
  for (const body of bodies) assert.match(body, /\bsetConfetti\(false\);/, `a restart leaves the last round's confetti over the first card:${body}`);
  // And the study card's run starts from nothing.
  assert.match(bodies[0], /\bsetRun\(NO_RUN\);/, "Study again kept the last pass's run");
});

test("the burst's canvas is the overlay's first child, whatever is drawn under it", () => {
  // Drawn only on the card, or only off the summary, the element is gone at
  // the moment the flag goes up: the summary is what the finish puts on screen.
  const drawn = [...PACK.matchAll(/role="dialog"[^>]*>\s*(?:\{\s*\}\s*)?<Confetti fire=\{confetti\} onDone=\{\(\) => setConfetti\(false\)\} \/>/g)];
  assert.equal(drawn.length, 2, "a <Confetti> is no longer directly inside its overlay");
  assert.doesNotMatch(PACK, /(?:&&|\?|:)\s*\(?\s*<Confetti\b/, "a <Confetti> behind a condition");
});

/** Feed presses the way `handleRate` does and answer the count the badge is given. */
function runOf(presses: { card: number; ease: Ease; secondLook?: boolean }[], from: PackRun = NO_RUN): PackRun {
  return presses.reduce((run, p) => runAfterPress(run, { card: p.card, ease: p.ease, secondLook: p.secondLook ?? false }), from);
}
const count = (run: PackRun) => ratingRun(runEases(run));

test("Got it and Easy carry the run on the pack's card and Forgot ends it", () => {
  assert.equal(count(NO_RUN), 0);
  assert.equal(NO_RUN.live, false);
  const three = runOf([{ card: 0, ease: "medium" }, { card: 1, ease: "easy" }, { card: 2, ease: "medium" }]);
  assert.equal(count(three), 3);
  assert.equal(three.live, true, "the press that earned the count is the one the badge answers");
  // Got it, Got it, Forgot, Got it: one in a row, which the badge does not name.
  const after = runOf([{ card: 0, ease: "medium" }, { card: 1, ease: "medium" }, { card: 2, ease: "hard" }, { card: 3, ease: "medium" }]);
  assert.equal(count(after), 1);
  assert.equal(count(runOf([{ card: 0, ease: "medium" }, { card: 1, ease: "hard" }])), 0);
});

test("a second look is not a rating: the run stays as it was and goes quiet", () => {
  const pass = runOf([{ card: 0, ease: "hard" }, { card: 1, ease: "medium" }, { card: 2, ease: "easy" }]);
  assert.equal(count(pass), 2);
  // Easy on the second look of card 0 does not make it three, and Forgot on
  // it does not end the two.
  for (const ease of ["easy", "hard"] as const) {
    const lap = runAfterPress(pass, { card: 0, ease, secondLook: true });
    assert.deepEqual(lap.ratings, pass.ratings, `a second look rated ${ease} changed the run`);
    assert.equal(lap.live, false, "a second look bumped the badge");
  }
  // Back from a pause: the same count, not acted out again.
  assert.deepEqual(quietRun(pass), { ratings: pass.ratings, live: false });
});

test("a correction with Prev takes the place of that card's rating and adds no card", () => {
  const three = runOf([{ card: 0, ease: "medium" }, { card: 1, ease: "medium" }, { card: 2, ease: "medium" }]);
  // Card 1 again, still known: three cards known, not four.
  const same = runAfterPress(three, { card: 1, ease: "easy", secondLook: false });
  assert.equal(same.ratings.length, 3, "a correction was counted as another card");
  assert.equal(count(same), 3);
  assert.deepEqual(runEases(same), ["medium", "easy", "medium"], "the correction moved the card in the order");
  // Card 1 corrected to Forgot: the run is what came after it.
  assert.equal(count(runAfterPress(three, { card: 1, ease: "hard", secondLook: false })), 1);
  // Card 2, the newest, corrected to Forgot: nothing in a row.
  assert.equal(count(runAfterPress(three, { card: 2, ease: "hard", secondLook: false })), 0);
});

test("the study card wears the review's badge, fed by every press, beside the card and not in it", () => {
  const handleRate = block("const handleRate = useCallback((ease: Ease) => {", "}, [current, total, onRate, deck.done, backGuard, deal, liveProgress]);");
  // `practice` is `rateInDeal`'s word for a second look; `current` is the card pressed on.
  assert.match(handleRate, /const \{ next, gradeFrom, secondLook: practice \} = rateInDeal\(/);
  assert.match(handleRate, /setRun\(\(r\) => runAfterPress\(r, \{ card: current, ease, secondLook: practice \}\)\);/);
  assert.equal((PACK.match(/const \[run, setRun\] = useState<PackRun>\(NO_RUN\);/g) ?? []).length, 1);

  // One badge on this screen, with the review's sentence ("cards known", not
  // "questions answered correctly"), after the card's button has closed: the
  // card's name stays its question and the badge does not turn over with it.
  // The file's other badge is Write mode's, fed its verdicts
  // (tests/recall-feedback.test.ts); the two modes are never on screen at once.
  assert.equal((PACK.match(/<StreakBadge\b/g) ?? []).length, 2);
  assert.equal((PACK.match(/<StreakBadge run=\{ratingRun\(/g) ?? []).length, 1);
  assert.match(PACK, /<\/button>\s*<span data-run-anchor className="([^"]*)">\s*<StreakBadge run=\{ratingRun\(runEases\(run\)\)\} live=\{run\.live\} labelKey="review\.inARow" \/>\s*<\/span>/);
  // The anchor takes no room and no taps, so the badge arriving moves nothing
  // and a tap on it still turns the card.
  const anchor = /<span data-run-anchor className="([^"]*)">/.exec(PACK)![1].split(/\s+/);
  for (const c of ["absolute", "h-0", "pointer-events-none"]) assert.ok(anchor.includes(c), `the badge's anchor lost ${c}`);
  // And what it is placed against is the card's own column.
  const column = /<div className="([^"]*)">\s*(?:\{\s*\}\s*)?<button ref=\{cardRef\} key=\{current\} type="button" onClick=\{\(\) => setFlipped\(\(f\) => !f\)\} aria-expanded=\{flipped\}/.exec(PACK);
  assert.ok(column, "the card's button lost the column it sits in");
  const columnClasses = column[1].split(/\s+/);
  for (const c of ["relative", "flex", "w-full", "max-w-xl"]) assert.ok(columnClasses.includes(c), `the card's column lost ${c}`);

  // The badge stands above the card's top edge, inside a column that scrolls
  // and centres the safe way: a card taller than the overlay has its edge on
  // the scroller's own, and whatever stands above that edge is cut off where
  // no scroll reaches (12 of the badge's 22.8 px, measured at 320x450 with a
  // 300-character answer and on every card at 568x320). So the column keeps
  // a top margin at least as tall as the badge's rise, bump included.
  const SPACING = 4; // px per Tailwind step: `--spacing: .25rem`
  const lift = anchor.map((c) => /^-top-(\d+(?:\.\d+)?)$/.exec(c)).find(Boolean);
  assert.ok(lift, "the anchor is no longer lifted with -top-N: re-derive the badge's rise");
  const css = withoutCssComments(src("app/globals.css"));
  const streak = /\.study-fx-streak \{([^}]*)\}/.exec(css)![1];
  const drop = /\btop: ([\d.]+)rem;/.exec(streak);
  assert.ok(drop, ".study-fx-streak no longer sets top in rem");
  const pad = /\bpadding: ([\d.]+)rem /.exec(streak);
  const size = /\bfont-size: ([\d.]+)rem;/.exec(streak);
  const leading = /\bline-height: ([\d.]+);/.exec(streak);
  assert.ok(pad && size && leading, ".study-fx-streak's box is no longer read from padding, font-size and line-height");
  const swell = /@keyframes study-fx-bump \{[^@]*?scale\(([\d.]+)\)[^@]*?scale\(([\d.]+)\)/.exec(css);
  assert.ok(swell, "study-fx-bump no longer scales");
  const height = Number(size[1]) * 16 * Number(leading[1]) + 2 * Number(pad[1]) * 16 + 2;
  const rise = Number(lift[1]) * SPACING - Number(drop[1]) * 16;
  const bump = (height * (Math.max(Number(swell[1]), Number(swell[2])) - 1)) / 2;
  assert.ok(rise > 0 && rise < height, `the badge should ride the card's edge, not ${rise}px over a ${height}px pill`);
  const room = columnClasses.map((c) => /^mt-(\d+(?:\.\d+)?)$/.exec(c)).find(Boolean);
  assert.ok(room, "the card's column has no top margin: the badge is cut off above a card taller than the overlay");
  assert.ok(Number(room[1]) * SPACING >= rise + bump,
    `the column's ${Number(room[1]) * SPACING}px top margin is under the badge's ${rise}px rise and ${bump.toFixed(1)}px bump`);

  // Keep studying draws the card again with a count from before the pause.
  assert.match(PACK, /<button onClick=\{\(\) => \{ setPaused\(false\); setRun\(quietRun\); \}\}/);
});
