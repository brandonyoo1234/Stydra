/**
 * The two buttons at the top of /profile, on a small phone.
 *
 * Settings and My packs share a flex row beside the logo, and the row could
 * not wrap. A flex item in such a row is squeezed to its narrowest before the
 * row overflows, and with `overflow-wrap` inherited the narrowest a label
 * gets is a syllable. Measured in headless Chrome, signed in:
 *
 *   - 320px wide, German: Settings squeezed to 122px and 68px tall, with
 *     "Einstellungen" broken inside the word, and My packs on two lines.
 *     Portuguese the same.
 *
 * `whitespace-nowrap` keeps each label on one line, so each button is the
 * 44px the button class gives it. Two whole labels and the logo do not always
 * fit a phone, so the row has `flex-wrap` and `justify-end`: the second button
 * goes under the first, against the right edge, and neither is crushed. After:
 * every button one line and 44px tall in German, Portuguese, Sinhala, French
 * and English at 320 and 360, none past the row's right edge at 296 (336 at
 * 360), no sideways scroll, and the logo's centre still answers as the logo.
 *
 * There is no browser in `npm test`: the measurement is the proof, and this
 * holds the classes it depended on.
 */
import { strict as assert } from "node:assert";
import { test } from "node:test";

import { src, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";

const PAGE = withoutComments(src("app/profile/page.tsx"));

/** The class list of an opening tag, as words. */
function classes(opening: string): string[] {
  const m = /className="([^"]*)"/.exec(opening);
  assert.ok(m, `no className on ${opening.replace(/\s+/g, " ").slice(0, 100)}`);
  return m[1].split(/\s+/);
}

/** The opening tag that `marks` is the text of, and where it starts. */
function ownerOf(marks: string): { opening: string; at: number } {
  const text = PAGE.indexOf(marks);
  assert.notEqual(text, -1, `app/profile/page.tsx no longer contains ${marks}`);
  assert.equal(PAGE.indexOf(marks, text + 1), -1, `${marks} is drawn once`);
  const at = PAGE.lastIndexOf("<", text);
  return { opening: tag(PAGE, at), at };
}

const settings = ownerOf('{t("profile.settings")}');
const packs = ownerOf('{t("profile.myPacks")}');
const rowAt = PAGE.lastIndexOf("<", settings.at - 1);
const row = tag(PAGE, rowAt);

test("profile header: Settings and My packs each keep their label on one line", () => {
  for (const [name, link, href] of [["Settings", settings, "/settings"], ["My packs", packs, "/dashboard"]] as const) {
    assert.ok(link.opening.startsWith("<Link"), `${name} is a link`);
    assert.ok(link.opening.includes(`href="${href}"`), `${name} goes to ${href}`);
    const cls = classes(link.opening);
    assert.ok(
      cls.includes("whitespace-nowrap"),
      `Without \`whitespace-nowrap\` ${name} is squeezed before the row gives up: on a 320px phone ` +
        `in German "Einstellungen" broke inside the word in a button 68px tall: ${cls.join(" ")}`,
    );
    assert.ok(cls.includes("btn-ghost"), `${name} is the ghost button, which is 44px tall under a thumb (tests/tap-target).`);
    assert.ok(
      !cls.some((c) => /^(h|max-h|w|max-w)-/.test(c)),
      `${name} sets its own size (${cls.join(" ")}): a height opts it out of the 44px floor, and a width cuts a label that cannot wrap.`,
    );
    assert.ok(
      !cls.includes("truncate") && !cls.some((c) => c.startsWith("overflow-")),
      `${name} hides what does not fit (${cls.join(" ")}); the row wraps instead, so the whole word is read.`,
    );
  }
});

test("profile header: Portuguese keeps both buttons on one row at 360px", () => {
  // Measured in headless Chrome on a build, signed in, pt at 360x740: with
  // `px-3` the two buttons and their gap wanted 274.3px of the 272 beside the
  // logo, "Meus pacotes" went under "Configurações", the header stood 144px
  // tall instead of 92 and the page below it started 52px lower. `px-2.5`
  // takes 2px off each of the four sides.
  for (const [name, link] of [["Settings", settings], ["My packs", packs]] as const) {
    const cls = classes(link.opening);
    const below = cls.filter((c) => /^p[xlr]?-/.test(c));
    assert.deepEqual(
      below, ["px-2.5"],
      `${name} is ${below.join(" ") || "unpadded"} below 640px. At px-3 the pair is 2.3px wider than ` +
        "a 360px phone has in Portuguese and wraps; with less than px-2.5 the label crowds the button's edge.",
    );
    assert.ok(cls.includes("sm:px-4"), `${name} keeps its 16px a side from 640px up, where the row has room`);
    assert.ok(cls.includes("py-2"), `${name} keeps the vertical padding the 44px button is built on`);
  }
});

test("profile header: the row lets the second button drop under the first", () => {
  assert.ok(row.startsWith("<div"), `the button row, not ${row.slice(0, 40)}`);
  assert.ok(!PAGE.slice(rowAt, packs.at).includes("</div>"), "My packs is in the same row as Settings");
  assert.ok(settings.at < packs.at, "Settings comes first");

  const cls = classes(row);
  assert.ok(cls.includes("flex"), "the buttons are a flex row");
  assert.ok(
    cls.includes("flex-wrap"),
    "Two labels that cannot break need somewhere to go when they and the logo are wider than " +
      "the phone (German and Portuguese at 320px). Without `flex-wrap` the row runs off the " +
      `right edge and the page scrolls sideways: ${cls.join(" ")}`,
  );
  assert.ok(cls.includes("justify-end"), "wrapped, both buttons stay against the right edge, where the row was");
  assert.ok(
    cls.some((c) => /^gap-\d/.test(c)),
    "wrapped, the gap is also what separates the two lines, so two 44px buttons do not touch",
  );
  assert.ok(
    cls.includes("relative"),
    "The row is positioned so its buttons paint over the logo's tap region (tests/nav-hit-area).",
  );
});
