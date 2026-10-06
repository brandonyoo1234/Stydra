/**
 * Signed-in screens on a phone: the boxes a long word used to walk out of.
 *
 * The document already inherits `overflow-wrap: break-word` (tests/wrapping),
 * and that is not enough inside a flex or grid row. `break-word` breaks a word
 * when the line is too short for it, but it does not shrink the item's
 * min-content width, and a flex or grid item is never laid out narrower than
 * that unless it says `min-width: 0`. So one unbroken pack title, username,
 * formula or URL set the width of its row, the row set the width of the page,
 * and the page scrolled sideways under the thumb.
 *
 * Measured with headless Chrome on a production build at 320, 360 and 390 wide
 * and at a 120% root font, before the classes held here:
 *
 *   - signed-in home: the exam link in the Today card stood 512px past the
 *     card, the page scrolled 484px sideways, and the heading and the sentence
 *     under it followed the link out of the card;
 *   - /friends: a 40-character username pushed Remove, Accept, Decline and the
 *     Pending label up to 298px past their list on all three tabs;
 *   - /solve: the restated problem stood 111px past the page and the subject
 *     chip 81px;
 *   - /onboarding: the username field stood 31px past its own border at 320,
 *     because a text input is as wide as its `size` unless told otherwise.
 *
 * After: none of them, in any of the ten locales. Each test names the one
 * class whose removal brings its overflow back.
 */
import { strict as assert } from "node:assert";
import { test } from "node:test";

import { src, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";

/** Every opening tag in a file whose text contains `marks`. */
function tagsWith(rel: string, marks: string): string[] {
  const code = withoutComments(src(rel));
  const out: string[] = [];
  for (let i = code.indexOf(marks); i !== -1; i = code.indexOf(marks, i + 1)) {
    const open = code.lastIndexOf("<", i);
    const opening = tag(code, open);
    if (open + opening.length > i) out.push(opening);
  }
  return out;
}

/** The class list of an opening tag, as words. */
function classes(opening: string): string[] {
  const m = /className=(?:"([^"]*)"|\{`([^`]*)`\})/.exec(opening);
  assert.ok(m, `no className on ${opening.replace(/\s+/g, " ").slice(0, 100)}`);
  return (m[1] ?? m[2]).split(/\s+/);
}

/** The opening tag of the element that directly encloses the first `marks`. */
function parentOf(rel: string, marks: string): string {
  const code = withoutComments(src(rel));
  const at = code.indexOf(marks);
  assert.notEqual(at, -1, `${rel} no longer contains ${marks}`);
  const open = code.lastIndexOf("<", code.lastIndexOf("<", at) - 1);
  return tag(code, open);
}

test("home: the Today card's text column can be narrower than a pack title", () => {
  const HOME = "app/signed-in-home.tsx";
  const column = parentOf(HOME, '{t("home.today")}');
  assert.ok(
    classes(column).includes("min-w-0"),
    "The column holding Today's heading is a grid item with no `min-w-0`, so the exam link's " +
      "unbroken pack title sets its width and the card, the heading and the page all follow it " +
      "off the right edge of the phone.",
  );

  const titles = tagsWith(HOME, "truncate text-xs font-semibold");
  assert.equal(titles.length, 1, "the exam link's pack title");
  const cls = classes(titles[0]);
  assert.ok(
    cls.includes("min-w-0") && cls.includes("truncate"),
    "The pack title beside the exam pill has to be allowed to shrink (`min-w-0`) for its " +
      "`truncate` to have anything to cut.",
  );
});

test("friends: a long username wraps inside its row and the buttons keep their width", () => {
  const PAGE = "app/friends/page.tsx";
  const code = withoutComments(src(PAGE));

  const names = tagsWith(PAGE, "{{ color: S.text }}").filter((t) => t.startsWith("<span"));
  const nameRows = names.filter((t) => classes(t).includes("font-medium"));
  const shown = code.split("{displayName(").length - 1;
  assert.equal(nameRows.length, shown, "one name span per list that shows a username");
  assert.ok(shown >= 4, "friends, sent, received and search each show a username");
  for (const t of nameRows) {
    const cls = classes(t);
    assert.ok(
      cls.includes("min-w-0") && cls.includes("wrap-anywhere"),
      `A username span is missing \`min-w-0 wrap-anywhere\` (${cls.join(" ")}): a name with no ` +
        "break in it then pushes Remove, Accept or Pending past the edge of the list.",
    );
  }

  assert.equal(
    code.split('<div className="flex min-w-0 items-center gap-3">').length - 1,
    shown,
    "every list's avatar-and-name holder carries `min-w-0`",
  );

  const button = /className=\{`\$\{variant === "primary" \? "btn-glow" : "btn-ghost"\} ([^`]*)`\}/.exec(code);
  assert.ok(button, "HoverButton's class list");
  assert.ok(
    button[1].split(/\s+/).includes("shrink-0"),
    "Remove, Accept and Decline must not be squeezed by the name beside them: `shrink-0`.",
  );
  assert.ok(
    code.includes('<div className="flex shrink-0 gap-2">'),
    "The Accept/Decline pair is one flex item of the row and must keep its width: `shrink-0`.",
  );
});

test("solve: the subject chip and the restated problem break inside the page", () => {
  const PAGE = "app/solve/page.tsx";
  const code = withoutComments(src(PAGE));

  const p = /<p className="([^"]*)" style=\{\{ color: S\.muted \}\}>\{plain\(problem\)\}/.exec(code);
  assert.ok(p, "the restated problem's paragraph");
  for (const c of ["min-w-0", "wrap-anywhere"]) {
    assert.ok(
      p[1].split(/\s+/).includes(c),
      `The restated problem is a flex item and lost \`${c}\`: a formula or URL with no space in ` +
        "it then stands past the right edge and the page scrolls sideways.",
    );
  }

  const chip = /<span className="([^"]*)"\s*style=\{\{ background: TINT, border: `1px solid \$\{TINT_BORDER\}`, color: S\.primary \}\}>\s*\{plain\(subject\)\}/.exec(code);
  assert.ok(chip, "the subject chip");
  const cls = chip[1].split(/\s+/);
  for (const c of ["max-w-full", "wrap-anywhere"]) {
    assert.ok(cls.includes(c), `The subject chip lost \`${c}\`: a subject with one long word then leaves the page.`);
  }
  assert.ok(
    !cls.includes("rounded-full"),
    "A chip that can wrap onto two lines cannot be `rounded-full`: the radius becomes half its " +
      "height and the corners cut into the first and last words.",
  );
});

test("onboarding: the username field shrinks to the room beside the @", () => {
  const fields = tagsWith("app/onboarding/page.tsx", 'id="onboarding-username"').filter((t) => t.startsWith("<input"));
  assert.equal(fields.length, 1, "one username input");
  const cls = classes(fields[0]);
  assert.ok(
    cls.includes("min-w-0") && cls.includes("flex-1"),
    "A text input is as wide as its `size` (about 20 characters) unless it has `min-w-0`; at 320 " +
      "wide that is 31px more than the bordered box it sits in, and the box clips what is typed.",
  );
});

test("settings: the push row's words give way to its button", () => {
  const column = parentOf("app/settings/page.tsx", '{t("settings.pushReminders")}');
  assert.ok(
    classes(column).includes("min-w-0"),
    "The text beside Turn on is a flex item, and without `min-w-0` it is never narrower than its " +
      "longest word. In German that word is Benachrichtigungen: at 320 wide the column kept its " +
      "width and the Einschalten button stood 39px past the card's edge.",
  );
});

test("settings: the reminders row keeps its could-not-load sentence inside the card", () => {
  const PAGE = "app/settings/page.tsx";
  const column = parentOf(PAGE, '{t("settings.studyReminders")}</p>');
  assert.ok(
    classes(column).includes("min-w-0"),
    "The reminders row's text column is a flex item with no `min-w-0`, so it keeps the width of " +
      "its longest word and whatever sits beside it is pushed past the card.",
  );

  const failed = tagsWith(PAGE, "text-right").filter((t) => t.startsWith("<p") && classes(t).includes("shrink-0"));
  assert.equal(failed.length, 1, "the sentence shown in place of the switch when the read failed");
  const cls = classes(failed[0]);
  assert.ok(
    cls.includes("w-2/5") && cls.includes("max-w-[12rem]"),
    "In place of the switch the row shows a sentence that does not shrink and may be 12rem wide. " +
      "On a phone that is most of the row: in German at a 120% font it stood 98px past the card. " +
      "`w-2/5` gives it a share of the row instead, and the 12rem cap still holds on a wide screen.",
  );
});

test("load failed: the sentence's floor is never wider than the banner it is in", () => {
  const BANNER = "components/LoadFailed.tsx";
  const sentences = tagsWith(BANNER, "flex-1").filter((t) => t.startsWith("<span"));
  assert.equal(sentences.length, 1, "the could-not-load sentence");
  const cls = classes(sentences[0]);
  assert.ok(
    !cls.includes("min-w-[12rem]"),
    "A bare `min-w-[12rem]` is 230px at a 120% font. Inside the home hero card on a 320px phone " +
      "the banner's row is about 170px, and the sentence stood up to 46px past its red border.",
  );
  assert.ok(
    cls.includes("min-w-[min(12rem,100%)]"),
    "The sentence keeps a floor, so Try again drops under it and does not squeeze it into a " +
      "20-character column — but the floor is `min(12rem,100%)`: the row's width when that is less.",
  );
  assert.ok(
    classes(parentOf(BANNER, '{t("common.loadFailed")}')).includes("flex-wrap"),
    "The floor only sends Try again to the next line if the banner's row may wrap.",
  );
});
