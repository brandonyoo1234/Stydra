/**
 * The landing page draws the app three times, and every word in those drawings
 * is a lie about the reader.
 *
 * There is a window in the hero, a stage in the scroll story, and a tile in the
 * toolkit. Each is a rendering of a screen belonging to a student who does not
 * exist: notes nobody pasted, four cards about the French Revolution, a due
 * queue of 8, 5 and 3, sixteen cards to review, a twelve-day streak, and
 * "Pack saved — quiz & review schedule ready". A sighted visitor is told what
 * they are looking at by the picture frame — the three grey dots, the title
 * bar, the shrunken type — and reads them as a screenshot. None of that frame
 * survives being spoken. To a visitor listening instead of looking, the hero
 * ended with a page announcing that their pack had been saved, on the screen
 * they land on before they have an account, in whichever of the ten languages
 * they arrived in.
 *
 * The scroll story is worse than fabricated, it is self-contradicting. Its
 * panels are all mounted at all times and faded in by scroll position, so the
 * three status lines — "reading your notes…", "building your pack…", "review
 * scheduled" — are three spans on `absolute inset-0` in one 176px box, told
 * apart by nothing but an opacity. All three are in the document at every
 * scroll position, and all three get read, in a row, about the same window.
 *
 * The rule this file holds: a drawing of the app is a picture, and a picture is
 * `aria-hidden`. What says what Stydra does is the prose beside each drawing —
 * the hero's own sentences, the scroll story's three-step rail, the toolkit
 * tile's heading and paragraph — and that half has to stay read, or the fix is
 * just the same page with less on it. Both directions are checked here, the
 * second of them by the page's own outline: a picture has no headings, so an
 * <h1>–<h6> turning up inside a hidden element means a section was hidden and
 * not a drawing.
 *
 * tests/pricing-truth.test.ts got here first from the other side: it lets
 * `toolkit.reviewCards` and `scrollStory.reviewCards` out of the rule against
 * counting flashcards in landing copy on the grounds that they are "a picture
 * of the product, not a promise about it". They were a picture in one sense and
 * a sentence in the other.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { blockEnd, src, tag, tagEnd } from "./source-scan";
import { withoutComments } from "./strip-comments";
import en from "../lib/i18n/dictionaries/en";

const LANDING = "app/landing-page.tsx";
const STORY = "components/ScrollStory.tsx";

/** Half-open `[start, end)` over the source text. */
type Range = [number, number];

/**
 * `aria-hidden`, meaning it.
 *
 * `aria-hidden={false}` is the attribute written out and then withdrawn,
 * `aria-hidden="false"` is the same thing spelled the way ARIA itself spells
 * it, and `aria-hidden={phase >= 2}` is a picture that is a picture only
 * sometimes — which is not a thing a drawing can be. All three spell the
 * attribute, so a scan that greps for the word passes on every one of them.
 * Bare, or explicitly true.
 *
 * The lookbehind is the other half, and it is the half that is easy to leave
 * out: `\b` fires after a hyphen, so `data-aria-hidden` — which React drops on
 * the floor and no browser has ever read — satisfies a `\baria-hidden`. The
 * name has to *start* here, not merely appear.
 */
const HIDDEN_ATTR = /(?<![-\w.$])aria-hidden(?:(?!\s*=)|\s*=\s*\{\s*true\s*\})/;

/**
 * How far the element whose opening tag starts at `start` reaches.
 *
 * `aria-hidden` is inherited by everything below it, so the question this file
 * asks — is this string inside a hidden element — is a question about extent,
 * not about one tag. A self-closing tag is its own extent; anything else runs
 * to its matching close, counting its own name on the way so a `<div>` inside a
 * `<div>` doesn't end the outer one. Names are matched whole (`(?=[\s/>])`),
 * because `<div` is a prefix of nothing but `<div` only if the boundary is
 * checked, and `<motion.div>` must not close a `<div>`.
 */
function elementAt(source: string, start: number): Range {
  const name = /^<([A-Za-z][\w.]*)/.exec(source.slice(start))?.[1];
  if (!name) return [start, start];
  const open = tag(source, start);
  let end = start + open.length;
  if (/\/>\s*$/.test(open)) return [start, end];

  const boundary = new RegExp(`<(/?)${name.replace(/\./g, "\\.")}(?=[\\s/>])`, "g");
  boundary.lastIndex = end;
  let depth = 1;
  let m: RegExpExecArray | null;
  while (depth > 0 && (m = boundary.exec(source)) !== null) {
    if (m[1] === "/") {
      depth--;
      end = tagEnd(source, m.index);
    } else {
      const opening = tag(source, m.index);
      if (!/\/>\s*$/.test(opening)) depth++;
      end = m.index + opening.length;
    }
    boundary.lastIndex = end;
  }
  return [start, end];
}

/** Every stretch of a file that assistive technology is told to skip. */
function hiddenRanges(source: string): Range[] {
  const out: Range[] = [];
  for (const m of source.matchAll(/<[A-Za-z][\w.]*/g)) {
    // Also matches a type argument list — `useState<ReelFrame>` — which is
    // harmless: it carries no attributes, so it is never hidden.
    if (!HIDDEN_ATTR.test(tag(source, m.index))) continue;
    out.push(elementAt(source, m.index));
  }
  return out;
}

const inside = (ranges: Range[], at: number) => ranges.some(([a, b]) => at >= a && at < b);

/** The element that the text at `at` belongs to, found by walking back to its `<`. */
const elementAround = (source: string, at: number) => elementAt(source, source.lastIndexOf("<", at));

/** Where each `t("<prefix>.<key>")` sits, as `key → every index`. */
function drawnAt(source: string, prefix: string): Map<string, number[]> {
  const out = new Map<string, number[]>();
  for (const m of source.matchAll(new RegExp(`"${prefix.replace(/\./g, "\\.")}\\.(\\w+)"`, "g"))) {
    out.set(m[1], [...(out.get(m[1]) ?? []), m.index]);
  }
  return out;
}

/** Whitespace, and the `{}` a stripped JSX comment leaves behind. */
const NOTHING = /^[\s{}]*$/;

test("the hero window is a drawing of the app, and drawings are not read out", () => {
  const page = withoutComments(src(LANDING));
  // It takes the page's answer about who is here (see lib/hero-hold.ts), so the
  // brace that opens its body is the one after its parameter list.
  const SIGNATURE = "function AppPreview({ settled }: { settled: boolean | null }) {";
  const at = page.indexOf(SIGNATURE);
  assert.notEqual(at, -1, "the hero window is drawn by something else now");
  const body: Range = [at, blockEnd(page, at + SIGNATURE.length - 1)];

  // The namespace is the window's whole script — every key under
  // `landing.preview` is a line printed in that panel and nowhere else — so the
  // set is read off the dictionary rather than listed here. A key added to the
  // reel tomorrow is covered the day it is added.
  const keys = Object.keys(en.landing.preview);
  assert.ok(keys.length >= 15, `landing.preview has ${keys.length} keys — this is reading the wrong namespace`);
  const drawn = drawnAt(page, "landing.preview");
  for (const key of keys) {
    const spots = drawn.get(key);
    assert.ok(spots, `landing.preview.${key} is in the dictionary and on no screen`);
    for (const spot of spots) {
      assert.ok(spot >= body[0] && spot < body[1], `landing.preview.${key} is also drawn outside the window`);
    }
  }

  // Which is why it is enough to hide the one element: everything the component
  // renders is inside it. Not "the strings are hidden" but "the render is" —
  // `statusLabel` is chosen above the return and drawn below it, and a rule
  // keyed on where a string is written would have called that one safe.
  // `K.Config` is `MotionConfig` once `motion` has loaded and a bare fragment
  // before it — see components/still-motion.tsx.
  const wrap = page.indexOf("<K.Config", at);
  assert.ok(wrap > 0 && wrap < body[1], "the reel is no longer wrapped in the kit's MotionConfig");
  const win = page.indexOf("<div", wrap);
  assert.ok(HIDDEN_ATTR.test(tag(page, win)), "the hero window is announced as this visitor's own pack");
  const drawing = elementAt(page, win);
  assert.ok(drawing[1] - drawing[0] > 3000, "the window element ends before its contents do");
  assert.match(page.slice(tagEnd(page, wrap), drawing[0]), NOTHING, "something is drawn before the window");
  assert.match(page.slice(drawing[1], elementAt(page, wrap)[1] - "</K.Config>".length), NOTHING,
    "something is drawn after the window");
});

test("the scroll story's stage is a drawing too", () => {
  const story = withoutComments(src(STORY));
  const hidden = hiddenRanges(story);
  // Found by structure, not by name: the stage is the eight columns beside the
  // rail's four. Everything the layout puts in there is the picture.
  const marker = story.indexOf("col-span-8");
  assert.notEqual(marker, -1, "the stage is no longer the eight-column half of the grid");
  const stage = elementAt(story, story.lastIndexOf("<", marker));
  assert.ok(stage[1] - stage[0] > 3000, "the stage element ends before its contents do");

  const drawn = [...story.matchAll(/"landing\.scrollStory\.(\w+)"/g)]
    .filter((m) => m.index >= stage[0] && m.index < stage[1]);
  assert.ok(drawn.length >= 15, `only ${drawn.length} of the stage's strings were found`);
  for (const m of drawn) {
    assert.ok(inside(hidden, m.index), `scrollStory.${m[1]} is read out to a visitor it is not true of`);
  }
});

test("all three of the stage's status lines are in the document at once", () => {
  // The half of this that is a contradiction rather than a fabrication, and the
  // reason the fix is to hide the box rather than to trust the fade. The hero
  // window swaps its status through `AnimatePresence mode="wait"`, so exactly
  // one of its three labels is mounted. The stage has no AnimatePresence at
  // all: its three are one group of spans stacked on `absolute inset-0`, and an
  // opacity of 0 is still an element with text in it.
  const story = withoutComments(src(STORY));
  assert.doesNotMatch(story, /AnimatePresence/,
    "the stage learned to unmount — this file is the one to revisit");

  const labels = ["reading", "building", "scheduled"]
    .map((k) => story.indexOf(`"landing.scrollStory.${k}"`));
  for (const [i, at] of labels.entries()) assert.notEqual(at, -1, `status line ${i + 1} is gone`);
  // The box all three share, and what they are told apart by inside it.
  const [a, b] = elementAround(story, labels[0]);
  const box = story.slice(a, b);
  for (const k of ["reading", "building", "scheduled"]) {
    assert.ok(box.includes(`landing.scrollStory.${k}`), `${k} is drawn somewhere else now`);
  }
  assert.match(box, /absolute inset-0/, "the status lines no longer share one box");
  assert.match(box, /opacity: s\.o/, "the status lines are told apart by something other than opacity now");
  for (const at of labels) {
    assert.ok(inside(hiddenRanges(story), at), "a status line reaches a reader who is told the other two as well");
  }
});

test("the review tile's mini mock is a drawing as well", () => {
  const page = withoutComments(src(LANDING));
  const hidden = hiddenRanges(page);
  const mock = elementAround(page, page.indexOf("sm:w-56"));
  assert.ok(mock[1] - mock[0] > 400, "the mini mock's element ends before its contents do");

  const keys = [...page.matchAll(/"landing\.toolkit\.(\w+)"/g)];
  const drawn = keys.filter((m) => m.index >= mock[0] && m.index < mock[1]);
  assert.ok(drawn.length >= 4, `only ${drawn.length} strings were found inside the mini mock`);
  for (const m of drawn) {
    assert.ok(inside(hidden, m.index), `toolkit.${m[1]} is read out as this visitor's queue`);
  }
});

test("the sentences that say what Stydra does are still read", () => {
  // The failure mode of a fix like this is reaching for one element too far up.
  // Every claim the page actually makes for itself is here: the hero's own
  // copy, and the scroll story's three-step rail beside the stage.
  const page = withoutComments(src(LANDING));
  const pageHidden = hiddenRanges(page);
  const hero = drawnAt(page, "landing.hero");
  assert.ok(hero.size >= 6, `landing.hero draws ${hero.size} strings — this is reading the wrong file`);
  for (const [key, spots] of hero) {
    for (const at of spots) {
      assert.ok(!inside(pageHidden, at), `landing.hero.${key} was hidden along with the picture beside it`);
    }
  }

  const story = withoutComments(src(STORY));
  const storyHidden = hiddenRanges(story);
  const stage = elementAt(story, story.lastIndexOf("<", story.indexOf("col-span-8")));
  const rail = [...story.matchAll(/t\(\s*[`"]landing\.[\w.$}{+ ]*/g)]
    .filter((m) => !(m.index >= stage[0] && m.index < stage[1]));
  // Four since the restyle: the rail used to open with an uppercase eyebrow
  // as well, and that kicker was retired with the rest of the section chrome.
  assert.ok(rail.length >= 4, `the rail draws ${rail.length} strings — this is reading the wrong half`);
  for (const m of rail) {
    assert.ok(!inside(storyHidden, m.index), `${m[0].trim()} is beside the picture, not in it`);
  }
});

test("no drawing has swallowed a heading", () => {
  // The same over-reach caught from the side that does not depend on knowing
  // which namespace a string came from. A picture has no headings — the outline
  // is the page's own account of itself, and it is also how a reader who cannot
  // see the layout moves through a page at all. So the moment a hidden element
  // contains an <h1>–<h6>, the element being hidden is a section and not a
  // drawing, whatever it was reached for. Every heading in these two files sits
  // beside a picture rather than in one, and that is what makes the rule
  // checkable rather than a matter of taste: the count outside must be the
  // whole count.
  for (const file of [LANDING, STORY]) {
    const code = withoutComments(src(file));
    const hidden = hiddenRanges(code);
    const headings = [...code.matchAll(/<h[1-6](?=[\s/>])/g)];
    assert.ok(headings.length >= 2, `${file}: ${headings.length} headings found — this is reading the wrong file`);
    for (const h of headings) {
      assert.ok(!inside(hidden, h.index),
        `${file}: ${h[0]}> is inside a drawing — a section was hidden, not a picture`);
    }
  }
});

test("nothing a visitor could reach is inside one of the drawings", () => {
  // A picture with a control in it is not a picture, and `aria-hidden` around a
  // focusable element is the one way this fix could take something away: the
  // control stays in the tab order and arrives at a screen reader with no name
  // at all. The three panels are made of divs and spans on purpose.
  const REACHABLE = /<(a|button|input|select|textarea|Link)[\s/>]|tabIndex|role=/;
  for (const file of [LANDING, STORY]) {
    const code = withoutComments(src(file));
    for (const [a, b] of hiddenRanges(code)) {
      const body = code.slice(a, b);
      assert.doesNotMatch(body, REACHABLE, `${file}: something reachable is inside a hidden element`);
    }
  }
});
