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
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Ease } from "../lib/spaced-repetition";
import { dealOver, newDeal, rateInDeal, type Deal } from "../lib/study-deck";
import { finishCelebrates } from "../lib/study-finish";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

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
  assert.match(next, /\} else \{\s*setDone\(true\);\s*if \(finishCelebrates\(\{ wasOver: done, isOver: true, rated: answered \}\)\) setConfetti\(true\);/);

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
