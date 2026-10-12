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
 *
 * What places the bar is `watchEditBar` in lib/edit-bar.ts, run here against
 * stand-ins for the window and the document. It was the body of the
 * component's effect, pinned by the text of its lines, and the one line no pin
 * read was the first `place()`: without it both this file and
 * tests/motion-safe-scroll.test.ts passed, 16 of 16, while Save and Cancel sat
 * behind the tab bar on every phone until something resized.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src, tagEnd } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { coveredBy, editBarBelow, FIELD_GAP, watchEditBar, type EditBarEnv } from "../lib/edit-bar";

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
  // The title's row: from the field to the first row under it that is drawn
  // only outside the editor. That was the study buttons; it is the exam
  // countdown since a set date is shown above them, with a button of its own
  // that the field never shares a row with (tests/pack-exam-date.test.ts).
  const field = PAGE.indexOf('aria-label={t("common.packTitle")}');
  const row = PAGE.indexOf("{!editMode && ", field);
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
  // One alert, holding the sentence and the X that puts it away.
  assert.equal([...BAR.matchAll(/role="alert"/g)].length, 1);
  assert.match(BAR, /\{error && \(\s*<div role="alert"[^>]*>\s*<p[^>]*>\{error\}<\/p>/);
  // The fixed banner at the top of the screen steps aside for it, or a screen
  // reader hears one failure twice.
  const banners = [...PAGE.matchAll(/\{writeError && ([^(]*)\(\s*<div role="alert"/g)];
  assert.equal(banners.length, 1, "the page's own write-failure banner moved; this test reads its condition");
  assert.match(banners[0][1], /^!editMode && $/);
});

test("the failed-save sentence on the bar can be put away, and Save stays", () => {
  // Outside the editor the same sentence has an X. Here it had none: it sat
  // over the last card until the next Save or a Cancel, and Cancel costs the
  // rewrite. Measured on main at 390x844 with the PATCH failing: no button in
  // the alert at all.
  const alert = BAR.slice(BAR.indexOf('<div role="alert"'));
  const x = alert.slice(alert.indexOf("<button"), tagEnd(alert, alert.indexOf("<button")));
  assert.match(x, /onClick=\{onDismiss\}/, "the X on the bar's sentence does not run onDismiss");
  assert.match(x, /aria-label=\{closeLabel\}/, "the X has no name");
  assert.match(x, /type="button"/);
  // 44px a side, the size every other X on a phone is.
  const classes = classesOf(x);
  assert.ok(classes.includes("h-11") && classes.includes("w-11"), `the X is smaller than 44px: ${classes.join(" ")}`);
  assert.ok(classes.includes("shrink-0"), "a long sentence would squeeze the X");

  // The page's press clears the sentence and nothing else: the editor stays
  // open, with what was typed, and Save is where it was.
  const { open } = barSpan(PAGE);
  const tag = PAGE.slice(open, tagEnd(PAGE, open));
  assert.match(tag, /onDismiss=\{\(\) => setWriteError\(null\)\}/);
  assert.match(tag, /closeLabel=\{t\("common\.close"\)\}/);
});

test("the bar rides the foot of the screen, above the tab bar, and is not fixed", () => {
  const root = BAR.slice(BAR.indexOf("<div ref={bar}"), tagEnd(BAR, BAR.indexOf("<div ref={bar}")));
  const classes = classesOf(root);
  assert.ok(classes.includes("sticky"), `the bar is not sticky: ${classes.join(" ")}`);
  assert.ok(!classes.includes("fixed"), "fixed, the bar sits over the last card for good");
  assert.ok(!classes.some((c) => /(^|:)hidden$/.test(c)), "the bar is hidden at some width");
  assert.match(root, /bottom: `\$\{below\}px`/);
  // Measured, not assumed, and before the first paint: the real window, the
  // real document and the real reserve, handed to the function tested below.
  const effect = /useLayoutEffect\(\(\) => \{\s*return watchEditBar\(\{([^}]*)\}\);\s*\}, \[\]\);/.exec(BAR);
  assert.ok(effect, "the bar no longer hands its placing to watchEditBar from a layout effect, and returns its cleanup");
  for (const given of [
    "win: window,", "doc: document,", "Observer: MutationObserver,", "reserved: bottomReserved,", "bar: () => bar.current,",
    "setBelow: (px) => setBelow((was) => (was === px ? was : px)),",
  ]) {
    assert.ok(effect[1].includes(given), `watchEditBar is not given \`${given}\``);
  }
  assert.match(BAR, /const \[below, setBelow\] = useState\(0\);/);
  // With nothing under it the bar pays for the home indicator itself.
  assert.match(root, /paddingBottom: below \? "0\.75rem" : "calc\(0\.75rem \+ var\(--safe-bottom\)\)"/);
  assert.match(BAR, /\{children\}/);
});

/** Who is listening for what, on one stand-in target. */
class Ears {
  heard = new Map<string, Set<() => void>>();
  addEventListener(type: string, fn: () => void): void {
    if (!this.heard.has(type)) this.heard.set(type, new Set());
    this.heard.get(type)!.add(fn);
  }
  removeEventListener(type: string, fn: () => void): void {
    this.heard.get(type)?.delete(fn);
  }
  fire(type: string): void {
    for (const fn of [...(this.heard.get(type) ?? [])]) fn();
  }
  count(): number {
    return [...this.heard.values()].reduce((n, set) => n + set.size, 0);
  }
}

type Box = { top: number; bottom: number };
type Typed = { tagName: string; type?: string; getBoundingClientRect(): Box };

/**
 * A phone with the editor open: an 844px screen, the tab bar from 779, the
 * editor's bar riding from 710 to 779. Every part can be moved by the test.
 */
function phone(opts: { viewport?: boolean } = {}) {
  const win = new Ears();
  const viewport = new Ears();
  const doc = new Ears();
  const body = { is: "body" };
  const root = { style: { scrollBehavior: "smooth" } };
  const state = {
    innerHeight: 844,
    /** The tab bar: null when the page has none. */
    nav: { top: 779, bottom: 844, display: "flex" } as (Box & { display: string }) | null,
    reserve: 0,
    barBox: { top: 710, bottom: 779 } as Box | null,
    /** What has the cursor, and whether it is one of the bar's own. */
    active: null as Typed | null,
    activeInBar: false,
  };
  const seen = {
    below: [] as number[],
    asked: [] as string[],
    scrolls: [] as { args: unknown[]; rootDuring: string }[],
    observers: [] as { changed: () => void; target: unknown; options: unknown; live: boolean }[],
  };
  class Observer {
    private me: (typeof seen.observers)[number];
    constructor(changed: () => void) {
      this.me = { changed, target: null, options: null, live: false };
      seen.observers.push(this.me);
    }
    observe(target: object, options: object): void {
      this.me.target = target;
      this.me.options = options;
      this.me.live = true;
    }
    disconnect(): void {
      this.me.live = false;
    }
  }
  const navEl = { getBoundingClientRect: (): Box => ({ top: state.nav!.top, bottom: state.nav!.bottom }) };
  const barEl = {
    getBoundingClientRect: (): Box => state.barBox!,
    contains: (other: object | null) => other !== null && other === state.active && state.activeInBar,
  };
  const env: EditBarEnv = {
    win: {
      addEventListener: (type, fn) => win.addEventListener(type, fn),
      removeEventListener: (type, fn) => win.removeEventListener(type, fn),
      get innerHeight() { return state.innerHeight; },
      ...(opts.viewport === false ? {} : { visualViewport: viewport }),
      getComputedStyle: (el) => {
        assert.equal(el, navEl, "a style read of something other than the tab bar");
        return { display: state.nav!.display };
      },
      scrollBy: (...args: unknown[]) => { seen.scrolls.push({ args, rootDuring: root.style.scrollBehavior }); },
    },
    doc: {
      addEventListener: (type, fn) => doc.addEventListener(type, fn),
      removeEventListener: (type, fn) => doc.removeEventListener(type, fn),
      querySelector: (selector) => { seen.asked.push(selector); return state.nav ? navEl : null; },
      get activeElement() { return state.active; },
      documentElement: root,
      body,
    },
    Observer,
    reserved: () => state.reserve,
    bar: () => (state.barBox ? barEl : null),
    setBelow: (px) => { seen.below.push(px); },
  };
  /** The body's style changed while the observer was connected. */
  const bodyStyleChanged = () => { for (const o of seen.observers) if (o.live) o.changed(); };
  return { env, win, viewport, doc, body, root, state, seen, bodyStyleChanged };
}

const textarea = (box: Box): Typed => ({ tagName: "TEXTAREA", getBoundingClientRect: () => box });

test("the bar is placed above the tab bar before anything fires", () => {
  const p = phone();
  watchEditBar(p.env);
  // No resize, no focus, no style change: a phone that opens the editor and
  // holds still. 844 - 779, the tab bar's own height.
  assert.deepEqual(p.seen.below, [65], "the editor opened with Save and Cancel behind the tab bar");
  assert.deepEqual(p.seen.asked, ["nav.bottom-nav"]);
  assert.deepEqual(p.seen.scrolls, [], "placing the bar moved the page");
});

test("the first placing counts what is there: no tab bar, a hidden one, a strip holding room", () => {
  const desktop = phone();
  desktop.state.nav = null;
  desktop.state.innerHeight = 720;
  watchEditBar(desktop.env);
  assert.deepEqual(desktop.seen.below, [0]);

  // Drawn in the page and switched off by the stylesheet at this width: its
  // box is still measurable, and it covers nothing.
  const wide = phone();
  wide.state.nav!.display = "none";
  watchEditBar(wide.env);
  assert.deepEqual(wide.seen.below, [0], "a tab bar that is display:none lifted the bar");

  const consent = phone();
  consent.state.reserve = 58;
  watchEditBar(consent.env);
  assert.deepEqual(consent.seen.below, [123], "the consent strip's reserve is not under the bar");
});

test("a resize places the bar again, the window's or the visual viewport's", () => {
  const p = phone();
  watchEditBar(p.env);
  // Turned on its side: the tab bar keeps its height on a shorter screen.
  p.state.innerHeight = 390;
  p.state.nav = { top: 325, bottom: 390, display: "flex" };
  p.state.reserve = 10;
  p.win.fire("resize");
  assert.deepEqual(p.seen.below, [65, 75], "a window resize did not place the bar again");
  // Wide enough for the sidebar: the tab bar goes.
  p.state.nav.display = "none";
  p.state.reserve = 0;
  p.viewport.fire("resize");
  assert.deepEqual(p.seen.below, [65, 75, 0], "a visual viewport resize did not place the bar again");

  // A browser with no visualViewport still gets a placed bar and a clean exit.
  const old = phone({ viewport: false });
  const stop = watchEditBar(old.env);
  assert.deepEqual(old.seen.below, [65]);
  old.win.fire("resize");
  assert.deepEqual(old.seen.below, [65, 65]);
  stop();
  assert.equal(old.win.count(), 0);
});

test("a strip claiming room at the foot of the page places the bar again", () => {
  const p = phone();
  watchEditBar(p.env);
  assert.equal(p.seen.observers.length, 1);
  const [watching] = p.seen.observers;
  // lib/bottom-reserve.ts writes the reserve as padding on the body's style.
  assert.equal(watching.target, p.body, "the observer is not watching the body");
  assert.deepEqual(watching.options, { attributes: true, attributeFilter: ["style"] });
  assert.ok(watching.live);
  p.state.reserve = 58;
  p.bodyStyleChanged();
  assert.deepEqual(p.seen.below, [65, 123], "the install offer appeared and the bar stayed under it");
  p.state.reserve = 0;
  p.bodyStyleChanged();
  assert.deepEqual(p.seen.below, [65, 123, 65]);
});

test("the bar moves the page, not itself, when a field is focused under it", () => {
  const p = phone();
  watchEditBar(p.env);
  // Measured: a card's answer with 14px showing over the bar.
  p.state.active = textarea({ top: 696, bottom: 760 });
  p.doc.fire("focusin");
  assert.equal(p.seen.scrolls.length, 1, "the covered field was left under the bar");
  // No `behavior` in the call (tests/motion-safe-scroll.test.ts): two numbers.
  assert.deepEqual(p.seen.scrolls[0].args, [0, 760 + FIELD_GAP - 710]);
  // The page scrolls smoothly by its stylesheet; this one jump does not.
  assert.equal(p.seen.scrolls[0].rootDuring, "auto", "the jump glides while the keyboard is opening");
  assert.equal(p.root.style.scrollBehavior, "smooth", "the page's own scroll-behavior was not put back");
  // Focus moves no bar: the placing is the resize's and the observer's.
  assert.deepEqual(p.seen.below, [65]);

  // An inline value of nothing is put back as nothing.
  p.root.style.scrollBehavior = "";
  p.doc.fire("focusin");
  assert.equal(p.seen.scrolls[1].rootDuring, "auto");
  assert.equal(p.root.style.scrollBehavior, "");
  // Unlike /upload's Start studying bar, never out of sight while typing.
  assert.ok(!/visibility/.test(BAR), "the bar hides; Save is the one press an editor cannot be without");
});

test("the page stays where it is when nothing being typed in is under the bar", () => {
  const p = phone();
  watchEditBar(p.env);
  const still = (why: string) => {
    p.doc.fire("focusin");
    assert.deepEqual(p.seen.scrolls, [], why);
    assert.equal(p.root.style.scrollBehavior, "smooth", `${why}, and the root's scroll-behavior was touched`);
  };
  p.state.active = null;
  still("nothing has the cursor");
  p.state.active = textarea({ top: 600, bottom: 698 });
  still("a field clear of the bar moved the page");
  // Save itself, or a field someone puts on the bar: under nothing.
  p.state.active = textarea({ top: 696, bottom: 760 });
  p.state.activeInBar = true;
  still("a control on the bar itself moved the page");
  p.state.activeInBar = false;
  // A card's delete button under the bar opens no keyboard.
  p.state.active = { tagName: "BUTTON", getBoundingClientRect: () => ({ top: 696, bottom: 760 }) };
  still("a button moved the page");
  p.state.active = { tagName: "INPUT", type: "checkbox", getBoundingClientRect: () => ({ top: 696, bottom: 760 }) };
  still("a checkbox moved the page");
  // The bar not drawn yet.
  p.state.active = textarea({ top: 696, bottom: 760 });
  p.state.barBox = null;
  still("a bar that is not there moved the page");
});

test("leaving the editor stops all of it", () => {
  const p = phone();
  const stop = watchEditBar(p.env);
  assert.deepEqual([...p.win.heard.keys()], ["resize"]);
  assert.deepEqual([...p.viewport.heard.keys()], ["resize"]);
  assert.deepEqual([...p.doc.heard.keys()], ["focusin"]);
  assert.equal(p.win.count() + p.viewport.count() + p.doc.count(), 3);
  stop();
  assert.equal(p.win.count(), 0, "still listening to the window's resize");
  assert.equal(p.viewport.count(), 0, "still listening to the visual viewport's resize");
  assert.equal(p.doc.count(), 0, "still listening for focus");
  assert.equal(p.seen.observers[0].live, false, "the observer on the body was not disconnected");
  // And nothing is left that could set state on a bar that is gone.
  p.state.reserve = 58;
  p.state.active = textarea({ top: 696, bottom: 760 });
  p.win.fire("resize");
  p.viewport.fire("resize");
  p.doc.fire("focusin");
  p.bodyStyleChanged();
  assert.deepEqual(p.seen.below, [65]);
  assert.deepEqual(p.seen.scrolls, []);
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
