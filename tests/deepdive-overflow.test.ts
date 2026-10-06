/**
 * The two buttons under a finished deep dive, on a small phone.
 *
 * Regenerate and Study flashcards shared one flex row that could not wrap. A
 * flex item in such a row is squeezed to its narrowest before the row
 * overflows, and with `overflow-wrap` inherited the narrowest a label gets is
 * a syllable. Measured in headless Chrome on a production build, signed in,
 * with a saved article open:
 *
 *   - 320px wide, text at 120%, German: "Neu generieren" four lines tall in a
 *     77px button, and "Karteikarten lernen →" 26px past the right edge of its
 *     own green button. English: "Study flashcards →" 7px past its button.
 *     Sinhala: Regenerate on five lines.
 *   - 390px, text at 100%, English: "Regenerate" already cut in two.
 *
 * With `flex-wrap` each label is laid out at its full width first and the link
 * moves under the button when the pair does not fit the row. There is no
 * browser in `npm test`, so this holds the class the measurement depended on.
 */
import { strict as assert } from "node:assert";
import { test } from "node:test";

import { src, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";

const PAGE = withoutComments(src("app/deepdive/page.tsx"));

/** The class list of an opening tag, as words. */
function classes(opening: string): string[] {
  const m = /className="([^"]*)"/.exec(opening);
  assert.ok(m, `no className on ${opening.replace(/\s+/g, " ").slice(0, 100)}`);
  return m[1].split(/\s+/);
}

/** The opening tag that `marks` is the text of, and where it starts. */
function ownerOf(marks: string): { opening: string; at: number } {
  const text = PAGE.indexOf(marks);
  assert.notEqual(text, -1, `app/deepdive/page.tsx no longer contains ${marks}`);
  assert.equal(PAGE.indexOf(marks, text + 1), -1, `${marks} is drawn once`);
  const at = PAGE.lastIndexOf("<", text);
  return { opening: tag(PAGE, at), at };
}

test("deep dive: Regenerate and Study flashcards may take a line each", () => {
  const button = ownerOf('{t("deepdive.regenerate")}');
  const link = ownerOf('{t("deepdive.studyFlashcards")}');
  assert.ok(button.opening.startsWith("<button"), "Regenerate is a button");
  assert.ok(link.opening.startsWith("<Link"), "Study flashcards is a link");

  // The element both sit in: the nearest tag opened before the button, with
  // no div closed between it and the link.
  const rowAt = PAGE.lastIndexOf("<", button.at - 1);
  const row = tag(PAGE, rowAt);
  assert.ok(row.startsWith("<div"), `the footer row, not ${row.slice(0, 40)}`);
  assert.ok(!PAGE.slice(rowAt, link.at).includes("</div>"), "the link is in the same row as the button");

  const cls = classes(row);
  assert.ok(cls.includes("flex"), "the footer is a flex row");
  assert.ok(
    cls.includes("flex-wrap"),
    "Without `flex-wrap` the two buttons share one line at any width. In German on a 320px " +
      "phone with text at 120%, \"Karteikarten lernen\" ran 26px out of its green button and " +
      "\"Neu generieren\" broke across four lines.",
  );
  assert.ok(cls.includes("gap-3"), "wrapped, the gap is also what separates the two lines");

  for (const [name, opening] of [["Regenerate", button.opening], ["Study flashcards", link.opening]] as const) {
    const own = classes(opening);
    assert.ok(
      own.includes("btn-ghost") || own.includes("btn-glow"),
      `${name} is one of the two button classes, which are 44px tall under a thumb (tests/tap-target).`,
    );
    assert.ok(
      !own.some((c) => /^(h|max-h)-/.test(c)),
      `${name} sets its own height (${own.join(" ")}), which opts it out of the 44px floor.`,
    );
  }
});
