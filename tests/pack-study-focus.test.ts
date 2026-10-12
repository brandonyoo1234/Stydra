import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { focusIsLost } from "../lib/review-session";
import { withoutComments } from "./strip-comments";

// A rating pressed from the keyboard in a pack's study session.
//
// The three ratings and the Prev and Next row were two unkeyed <div>s of
// buttons in one slot, so React kept the nodes: Enter on Easy left focus on
// what was drawn into Easy's button, which is Next, and Enter on Forgot left
// it on Prev. Got it has no button behind it and left focus on <body>, outside
// a modal dialog. On main, at 1280x720 on a six-card pack, six rounds of
// Space, Tab to Easy, Enter ended on card 5 of 6 with one card rated: Space on
// Next is a press of Next.
//
// The rows have keys now, so the pressed rating goes with its row, and the
// session gives the card focus when the deal moves on and nothing else holds
// it. The effects are read out of the page and run here against a stand-in
// document with the real `focusIsLost`.

const SOURCE = withoutComments(readFileSync(join(process.cwd(), "app/pack/[id]/page.tsx"), "utf8"));
const STUDY = SOURCE.slice(SOURCE.indexOf("function StudyMode("), SOURCE.indexOf("function RecallMode("));

const ON_DEAL = /useEffect\(\(\) => \{((?:(?!useEffect\()[\s\S])*?cardRef(?:(?!useEffect\()[\s\S])*?)\}, \[deal, showSummary\]\);/;
const ON_FLIP = /useEffect\(\(\) => \{((?:(?!useEffect\()[\s\S])*?cardRef(?:(?!useEffect\()[\s\S])*?)\}, \[flipped\]\);/;

type Active = { isConnected: boolean; matches(selector: string): boolean } | null;
type Seen = { deal: number; showSummary: boolean };

function el(over: Partial<{ isConnected: boolean; disabled: boolean }> = {}) {
  return {
    isConnected: over.isConnected ?? true,
    matches: (selector: string) => selector === ":disabled" && (over.disabled ?? false),
  };
}

/** Runs the deal effect once: `was` is the render before, `now` this one. Returns the card's focus calls. */
function afterDeal(was: Seen, now: Seen, active: (body: Active) => Active, card: "mounted" | "gone" = "mounted") {
  const found = STUDY.match(ON_DEAL);
  assert.ok(found, "StudyMode has an effect on [deal, showSummary] that reaches the card");
  const calls: unknown[][] = [];
  const body = el();
  const doc = { body, activeElement: active(body) };
  const cardRef = { current: card === "mounted" ? { focus: (...args: unknown[]) => { calls.push(args); } } : null };
  const focusedFor = { current: was };
  const run = new Function("deal", "showSummary", "focusedFor", "focusIsLost", "document", "cardRef", found[1]);
  run(now.deal, now.showSummary, focusedFor, focusIsLost, doc, cardRef);
  return { calls, remembered: focusedFor.current };
}

const FOCUSED = [[{ preventScroll: true }]];

test("a rating pressed from the keyboard: the next card takes the focus the removed rating left on the body", () => {
  const r = afterDeal({ deal: 4, showSummary: false }, { deal: 5, showSummary: false }, (body) => body);
  assert.deepEqual(r.calls, FOCUSED);
  assert.deepEqual(r.remembered, { deal: 5, showSummary: false });
});

test("the same when the browser still names the removed rating, a disabled button, or nothing", () => {
  const was = { deal: 0, showSummary: false };
  const now = { deal: 1, showSummary: false };
  assert.deepEqual(afterDeal(was, now, () => el({ isConnected: false })).calls, FOCUSED);
  assert.deepEqual(afterDeal(was, now, () => el({ disabled: true })).calls, FOCUSED);
  assert.deepEqual(afterDeal(was, now, () => null).calls, FOCUSED);
});

test("Exit, the tutor's field and a Next the student pressed keep the focus they hold", () => {
  assert.deepEqual(afterDeal({ deal: 2, showSummary: false }, { deal: 3, showSummary: false }, () => el()).calls, []);
});

test("nothing moves when the session opens, or on a render that dealt nothing", () => {
  // The first run sees what the ref was made with: the dialog has the focus.
  assert.deepEqual(afterDeal({ deal: 0, showSummary: false }, { deal: 0, showSummary: false }, (body) => body).calls, []);
  assert.deepEqual(afterDeal({ deal: 7, showSummary: false }, { deal: 7, showSummary: false }, (body) => body).calls, []);
});

test("the finish is the heading's: the card is not focused while the summary is up", () => {
  const r = afterDeal({ deal: 5, showSummary: false }, { deal: 6, showSummary: true }, (body) => body);
  assert.deepEqual(r.calls, []);
  assert.deepEqual(r.remembered, { deal: 6, showSummary: true });
});

test("back from the summary, Keep studying and Study again leave focus nowhere and the card takes it", () => {
  assert.deepEqual(afterDeal({ deal: 6, showSummary: true }, { deal: 6, showSummary: false }, (body) => body).calls, FOCUSED);
  assert.deepEqual(afterDeal({ deal: 6, showSummary: true }, { deal: 7, showSummary: false }, () => el({ isConnected: false })).calls, FOCUSED);
});

test("no card on the page is not an error", () => {
  assert.deepEqual(afterDeal({ deal: 0, showSummary: false }, { deal: 1, showSummary: false }, (body) => body, "gone").calls, []);
});

test("Space on a page with focus nowhere: the turned card takes it, and a face-down card takes nothing", () => {
  const found = STUDY.match(ON_FLIP);
  assert.ok(found, "StudyMode has an effect on [flipped] that reaches the card");
  const turn = (flipped: boolean, active: (body: Active) => Active) => {
    const calls: unknown[][] = [];
    const body = el();
    const cardRef = { current: { focus: (...args: unknown[]) => { calls.push(args); } } };
    new Function("flipped", "focusIsLost", "document", "cardRef", found[1])(flipped, focusIsLost, { body, activeElement: active(body) }, cardRef);
    return calls;
  };
  assert.deepEqual(turn(true, (body) => body), FOCUSED);
  assert.deepEqual(turn(true, () => el()), []);
  assert.deepEqual(turn(false, (body) => body), []);
});

test("the card it focuses is the one that flips: one button holds the ref, its position as key, and the expanded state", () => {
  assert.match(STUDY, /const cardRef = useRef<HTMLButtonElement>\(null\);/);
  assert.match(STUDY, /const focusedFor = useRef\(\{ deal, showSummary \}\);/);
  assert.equal(STUDY.split("ref={cardRef}").length - 1, 1);
  assert.match(STUDY, /<button ref=\{cardRef\} key=\{current\} type="button" onClick=\{\(\) => setFlipped\(\(f\) => !f\)\} aria-expanded=\{flipped\}/);
});

test("the ratings and the Prev and Next row are two rows to React, so a rating cannot hand its focus to Prev or Next", () => {
  const ratings = STUDY.indexOf('<div key="ratings" className="study-fx-ratings ');
  const nav = STUDY.indexOf('<div key="nav" ');
  assert.ok(ratings > 0, "the ratings row has its own key");
  assert.ok(nav > ratings, "the Prev and Next row has its own key, and is the other branch");
  // They are the two arms of one conditional, which is why they shared nodes.
  assert.match(STUDY.slice(ratings, nav), /\) : \(\s*$/);
  assert.match(STUDY.slice(ratings, nav), /t\("pack\.hard"\)[\s\S]*t\("pack\.medium"\)[\s\S]*t\("pack\.easy"\)/);
  assert.match(STUDY.slice(nav, nav + 2400), /t\("pack\.prev"\)[\s\S]*t\("pack\.nextArrow"\)/);
  // No unkeyed copy of either row is left beside them.
  assert.equal(STUDY.split('className="study-fx-ratings ').length - 1, 1);
});

test("the finish still belongs to the summary's heading", () => {
  assert.match(STUDY, /const doneRef = useFocusOnArrival<HTMLHeadingElement>\(showSummary\);/);
});
