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
 *
 * And the pill above the article's heading, which carries the pack's title.
 * That is the student's own text, and the pill was an `inline-block` with
 * nothing to hold it: such a box is never narrower than its longest unbroken
 * run, so a pasted filename, an address or a title without spaces set the
 * width of the screen. Measured the same way with a 90-character title of one
 * word: the pill ran from 57 to 665px on a 320px phone, and on a 360px one,
 * the document was 665px wide, and the whole article slid sideways. With
 * `max-w-full wrap-anywhere` the pill ends on the panel's content edge (263
 * of 320, 303 of 360), the document is as wide as the phone, and a title of
 * ordinary length is the same 94 by 26px pill it was. The browser measurement
 * is the proof; this holds the classes it depended on.
 */
import { strict as assert } from "node:assert";
import { test } from "node:test";

import { src, tag, tagEnd } from "./source-scan";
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

test("deep dive: the pack-title pill is held to its panel and may break a long word", () => {
  const pill = ownerOf("{article.packTitle}");
  assert.ok(pill.opening.startsWith("<div"), `the pill, not ${pill.opening.slice(0, 40)}`);
  const cls = classes(pill.opening);

  assert.ok(
    cls.includes("max-w-full"),
    "The pill is an inline-block, which is as wide as its longest unbroken run. Without " +
      "`max-w-full` a 90-character title of one word put its right edge at 665px on a 320px " +
      `phone and the whole deep dive scrolled sideways: ${cls.join(" ")}`,
  );
  assert.ok(
    cls.includes("wrap-anywhere"),
    "`max-w-full` alone caps the box and lets the text paint out of it: a run with no space " +
      "has nowhere to break unless `wrap-anywhere` gives it one. (`truncate` would also hold " +
      "it, but the pack's full title is drawn nowhere else on this screen.)",
  );
  assert.ok(
    !cls.includes("whitespace-nowrap") && !cls.includes("truncate"),
    `The pill keeps its title on one line (${cls.join(" ")}), which undoes the break above.`,
  );
  assert.ok(
    !cls.includes("rounded-full"),
    "`rounded-full` on a pill that can now be four lines tall rounds each end by half its " +
      "height and cuts the corners of the first and last line. `rounded-2xl` draws one line " +
      "as the same pill.",
  );
  assert.ok(cls.includes("rounded-2xl"), "one line of title is still drawn as a pill");

  // Capped to the panel it sits in: its parent is the article's section, with
  // nothing between them that could be wider than the panel.
  const sectionAt = PAGE.lastIndexOf("<section", pill.at);
  const between = PAGE.slice(tagEnd(PAGE, sectionAt), pill.at);
  assert.ok(classes(tag(PAGE, sectionAt)).includes("panel"), "the pill sits in the article's panel");
  assert.ok(!/<(div|span|p|section)\b/.test(between), "the pill is the panel's own child, so `max-w-full` is the panel's width");
});
