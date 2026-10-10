/**
 * A phone owner can edit a pack, and Save is reachable from any card.
 *
 * Two things were wrong, measured on main at 390x844 and 1280x720 against a
 * 25-card pack:
 *
 *  - Edit was `hidden sm:block`, and `startEdits` has no other caller: under
 *    640px the button's box was 0 by 0, so a phone could not rename a pack or
 *    correct a card the model got wrong.
 *  - Cancel and Save lived in the title's own row and nowhere else. The title
 *    field was 191px on a 390px phone (71px in Sinhala at 320px, where the
 *    Cancel question is a sentence), and from the last card Save was 2,643px
 *    above the screen.
 *
 * So Edit shows at every width, and the two buttons ride the foot of the
 * screen in components/PackEditBar.tsx: sticky, after the last card, over the
 * phone tab bar, with the failed-save line beside them. The page is scanned
 * with its comments off, since several of them quote the markup this replaced.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src, tagEnd } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { coveredBy, editBarBelow, FIELD_GAP } from "../lib/edit-bar";

const PAGE = withoutComments(src("app/pack/[id]/page.tsx"));
const BAR = withoutComments(src("components/PackEditBar.tsx"));

/** The opening tag of the one button whose press runs `fn`. */
function buttonFor(source: string, fn: string): { at: number; tag: string } {
  const presses = [...source.matchAll(new RegExp(`onClick=\\{${fn}\\}`, "g"))];
  assert.equal(presses.length, 1, `${fn} is pressed from ${presses.length} places`);
  const at = source.lastIndexOf("<button", presses[0].index);
  assert.ok(at >= 0, `${fn} is not on a button`);
  return { at, tag: source.slice(at, tagEnd(source, at)) };
}

/** The classes a tag can end up with: every quoted word in its className. */
function classesOf(tag: string): string[] {
  const m = /className=(?:"([^"]*)"|\{`([^`]*)`\})/.exec(tag);
  assert.ok(m, `no className on ${tag.slice(0, 60)}`);
  return (m[1] ?? m[2]).split(/[^\w:.\-[\]()/%]+/).filter(Boolean);
}

/** Where the editor's bar opens and closes in the page. */
function barSpan(source: string): { open: number; close: number } {
  const open = source.indexOf("<PackEditBar");
  const close = source.indexOf("</PackEditBar>");
  assert.ok(open >= 0 && close > open, "the page does not draw the editor's bar");
  assert.equal(source.indexOf("<PackEditBar", open + 1), -1, "two editor bars");
  return { open, close };
}

test("Edit is on a phone's screen: nothing on its button hides it at any width", () => {
  const { tag } = buttonFor(PAGE, "startEdits");
  const classes = classesOf(tag);
  const hiding = classes.filter((c) => /(^|:)(hidden|invisible|sr-only|collapse)$/.test(c));
  assert.deepEqual(hiding, [], `Edit is hidden again: ${classes.join(" ")}`);
  // 44px under a thumb is .btn-ghost's own floor (tests/tap-target.test.ts),
  // which a height of its own would switch off.
  assert.ok(classes.includes("btn-ghost"), "Edit lost the class that makes it 44px under a thumb");
  assert.ok(!classes.some((c) => /^(\w+:)?h-/.test(c)), `Edit sets a height, which opts out of the 44px floor: ${classes.join(" ")}`);
});

test("Edit is still the owner's alone", () => {
  const { at } = buttonFor(PAGE, "startEdits");
  const gate = PAGE.lastIndexOf("{isOwner && (", at);
  assert.ok(gate >= 0 && at - gate < 200, "Edit is no longer directly behind the owner check");
});

test("Cancel and Save are in the bar, not in the title's row", () => {
  const { open, close } = barSpan(PAGE);
  for (const fn of ["cancelEdits", "saveEdits"]) {
    const { at } = buttonFor(PAGE, fn);
    assert.ok(at > open && at < close, `${fn}'s button is outside the bar that stays on screen`);
  }
  // The title's row: from the field to the row of study buttons under it.
  const field = PAGE.indexOf('aria-label={t("common.packTitle")}');
  const row = PAGE.indexOf("{!editMode && (", field);
  assert.ok(field >= 0 && row > field, "the title field or the row under it moved; this test reads between them");
  const header = PAGE.slice(field, row);
  assert.ok(!/<button/.test(header), "a button shares the title's row again, and the field pays for it in width");
  assert.ok(open > row, "the bar is drawn above the title's row, not after the cards");
});

test("the bar is only there while editing, and comes after the last card", () => {
  const { open } = barSpan(PAGE);
  assert.match(PAGE.slice(open - 40, open), /\{editMode && \(\s*$/);
  const lastCard = PAGE.lastIndexOf("flashcards.map(");
  assert.ok(lastCard >= 0 && open > lastCard, "the bar is above the cards: sticky to the bottom, it would ride there from the first card and never come to rest");
});

test("Cancel keeps its question, Save its busy state, and neither is pushed off a phone", () => {
  const cancel = buttonFor(PAGE, "cancelEdits");
  const cancelBody = PAGE.slice(cancel.at, PAGE.indexOf("</button>", cancel.at));
  assert.match(cancelBody, /confirmCancel \? t\("pack\.cancelConfirm"\) : t\("common\.cancel"\)/);
  // The question is a sentence. Asked, it takes the row; unasked, half of it.
  assert.match(cancel.tag, /confirmCancel \? "basis-full sm:basis-auto" : "flex-1 sm:flex-none"/);

  const save = buttonFor(PAGE, "saveEdits");
  const saveBody = PAGE.slice(save.at, PAGE.indexOf("</button>", save.at));
  assert.match(save.tag, /disabled=\{saving\}/);
  assert.match(saveBody, /saving \? t\("pack\.saving"\) : t\("pack\.save"\)/);
  for (const b of [cancel, save]) {
    assert.ok(!/(^|[\s"`:])(hidden|invisible)([\s"`]|$)/.test(b.tag), `hidden at some width: ${b.tag}`);
  }
});

test("a failed save is said on the bar, once", () => {
  const { open } = barSpan(PAGE);
  assert.match(PAGE.slice(open, tagEnd(PAGE, open)), /error=\{writeError\}/);
  assert.match(BAR, /\{error && \(\s*<p role="alert"[^>]*>\{error\}<\/p>\s*\)\}/);
  // The fixed banner at the top of the screen steps aside for it, or a screen
  // reader hears one failure twice.
  const banners = [...PAGE.matchAll(/\{writeError && ([^(]*)\(\s*<div role="alert"/g)];
  assert.equal(banners.length, 1, "the page's own write-failure banner moved; this test reads its condition");
  assert.match(banners[0][1], /^!editMode && $/);
});

test("the bar rides the foot of the screen, above the tab bar, and is not fixed", () => {
  const root = BAR.slice(BAR.indexOf("<div ref={bar}"), tagEnd(BAR, BAR.indexOf("<div ref={bar}")));
  const classes = classesOf(root);
  assert.ok(classes.includes("sticky"), `the bar is not sticky: ${classes.join(" ")}`);
  assert.ok(!classes.includes("fixed"), "fixed, the bar sits over the last card for good");
  assert.ok(!classes.some((c) => /(^|:)hidden$/.test(c)), "the bar is hidden at some width");
  assert.match(root, /bottom: `\$\{below\}px`/);
  // Measured, not assumed: the tab bar and whatever the fixed strips hold.
  assert.match(BAR, /querySelector<HTMLElement>\("nav\.bottom-nav"\)/);
  assert.match(BAR, /editBarBelow\(shown \? shown\.top : null, window\.innerHeight, bottomReserved\(\)\)/);
  // With nothing under it the bar pays for the home indicator itself.
  assert.match(root, /paddingBottom: below \? "0\.75rem" : "calc\(0\.75rem \+ var\(--safe-bottom\)\)"/);
  assert.match(BAR, /\{children\}/);
});

test("the bar moves the page, not itself, when a field is focused under it", () => {
  assert.match(BAR, /document\.addEventListener\("focusin", uncover\)/);
  assert.match(BAR, /document\.removeEventListener\("focusin", uncover\)/);
  assert.match(BAR, /coveredBy\(field\.getBoundingClientRect\(\), el\.getBoundingClientRect\(\)\)/);
  assert.match(BAR, /if \(by <= 0\) return;/);
  assert.match(BAR, /root\.style\.scrollBehavior = "auto";\s*window\.scrollBy\(0, by\);\s*root\.style\.scrollBehavior = was;/);
  // Unlike /upload's Start studying bar, never out of sight while typing.
  assert.ok(!/visibility/.test(BAR), "the bar hides; Save is the one press an editor cannot be without");
});

test("how far above the foot the bar rides", () => {
  // The harness phone: an 844px screen whose tab bar starts at 779.
  assert.equal(editBarBelow(779, 844, 0), 65);
  assert.equal(editBarBelow(503, 568, 0), 65);
  // No tab bar: a desktop, or a screen that owns itself.
  assert.equal(editBarBelow(null, 720, 0), 0);
  // A consent strip or the install prompt holding room above the tab bar.
  assert.equal(editBarBelow(779, 844, 58), 123);
  assert.equal(editBarBelow(null, 720, 58.4), 58);
  assert.equal(editBarBelow(null, 720, -3), 0);
  assert.equal(editBarBelow(Number.NaN, 844, 0), 0);
});

test("how far the page moves to free the field being typed in", () => {
  const bar = { top: 710, bottom: 779 };
  // Measured: a card's answer with 14px showing over the bar.
  assert.equal(coveredBy({ top: 696, bottom: 760 }, bar), 760 + FIELD_GAP - 710);
  // Clear of the bar, with the gap to spare.
  assert.equal(coveredBy({ top: 600, bottom: 698 }, bar), 0);
  assert.equal(coveredBy({ top: 500, bottom: 564 }, bar), 0);
  // Closer than the gap counts as under it.
  assert.equal(coveredBy({ top: 640, bottom: 704 }, bar), 6);
  // Never so far that the field's own top leaves the screen.
  assert.equal(coveredBy({ top: 20, bottom: 760 }, bar), 20);
  assert.equal(coveredBy({ top: -5, bottom: 760 }, bar), 0);
  // At the page's end the bar is in the flow under the last card: a field at
  // or below its top is not under a riding bar.
  assert.equal(coveredBy({ top: 710, bottom: 774 }, bar), 0);
  assert.equal(coveredBy({ top: 800, bottom: 840 }, bar), 0);
  assert.equal(coveredBy({ top: 696, bottom: 760 }, bar, 0), 50);
});
