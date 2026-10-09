/**
 * The row under a finished Live Notes pack fits a phone.
 *
 * The row holds the pack's title and up to four controls: Save again (when
 * the save failed), Start studying, Open pack, New recording. It was one flex
 * line that could not wrap. Measured in headless Chrome on main at 320 px
 * with a 57-character title: the document was 480 px wide in English and
 * 499 px in German, "New recording" ended at x = 480, and the squeezed labels
 * broke onto two and three lines inside their buttons. At 390 px it was 498 px
 * in German.
 * "Start studying" is the press that starts the schedule the reminder cron
 * reads, and it sat in a row the page had to be dragged sideways to see whole.
 *
 * The suite has no DOM to lay a page out in, so what makes the row fit is
 * pinned against the source: the row wraps, so the buttons drop under the
 * title when they would leave it less than 12rem; the title block may shrink
 * and its words may break; the buttons wrap among themselves; and each one is
 * 44 px tall like the rest of the app.
 *
 * The rule is the row's width and not a screen breakpoint on purpose. The
 * column is 272 px wide at 320, 592 px at 640, 400 px at 768 (the sidebar is
 * in by then) and 650 px at 1024. A row that stacked below `sm` and ran as
 * one line above it was measured both ways it can share that line: with the
 * squeeze split between title and buttons, the buttons stood in a column of
 * three beside the title at 1024; with the title given what the buttons left,
 * the title was under 4 px wide at 768.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const NOTES = withoutComments(src("app/notes/page.tsx"));

/** The row, from its own opening tag to the section that follows it. */
function row(): string {
  const start = NOTES.indexOf("data-saved-row");
  assert.notEqual(start, -1, "the saved-note row is marked data-saved-row");
  const end = NOTES.indexOf("{studyGuide.length > 0 && (", start);
  assert.notEqual(end, -1, "the study guide follows the row");
  return NOTES.slice(NOTES.lastIndexOf("<div", start), end);
}

const classesOf = (tag: string): string[] => {
  const m = /className="([^"]*)"/.exec(tag);
  assert.ok(m, `a literal className on ${tag.slice(0, 60)}`);
  return m[1].split(/\s+/);
};

/** Every opening tag in the row, in source order. */
const tags = (): string[] => [...(row().match(/<(?:div|h2|p|button|Link)\b[^>]*>/g) ?? [])];

test("the row wraps: the buttons drop under the title where there is no room beside it", () => {
  const outer = classesOf(tags()[0]);
  for (const c of ["flex", "flex-wrap", "items-center", "justify-between", "gap-3"]) {
    assert.ok(outer.includes(c), `the row carries ${c}`);
  }
  assert.ok(!outer.includes("flex-nowrap"));
  // The row's own width decides. A breakpoint variant here is the layout that
  // left the title no width at 768.
  assert.deepEqual(outer.filter((c) => /^(sm|md|lg|xl|2xl):/.test(c)), [], "no screen breakpoint decides the row");
});

test("the title block may shrink and a long title breaks inside it", () => {
  const all = tags();
  const h2 = all.findIndex((t) => t.startsWith("<h2"));
  assert.ok(h2 > 0, "the row has a title");
  const block = classesOf(all[h2 - 1]);
  assert.ok(block.includes("min-w-0"), "the block around the title carries min-w-0");
  // The title's claim on the line: 12rem or the buttons go underneath, and
  // whatever is left once they are beside it. Without the basis the title's
  // own length decides, and a long title would always stack the row.
  assert.ok(block.includes("basis-48"), "the title block asks for 12rem of the line");
  assert.ok(block.includes("grow"), "the title block takes what the buttons leave");
  assert.ok(!block.some((c) => /^(flex-1|flex-auto|flex-none|shrink-0)$/.test(c)), "nothing overrides the basis or stops the shrink");
  assert.ok(classesOf(all[h2]).includes("wrap-anywhere"), "the title carries wrap-anywhere");
});

test("the buttons wrap among themselves", () => {
  const all = tags();
  const firstControl = all.findIndex((t) => t.startsWith("<button") || t.startsWith("<Link"));
  const group = all.slice(0, firstControl).reverse().find((t) => t.startsWith("<div"));
  assert.ok(group, "the controls sit in a group");
  const classes = classesOf(group);
  assert.ok(classes.includes("flex") && classes.includes("flex-wrap"), "the group carries flex flex-wrap");
  assert.ok(!classes.includes("flex-nowrap"));
});

test("all four controls are 44 px tall and centre their label", () => {
  const controls = tags().filter((t) => t.startsWith("<button") || t.startsWith("<Link"));
  assert.equal(controls.length, 4, "Save again, Start studying, Open pack, New recording");
  for (const c of controls) {
    const classes = classesOf(c);
    for (const need of ["min-h-11", "inline-flex", "items-center", "justify-center"]) {
      assert.ok(classes.includes(need), `${c.slice(0, 50)} carries ${need}`);
    }
    assert.ok(!classes.some((k) => /^(h-\d|max-h-)/.test(k)), "no fixed height under the floor");
  }
});

test("the order and the destinations are the ones the row had", () => {
  const r = row();
  const at = (s: string) => {
    const i = r.indexOf(s);
    assert.notEqual(i, -1, `the row still has ${s}`);
    return i;
  };
  const order = [at("onClick={retrySave}"), at("href={`/pack/${packId}?study=1`}"), at("href={`/pack/${packId}`}"), at("onClick={discard}")];
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
});
