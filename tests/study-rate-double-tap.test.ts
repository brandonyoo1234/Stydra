/**
 * A second tap on a rating does not skip a card.
 *
 * Rating a card turns it face down on the next one, and the row under the
 * card changes from Forgot / Almost / Got it to Prev and Next, in the same
 * place on the screen. A double tap on "Got it" therefore landed its second
 * tap on Next: measured on a 390 px and a 320 px phone, card 2 of 40 went to
 * card 4 with card 3 never shown. A double tap on "Forgot" landed on Prev and
 * went back to the card just rated.
 *
 * So the Prev and Next buttons ask `nextPressTaken` (lib/next-press.ts)
 * whether the press came long enough after the last rating to be meant. The
 * arrow keys and a swipe are not asked: neither can be a tap that was aimed at
 * a rating button.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { NEXT_PRESS_GUARD_MS, nextPressTaken } from "../lib/next-press";

const PAGE = withoutComments(src("app/pack/[id]/page.tsx"));

test("a press this soon after a rating is not taken, and one a moment later is", () => {
  assert.equal(nextPressTaken(1000, 1120), false, "the second tap of a double tap is taken as a press on Next");
  assert.equal(nextPressTaken(1000, 1000 + NEXT_PRESS_GUARD_MS + 100), true);
  // Nothing rated yet: Next is Next.
  assert.equal(nextPressTaken(null, 5), true);
});

test("every rating records when it was pressed, from the time the browser put on the click", () => {
  assert.match(PAGE, /const press = useRef\(pressStamp\(\)\);/);
  assert.match(PAGE, /const ratedAt = useRef<number \| null>\(null\);/);
  const rate = /const handleRate = useCallback\(\(ease: Ease\) => \{\s*ratedAt\.current = press\.current\.take\(\);/.exec(PAGE);
  assert.ok(rate, "a rating does not say when it happened");
  // Both rows sit inside the one element that notes a click on its way down,
  // so the rating's handler finds the time of its own press there.
  assert.match(PAGE, /const notePress = useCallback\(\(e: React\.MouseEvent\) => \{\s*press\.current\.note\(e\);/);
  const noted = /<div className="contents" onClickCapture=\{notePress\}>\s*\{flipped \? \(([\s\S]*?)\n            \)\}\s*<\/div>/.exec(PAGE);
  assert.ok(noted, "the rating row and the Prev and Next row are not inside the element that notes the click");
  for (const ease of ["hard", "medium", "easy"]) assert.ok(noted[1].includes(`onClick={() => handleRate("${ease}")}`), `the ${ease} button is outside it`);
  assert.ok(noted[1].includes("onClick={goPrev}") && noted[1].includes("onClick={goNext}"));
});

test("the Prev and Next buttons ignore a press that lands right after a rating", () => {
  const hold = /const holdSecondTap = useCallback\(\(e: React\.MouseEvent\) => \{\s*if \(!nextPressTaken\(ratedAt\.current, press\.current\.take\(\)\)\) e\.stopPropagation\(\);/.exec(PAGE);
  assert.ok(hold, "nothing asks nextPressTaken before Prev or Next hears a click");
  // The row that holds the two buttons, and nothing else that can be pressed,
  // stops the click on its way down to them.
  const row = /<div key="nav" className="[^"]*" onClickCapture=\{holdSecondTap\}>([\s\S]*?)\n              <\/div>/.exec(PAGE);
  assert.ok(row, "the Prev and Next row does not hold a second tap back");
  const pressed = [...row[1].matchAll(/onClick=\{([^}]*)\}/g)].map((m) => m[1]);
  assert.deepEqual(pressed, ["goPrev", "goNext"]);
  // And those two buttons are nowhere else in the study screen.
  assert.equal(PAGE.split("onClick={goPrev}").length - 1, 1);
  assert.equal(PAGE.split("onClick={goNext}").length - 1, 1);
  assert.equal(PAGE.split("holdSecondTap").length - 1, 2);
});

test("the arrow keys move at once, whatever was just rated", () => {
  assert.ok(PAGE.includes('if (e.code === "ArrowRight") { goNext(); return; }'), "ArrowRight goes through the tap guard");
  assert.ok(PAGE.includes('if (e.code === "ArrowLeft") { goPrev(); return; }'), "ArrowLeft goes through the tap guard");
  // The moves themselves ask nothing: the question is put to a click, on the
  // row, and to nothing else.
  assert.equal(PAGE.split("nextPressTaken(").length - 1, 1);
});
