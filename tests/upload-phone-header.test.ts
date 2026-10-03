/**
 * /upload's phone header (w42): a new account's notes box on the first
 * screen of a 320x568 phone, in every locale.
 *
 * Onboarding sends every new account to /upload. With w41's offer moved under
 * the box, a packless account at 320x568 still saw 0px of it in es, fr, pt, de
 * and si (si: box top 544 against a bottom nav at 503): the nav at `py-4`, a
 * `text-3xl` heading four lines deep in Sinhala, its sentence, `mb-8`, and a
 * wrapping tab row two or three rows deep. Measured on a production build with
 * this header, the box shows 124–208px above the nav in all ten locales.
 *
 * Every change is below `sm`. From `sm` up the screen is pixel-identical to
 * main's, so the `sm` classes are pinned here as well as the phone ones.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LOCALES, translate } from "../lib/i18n";
import { tabFace } from "../lib/upload-box-reach";
import { UploadTabLabel } from "../components/UploadPhoneHeader";
import { src, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";

const UPLOAD = withoutComments(src("app/upload/page.tsx"));
const TAB_KEYS = ["upload.tabNotes", "uploads.tabFile", "upload.tabYoutube"] as const;

/** The literal class list of the element whose tag opens at `at`. */
const classAt = (at: number) => {
  assert.ok(at >= 0, "the element is gone from app/upload/page.tsx");
  const open = tag(UPLOAD, at);
  return (/className=(?:"([^"]*)"|\{`([^`]*)`\})/.exec(open)?.slice(1).find((c) => c !== undefined) ?? "").split(/\s+/);
};
const has = (classes: string[], c: string) => classes.includes(c);

// ── the label ───────────────────────────────────────────────────────────────

test("every locale's three tab labels split into one emoji and the words", () => {
  for (const locale of LOCALES) for (const key of TAB_KEYS) {
    const label = translate(locale, key);
    const { icon, text } = tabFace(label);
    assert.ok(icon, `${locale} ${key} "${label}" has no icon to put over the words`);
    assert.doesNotMatch(icon, /[\p{L}\p{N}]/u, `${locale} ${key}: the "icon" is a word`);
    assert.equal(`${icon} ${text}`, label, `${locale} ${key}: the split loses or moves text`);
  }
});

test("a label written without an emoji comes back whole, as words", () => {
  assert.deepEqual(tabFace("Paste notes"), { icon: "", text: "Paste notes" });
  assert.deepEqual(tabFace("YouTube"), { icon: "", text: "YouTube" });
  assert.deepEqual(tabFace("  📝  "), { icon: "", text: "📝" });
  assert.deepEqual(tabFace("📷 Foto / archivo"), { icon: "📷", text: "Foto / archivo" });
});

test("from sm up the tab shows the label as written; below sm, the emoji over the words", () => {
  const html = renderToStaticMarkup(createElement(UploadTabLabel, { label: "📝 Paste notes" }));
  // The `sm` face: the label as one run of text, in a span with no class that
  // acts from `sm` up — split and drawn inline, the words land a fraction of a
  // pixel off what main drew.
  assert.match(html, /^<span class="max-sm:hidden">📝 Paste notes<\/span>/);
  // The phone face: off from `sm` up, its two lines the button's grid items
  // below it, the emoji decoration and the words the name.
  assert.match(html, /<span class="hidden max-sm:contents"><span aria-hidden="true" class="block[^"]*">📝<\/span><span class="block">Paste notes<\/span><\/span>$/);
  assert.equal(renderToStaticMarkup(createElement(UploadTabLabel, { label: "Notes" })), "Notes");
});

// ── the page ────────────────────────────────────────────────────────────────

test("below sm the tabs are one row of three segments, at least 44px tall, that wrap inside", () => {
  const row = classAt(UPLOAD.lastIndexOf("<div", UPLOAD.indexOf('t("upload.tabNotes")')));
  for (const c of ["max-sm:grid", "max-sm:grid-cols-3"]) assert.ok(has(row, c), `the phone tab row lost ${c}: ${row.join(" ")}`);
  // From sm up: the row it always was.
  for (const c of ["flex", "flex-wrap", "gap-2", "mb-6"]) assert.ok(has(row, c), `the sm tab row lost ${c}`);
  assert.ok(!row.some((c) => /^(grid|grid-cols-\d+)$/.test(c)), "the grid reaches past sm");

  const at = UPLOAD.indexOf("onClick={() => pressTab(m.key)}");
  const button = classAt(UPLOAD.lastIndexOf("<button", at));
  for (const c of ["max-sm:grid", "max-sm:content-center", "max-sm:min-h-11", "max-sm:whitespace-normal", "max-sm:wrap-anywhere", "max-sm:px-1"]) {
    assert.ok(has(button, c), `the phone tab lost ${c}: ${button.join(" ")}`);
  }
  for (const c of ["px-4", "py-2", "text-sm", "whitespace-nowrap"]) assert.ok(has(button, c), `the sm tab lost ${c}`);
  assert.ok(button.every((c) => !c.startsWith("sm:")), "a tab class acts from sm up that main did not have");
  const body = UPLOAD.slice(at, UPLOAD.indexOf("</button>", at));
  assert.match(body, /<UploadTabLabel label=\{m\.label\} \/>/, "the tab no longer draws its label through UploadTabLabel");
});

test("below sm the header is compact: nav py-2, heading text-2xl, its sentence hidden, mb-4", () => {
  const nav = classAt(UPLOAD.indexOf("<nav "));
  assert.ok(has(nav, "py-2") && has(nav, "sm:py-6") && !has(nav, "py-4"), `the phone nav: ${nav.join(" ")}`);

  const h1At = UPLOAD.indexOf('{t("upload.heading")}');
  const h1 = classAt(UPLOAD.lastIndexOf("<h1", h1At));
  assert.ok(has(h1, "text-2xl") && has(h1, "sm:text-4xl"), `the heading: ${h1.join(" ")}`);
  assert.ok(!h1.some((c) => /^text-(3xl|4xl|5xl)$/.test(c)), "the phone heading is back to its four-line size");

  const head = classAt(UPLOAD.lastIndexOf("<div", h1At));
  assert.ok(has(head, "mb-4") && has(head, "sm:mb-8") && !has(head, "mb-8"), `the heading block: ${head.join(" ")}`);

  const sub = classAt(UPLOAD.lastIndexOf("<p", UPLOAD.indexOf('{t("upload.headingSub")}')));
  assert.ok(has(sub, "hidden") && has(sub, "sm:block"), `the heading's sentence shows on a phone: ${sub.join(" ")}`);
});
