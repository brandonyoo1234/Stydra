/**
 * On a pack, "Study with Tutor" is something to press in every browser.
 *
 * The toolbar had two shapes for it. Where the browser can transcribe speech,
 * a link to /voice-tutor. Where it cannot — Instagram's, Facebook's and
 * TikTok's in-app browsers, which is where the adverts land, and Firefox — a
 * grey `<span>` with a pill reading "Needs Safari or Chrome". That sentence is
 * true of the microphone and false of the tutor: the typed tutor answers in
 * every browser, its sheet is mounted on every signed-in screen, and nothing
 * on the pack opened it. Measured at 390x844 with both recogniser globals
 * removed: a SPAN, 319x40, and a press that opened nothing.
 *
 * So the students most likely to be on this page were shown a dead label over
 * the feature they were sold, and never spent one of the free replies that
 * lead to the wall.
 *
 * There is no DOM in this suite, so the branch is read as text and the press is
 * run against a page made of the few things it asks for; the sheet and the
 * rail were measured in a browser and are in the session notes.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { src, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { LOCALES } from "../lib/i18n/config";
import { OPEN_TUTOR_EVENT, RAIL_FIELD_FRAMES, TUTOR_RAIL_MEDIA, openTypedTutor } from "../lib/tutor-entry";

const PAGE = withoutComments(src("app/pack/[id]/page.tsx"));

/** The JSX drawn where the browser has no recogniser. */
function noSpeechBranch(): string {
  const from = PAGE.indexOf("flashcards.length > 0 && !speechSupported && (");
  assert.notEqual(from, -1, "the pack toolbar no longer has a branch for a browser without speech recognition");
  const to = PAGE.indexOf("flashcards.length > 0 && speechSupported && (", from);
  assert.ok(to > from, "the speech branch no longer follows the no-speech one — this scan has lost its end");
  return PAGE.slice(from, to);
}

/** The JSX drawn where it has one. */
function speechBranch(): string {
  const from = PAGE.indexOf("flashcards.length > 0 && speechSupported && (");
  return PAGE.slice(from, from + 1200);
}

test("without a recogniser the tutor entry is a real button", () => {
  const jsx = noSpeechBranch();
  const open = jsx.indexOf("<", jsx.indexOf("&& ("));
  const first = tag(jsx, open);
  assert.match(first, /^<button\b/, `the control is drawn as ${first.slice(0, 20)}… — a span takes no tap, no focus and no key`);
  assert.match(first, /\btype="button"/);
  assert.match(jsx, /<\/button>/);
});

test("pressing it opens the typed tutor", () => {
  const first = tag(noSpeechBranch(), noSpeechBranch().indexOf("<button"));
  assert.match(
    first,
    /onClick=\{\(\) => openTypedTutor\(\{ field: t\("tutor\.askAnything"\), expand: t\("tutor\.expand"\) \}\)\}/,
    "the button does not open the tutor, or names the rail's controls by something other than what they are called",
  );
  assert.doesNotMatch(
    noSpeechBranch(),
    /dispatchEvent/,
    "the button sends the sheet's event itself again — in a window with a rail that opens a sheet with no box",
  );
  // The other end of that event. If the listener is renamed the button above
  // goes on passing and opens nothing.
  const shell = withoutComments(src("app/loading-wrapper.tsx"));
  assert.match(shell, new RegExp(`window\\.addEventListener\\("${OPEN_TUTOR_EVENT}",`), "nothing listens for open-ai-tutor any more");
});

// ── the press, at both of the tutor's shapes ────────────────────────────────
//
// A reviewer read the first version of this button — the bare event — against
// the shell and found it dead in desktop Firefox: the listener expands a rail
// that is already expanded and opens a sheet that is `md:hidden`. Measured
// afterwards at 1280x800 with the recogniser removed: the event left
// document.activeElement on the button and the dialog at display none.
//
// There is no DOM here, so the page is the handful of things openTypedTutor
// asks a page for.

type FakeEl = {
  tag: "input" | "button";
  attrs: Record<string, string>;
  /** False for anything inside `display: none`, the sheet at the rail's width. */
  drawn: boolean;
  focused: number;
  clicked: number;
  onClick?: () => void;
};

function el(tagName: FakeEl["tag"], attrs: Record<string, string>, drawn = true): FakeEl {
  return { tag: tagName, attrs, drawn, focused: 0, clicked: 0 };
}

/** Run one press against `els` in a window that is `wide` or not. */
function press(els: FakeEl[], wide: boolean) {
  const events: string[] = [];
  const frames: (() => void)[] = [];
  const media: string[] = [];
  const g = globalThis as Record<string, unknown>;
  const before = { window: g.window, document: g.document, raf: g.requestAnimationFrame, CustomEvent: g.CustomEvent };
  const selectors: Record<string, (e: FakeEl) => boolean> = {
    "input[aria-label]": (e) => e.tag === "input" && "aria-label" in e.attrs,
    'button[aria-expanded="false"]': (e) => e.tag === "button" && e.attrs["aria-expanded"] === "false",
  };
  g.CustomEvent = class { constructor(public type: string) {} };
  g.window = {
    matchMedia: (q: string) => { media.push(q); return { matches: wide }; },
    dispatchEvent: (e: { type: string }) => { events.push(e.type); return true; },
  };
  g.document = {
    querySelectorAll: (selector: string) => {
      const pick = selectors[selector];
      assert.ok(pick, `openTypedTutor asked the page for ${selector}, which this fake does not know`);
      return els.filter(pick).map((e) => ({
        getAttribute: (name: string) => e.attrs[name] ?? null,
        getClientRects: () => (e.drawn ? [{}] : []),
        focus: () => { e.focused++; },
        click: () => { e.clicked++; e.onClick?.(); },
      }));
    },
  };
  g.requestAnimationFrame = (fn: () => void) => { frames.push(fn); return frames.length; };
  openTypedTutor(NAMES);
  // The frames are run by the test, after this returns, so the globals they
  // read are put back by `done` and not here.
  const frame = () => { const next = frames.shift(); if (next) next(); return next !== undefined; };
  const done = () => {
    g.window = before.window; g.document = before.document;
    g.requestAnimationFrame = before.raf; g.CustomEvent = before.CustomEvent;
  };
  return { events, media, frame, pending: () => frames.length, done };
}

const NAMES = { field: "Ask anything…", expand: "Expand tutor" };
const railField = () => el("input", { "aria-label": NAMES.field });
/** The sheet's field: the same name, mounted on every screen, no box from `md` up. */
const sheetField = (drawn: boolean) => el("input", { "aria-label": NAMES.field }, drawn);

test("on a phone the press is the sheet's event, and nothing else", () => {
  const sheet = sheetField(true);
  const p = press([sheet], false);
  try {
    assert.deepEqual(p.media, [TUTOR_RAIL_MEDIA]);
    assert.deepEqual(p.events, ["open-ai-tutor"]);
    assert.equal(sheet.focused, 0, "the sheet focuses its own field once it is up; a focus before that is a keyboard over a closed sheet");
    assert.equal(p.pending(), 0);
  } finally { p.done(); }
});

test("in a window with the rail open the press lands in the rail's field", () => {
  const sheet = sheetField(false), rail = railField();
  const collapse = el("button", { "aria-label": "Collapse tutor", "aria-expanded": "true" });
  const p = press([sheet, rail, collapse], true);
  try {
    assert.equal(rail.focused, 1, "the press left a desktop student where they were — the button is dead");
    assert.equal(sheet.focused, 0, "the focus went to the sheet's field, which has no box at this width");
    assert.deepEqual(p.events, [], "the sheet's event was sent to a window that does not draw the sheet: its state stays open and the next Escape takes focus");
    assert.equal(collapse.clicked, 0, "an open rail was folded");
  } finally { p.done(); }
});

test("a folded rail is opened first, and the field is focused when it mounts", () => {
  const sheet = sheetField(false);
  const els: FakeEl[] = [sheet];
  const handle = el("button", { "aria-label": NAMES.expand, "aria-expanded": "false" });
  const rail = railField();
  // The field mounts a few renders after the handle's press, as in React.
  let framesUntilMounted = 3;
  els.push(handle);
  const p = press(els, true);
  try {
    assert.equal(handle.clicked, 1, "the rail was left as its handle");
    assert.deepEqual(p.events, []);
    while (p.pending() > 0 && rail.focused === 0) {
      if (--framesUntilMounted === 0) els.push(rail);
      p.frame();
    }
    assert.equal(rail.focused, 1, "the rail opened and the student was not put in it");
    assert.equal(p.pending(), 0, "it went on looking after it had found the field");
  } finally { p.done(); }
});

test("it stops looking for a field that never mounts", () => {
  const handle = el("button", { "aria-label": NAMES.expand, "aria-expanded": "false" });
  const p = press([handle], true);
  try {
    let ran = 0;
    // Capped here as well, so a wait with no end fails this test and does not hang it.
    while (ran <= RAIL_FIELD_FRAMES && p.frame()) ran++;
    assert.equal(ran, RAIL_FIELD_FRAMES, "the wait for the rail's field is not the bounded one");
    assert.equal(handle.clicked, 1, "the handle was pressed again while waiting, which folds the rail back");
  } finally { p.done(); }
});

test("with no rail to be found the event is still sent", () => {
  // A wide window whose rail is not mounted, or one whose names have moved:
  // the event is what the button did before, and all there is left to try.
  const other = el("button", { "aria-label": "Something else", "aria-expanded": "false" });
  const p = press([sheetField(false), other], true);
  try {
    assert.deepEqual(p.events, ["open-ai-tutor"]);
    assert.equal(other.clicked, 0, "it pressed a collapsed control that is not the tutor's");
  } finally { p.done(); }
});

test("the rail still answers to the names the button looks it up by", () => {
  const chrome = withoutComments(src("app/ai-tutor-chrome.tsx"));
  const from = chrome.indexOf("export function AISidebar(");
  const to = chrome.indexOf("function MobileAISheet(", from);
  assert.ok(from !== -1 && to > from, "the rail is no longer AISidebar, followed by MobileAISheet — this scan has lost it");
  const rail = chrome.slice(from, to);
  const field = tag(rail, rail.indexOf("<input"));
  assert.match(field, /aria-label=\{t\("tutor\.askAnything"\)\}/, "the rail's field is not called tutor.askAnything any more");
  const handle = tag(rail, rail.indexOf("<button"));
  assert.match(handle, /aria-label=\{collapsed \? t\("tutor\.expand"\) : /, "the rail's handle is not called tutor.expand while collapsed");
  assert.match(handle, /aria-expanded=\{!collapsed\}/);
  assert.match(handle, /onClick=\{\(\) => setCollapsed\(!collapsed\)\}/, "pressing the handle no longer opens the rail");
  // And the two breakpoints are one: the rail's own, and the one the button reads.
  assert.match(chrome, new RegExp(`const RAIL_MEDIA = "${TUTOR_RAIL_MEDIA.replace(/[()]/g, "\\$&")}";`));
  assert.match(rail, /\bhidden md:flex\b/);
  assert.match(chrome.slice(to), /\bmd:hidden\b/);
});

test("it is drawn as something to press, at a height a thumb can hit", () => {
  const first = tag(noSpeechBranch(), noSpeechBranch().indexOf("<button"));
  assert.match(first, /\bmin-h-11\b/, "the button is not held to 44 px");
  assert.doesNotMatch(noSpeechBranch(), /S\.muted/, "the control still wears the muted colours of a label");
  assert.match(first, /color: S\.primary/);
});

test("the pill says what the button does, not which browser to go and find", () => {
  const jsx = noSpeechBranch();
  assert.match(jsx, /t\("pack\.tutorTyped"\)/);
  assert.doesNotMatch(jsx, /tutorNeedsBrowser/, "the pack still tells a student their browser is the wrong one");
});

test("with a recogniser it is still the link to the spoken tutor", () => {
  const jsx = speechBranch();
  assert.match(jsx, /<Link href=\{`\/voice-tutor\?pack=\$\{id\}&mode=lecture`\}/);
  assert.doesNotMatch(jsx.slice(0, jsx.indexOf("</Link>")), /open-ai-tutor/);
});

test("every language has the pill, and none of them names a browser", () => {
  for (const locale of LOCALES) {
    const dict = src(`lib/i18n/dictionaries/${locale}.ts`);
    const m = dict.match(/^\s*tutorTyped: "([^"]+)",$/m);
    assert.ok(m, `${locale} has no pack.tutorTyped`);
    assert.doesNotMatch(m[1], /Safari|Chrome/, `${locale}: the pill names a browser`);
    // A pill, on one line inside a 320 px phone: the longest that was measured
    // doing so is Sinhala's, at 23 characters.
    assert.ok(m[1].length <= 30, `${locale}: "${m[1]}" is ${m[1].length} characters, long for a pill`);
  }
});
