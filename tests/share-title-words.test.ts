/**
 * A shared pack's title keeps its words whole on a phone.
 *
 * The title sat in a row beside the Share button. On a 320 px screen the
 * button and its gap took 85 of the row's 272 px, the title got a 187 px
 * column, and at 30 px bold a 13-letter word does not fit in 187 px: the
 * browser cut "rearrangement" after "rearrangeme" and a 92-character course
 * title ran to nine lines (324 px), which is the first screen. At 360 px no
 * word was cut but the same title was seven lines (252 px). Signed in or out
 * made no difference; the button is drawn for both.
 *
 * Now the header is a column below `sm` (title, count, then Share) and the
 * title is 24 px there: six lines (192 px) at 320 and four (128 px) at 360,
 * every word on one line, Share 44 px tall and on screen, and the Save panel
 * 24 px under the header as before, 76 px higher up the page at 320. From `sm` up nothing moved: at 1280 the h1,
 * the button and the panel have the rectangles they had.
 *
 * THE BROWSER MEASUREMENT IS THE PROOF, and nothing here repeats it: there is
 * no layout in this suite. It was taken on a production build against a fake
 * Supabase (headless Chrome; 320x568, 360x740, 1280x800; en and de; signed in
 * as a non-owner and signed out; three titles), and its output is kept with
 * the wave's working files, outside the repository:
 *   scratchpad/w59/share-title-words/out/after.json   (walk.mjs wrote it)
 *   scratchpad/w59/share-title-words/shots/{main,after}.*.png
 * What is pinned below is the handful of classes that measurement depends on,
 * so that taking one away fails here instead of on somebody's phone.
 *
 * Why `wrap-anywhere` is pinned and `break-words` refused: measured on the same
 * build with `overflow-wrap: break-word` on the title, a 90-letter title with
 * no space in it laid the page out 1,192 px wide at 320 and 360. A column's
 * item is as wide as its longest unbreakable word, and `min-w-0` only lifts
 * that floor along the main axis, which in the stacked header is the other
 * one. `anywhere` is what makes the longest unbreakable word one letter.
 * (tests/public-phone-overflow.test.ts pins the same class for the row.)
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";

const VIEW = withoutComments(src("app/share/[share_id]/SharePackView.tsx"));

const TITLE = VIEW.indexOf("{packTitle}</h1>");
assert.ok(TITLE >= 0, "the shared pack's <h1> is gone, and with it everything this file pins");

/** The opening tag of the nearest `<name` before `at`. */
function openBefore(name: string, at: number): { at: number; text: string } {
  const open = VIEW.lastIndexOf(`<${name}`, at);
  assert.ok(open >= 0, `no <${name}> before offset ${at}`);
  return { at: open, text: tag(VIEW, open) };
}
function classes(text: string): string[] {
  const found = /className=(?:"([^"]*)"|\{`([^`]*)`\})/.exec(text);
  return (found?.[1] ?? found?.[2] ?? "").split(/\s+/).filter(Boolean);
}

const h1 = openBefore("h1", TITLE);
const column = openBefore("div", h1.at);
const row = openBefore("div", column.at - 1);
const COUNT = VIEW.indexOf('t("share.flashcardCount"', TITLE);
const shareAt = VIEW.indexOf("<button", TITLE);
const share = { at: shareAt, text: shareAt >= 0 ? tag(VIEW, shareAt) : "" };

/** Tailwind's unprefixed font sizes, smallest first. */
const SIZES = ["text-xs", "text-sm", "text-base", "text-lg", "text-xl", "text-2xl", "text-3xl", "text-4xl", "text-5xl", "text-6xl"];

test("the walk found the header it is about", () => {
  // Each of these being wrong would let every test below pass on some other node.
  assert.match(row.text, /^<div\b/);
  assert.ok(classes(row.text).includes("flex"), `the title's row is not a flex box: ${row.text}`);
  assert.match(share.text, /onClick=\{\(\) => void shareLink\(\)\}/, "the first button after the title is not Share");
  assert.ok(row.at < column.at && column.at < h1.at && h1.at < COUNT && COUNT < share.at, "label, title, count, Share are no longer in that order");
});

test("on a phone the title is 24 px, and the size it had from `sm` up is the one it has", () => {
  const c = classes(h1.text);
  const base = c.filter((x) => SIZES.includes(x));
  assert.deepEqual(base, ["text-2xl"], `the title's phone size: ${c.join(" ")}`);
  assert.ok(c.includes("sm:text-4xl"), `the title lost its size from sm up: ${c.join(" ")}`);
  // Nothing between: a `min-[360px]:text-3xl` would put 30 px back on the phones this is for.
  const others = c.filter((x) => /:text-(xs|sm|base|lg|[2-6]?xl)$/.test(x) && x !== "sm:text-4xl");
  assert.deepEqual(others, [], `another breakpoint resizes the title: ${others.join(" ")}`);
});

test("below `sm` the header is a column, so the title has the whole row; from `sm` it is the row it was", () => {
  const c = classes(row.text);
  for (const need of ["flex", "flex-col", "items-start", "gap-3", "sm:flex-row", "sm:justify-between"])
    assert.ok(c.includes(need), `the header row lost \`${need}\`: ${c.join(" ")}`);
  // Unprefixed, either of these is main's layout: Share beside the title at every width.
  for (const not of ["flex-row", "justify-between", "flex-nowrap"])
    assert.ok(!c.includes(not), `the header row is side by side on a phone again (\`${not}\`): ${c.join(" ")}`);
  // A breakpoint under `sm` that turns the row back on is the same thing by another name.
  const early = c.filter((x) => /^(min-\[\d+px\]|xs):flex-row$/.test(x));
  assert.deepEqual(early, [], `the row comes back before sm: ${early.join(" ")}`);
});

test("a title with no space in it still cannot widen the page, stacked or not", () => {
  const t = classes(h1.text);
  assert.ok(t.includes("wrap-anywhere"), `the title lost \`wrap-anywhere\`: ${t.join(" ")}`);
  for (const not of ["break-words", "wrap-break-word", "wrap-normal", "break-normal", "whitespace-nowrap", "truncate"])
    assert.ok(!t.includes(not), `\`${not}\` on the title: a 90-letter word was a 1,192 px page with break-word`);
  assert.ok(classes(column.text).includes("min-w-0"), `the title's column lost \`min-w-0\`: ${column.text}`);
});

test("Share is still drawn on a phone, under the count, at the left edge", () => {
  const c = classes(share.text);
  assert.ok(c.includes("btn-ghost"), `Share lost the 44 px floor that .btn-ghost carries: ${c.join(" ")}`);
  for (const not of ["hidden", "max-sm:hidden", "sr-only", "invisible", "self-end", "ml-auto", "w-full"])
    assert.ok(!c.includes(not), `Share is \`${not}\` on a phone: ${c.join(" ")}`);
  // In the column and after the title's own block, not inside it: its place in
  // the row from `sm` up depends on being the row's second child.
  const columnEnd = VIEW.indexOf("</div>", COUNT);
  assert.ok(columnEnd >= 0 && columnEnd < share.at, "Share moved inside the title's column");
});

test("the first-paint language marks on the header are the ones it had", () => {
  assert.match(h1.text, /\{\.\.\.headingMark\}/, "the title lost its heading mark");
  const label = openBefore("p", h1.at);
  assert.match(label.text, /\{\.\.\.fpText\("share\.sharedPack"\)\}/, "the label above the title lost its first-paint mark");
  const count = openBefore("p", COUNT);
  assert.match(count.text, /\{\.\.\.fpText\("share\.flashcardCount"\)\}/, "the count lost its first-paint mark");
  assert.match(share.text, /copied === "idle" \? fpText\("pack\.share"\) : \{\}/, "Share lost its first-paint mark");
});
