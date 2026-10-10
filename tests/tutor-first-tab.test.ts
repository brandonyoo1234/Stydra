/**
 * Two rules for the tutor's chrome, one for a laptop and one for a small phone.
 *
 * The first Tab of a signed-in screen lands on "Skip to content". The rail is
 * drawn from the first paint at 1280x720, its scroll anchor ran on mount with
 * nothing but the greeting in the log, and Chrome starts the next Tab from the
 * last element `scrollIntoView` scrolled to: on /dashboard, /review, a pack,
 * /upload and /settings the first Tab went to the tutor's "Quiz me" chip and
 * the skip link was the seventh stop. An empty transcript is not followed.
 *
 * The phone sheet keeps its header at the free wall. The offer was drawn in
 * the composer, which never shrinks: 330 px in Korean and 444 px in Sinhala
 * inside a 398 px sheet at 320x568. The transcript was left 24 px, the sheet's
 * own box was scrolled 227 px (ko) and 405 px (si) to keep the composer in
 * view, and the header with the only close button was above the screen. The
 * offer is the last thing in the transcript now, which is the one part of the
 * sheet that scrolls.
 *
 * And a third, for the same phone. The sheet opened at that wall put the
 * cursor in its field: a field that can only be answered with the refusal
 * already on the screen, and whose keyboard takes half the sheet away from the
 * one screen that quotes the price. The log opened at its top, and in Sinhala
 * at 320x568 the upgrade button (437..481) lay half under the composer (459).
 * Opened with the month spent, focus goes to the close button and the log
 * opens on the offer. The reply that spends the month is not an open.
 *
 * The anchor is not exported and needs a DOM, so its effect is lifted out of
 * the source and run against stand-ins, and so is the sheet's opening effect;
 * the sheet's markup is pinned in its source, comments stripped.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { tutorAnchor, type Turn } from "../lib/tutor-turn";

const chrome = withoutComments(src("app/ai-tutor-chrome.tsx"));

/** One top-level function of the file, from its name to the next one. */
function fn(name: string): string {
  const at = chrome.indexOf(`function ${name}(`);
  assert.ok(at > 0, `${name} was renamed`);
  const end = chrome.indexOf("\nfunction ", at + 1);
  const next = chrome.indexOf("\nexport function ", at + 1);
  const stops = [end, next].filter((i) => i > 0);
  return chrome.slice(at, stops.length ? Math.min(...stops) : undefined);
}

type Scrolled = { who: string; args: unknown };

/** An element that records being scrolled to. `boxes` is its layout boxes. */
const el = (who: string, log: Scrolled[], boxes = 1) => ({
  getClientRects: () => ({ length: boxes }),
  scrollIntoView: (args: unknown) => void log.push({ who, args }),
});

/**
 * The anchor's effect, as written, run once for one transcript.
 *
 * The body between `useEffect(() => {` and its dependency list is plain
 * JavaScript, so it is compiled as it stands with the hook's own names as
 * parameters. A hook rewritten into a shape this cannot read fails here, by
 * name, and does not pass by matching nothing.
 */
function runAnchor(dep: readonly Turn[], opts: { active?: boolean; reply?: boolean; boxes?: number } = {}): Scrolled[] {
  const hook = fn("useScrollAnchor");
  const open = "useEffect(() => {";
  const from = hook.indexOf(open);
  const to = hook.indexOf("}, [dep, active]);");
  assert.ok(from > 0 && to > from, "the anchor's effect is no longer `useEffect(() => { … }, [dep, active])`");
  const body = hook.slice(from + open.length, to);
  const log: Scrolled[] = [];
  const run = new Function("dep", "active", "bottomRef", "replyRef", "tutorAnchor", "scrollBehavior", body);
  run(
    dep,
    opts.active ?? true,
    { current: el("end", log, opts.boxes) },
    { current: opts.reply ? el("reply", log, opts.boxes) : null },
    tutorAnchor,
    () => "smooth",
  );
  return log;
}

const ask = (content: string): Turn => ({ role: "user", content });
const answer = (content: string): Turn => ({ role: "assistant", content });

test("a transcript with nothing in it is not scrolled to, so the first Tab starts at the top of the page", () => {
  assert.deepEqual(runAnchor([]), [], "the greeting alone moved the page's focus starting point into the rail");
  // The effect runs again for a new array with the same nothing in it: a
  // reopened surface, a re-render that rebuilt the list. Still not a scroll.
  assert.deepEqual(runAnchor([], { active: true }), []);
  assert.deepEqual(runAnchor(Object.freeze([]) as readonly Turn[]), []);
});

test("every turn after that is followed, in the one call shape", () => {
  const shape = { behavior: "smooth", block: "start" };
  // The student's own message, and the dots under it: the end of the log.
  assert.deepEqual(runAnchor([ask("q")]), [{ who: "end", args: shape }]);
  // An answer that has just landed: its first line.
  assert.deepEqual(runAnchor([ask("q"), answer("a")], { reply: true }), [{ who: "reply", args: shape }]);
  assert.deepEqual(runAnchor([ask("q"), answer("a"), ask("q2")]), [{ who: "end", args: shape }]);
  // The surface that is closed, or `display:none` at this width, stays still.
  assert.deepEqual(runAnchor([ask("q")], { active: false }), []);
  assert.deepEqual(runAnchor([ask("q")], { boxes: 0 }), []);
  // And the call is the one tests/motion-safe-scroll.test.ts allows.
  const hook = fn("useScrollAnchor");
  assert.equal((hook.match(/\.scrollIntoView\(/g) ?? []).length, 1);
  assert.match(hook, /el\.scrollIntoView\(\{ behavior: scrollBehavior\(\), block: "start" \}\)/);
});

test("the sheet's header is outside the part that scrolls, and that part can shrink", () => {
  const sheet = fn("MobileAISheet");
  const header = sheet.indexOf("<div data-sheet-header");
  const log = sheet.indexOf('<div role="log"');
  const end = sheet.indexOf("<div ref={bottomRef} />");
  assert.ok(header > 0 && log > header && end > log, "header, then the log, then the log's last row");
  assert.equal(sheet.indexOf('<div role="log"', log + 1), -1, "one log in the sheet");
  const head = tag(sheet, header);
  assert.match(head, /className="(?:[^"]* )?shrink-0(?: [^"]*)?"/, "a header that shrinks is a header that is squeezed out");
  // The close button is in the header: between its opening tag and the log.
  const close = sheet.indexOf('<button onClick={onClose} aria-label={t("common.close")}');
  assert.ok(close > header && close < log, "the close button left the header");
  const open = tag(sheet, log);
  for (const c of ["flex-1", "min-h-0", "overflow-y-auto"]) {
    assert.match(open, new RegExp(`className="(?:[^"]* )?${c}(?: [^"]*)?"`), `the log lost ${c}`);
  }
  // The sheet is the column those three are laid out in.
  const root = tag(sheet, sheet.indexOf("<div\n        ref={sheetRef}"));
  assert.match(root, /className="[^"]*\bflex flex-col\b[^"]*"/);
});

test("the free offer is the transcript's last row in the sheet, and the composer carries the meter alone", () => {
  const sheet = fn("MobileAISheet");
  const log = sheet.indexOf('<div role="log"');
  const end = sheet.indexOf("<div ref={bottomRef} />");
  const offers = [...sheet.matchAll(/<TutorOffer\b/g)].map((m) => m.index);
  assert.equal(offers.length, 1);
  assert.ok(offers[0] > log && offers[0] < end, "the offer is outside the log, where nothing scrolls");
  // The end row is only there once there is a conversation: the sheet opens
  // on whatever `bottomRef` holds, and with nothing said that was the offer's
  // last lines, its button scrolled out above them.
  assert.match(sheet.slice(offers[0], end), /^<TutorOffer usage=\{tutor\.usage\} userId=\{tutor\.userId\} email=\{tutor\.userEmail\} ref=\{offerRef\} \/>\s*(?:\{\s*\}\s*)?\{messages\.length > 0 && $/,
    "the offer is the row just above the end of the log, and is not a second live region inside it");
  // No suggestion chips beside it: each one can only be answered by the same
  // refusal, and their rows were the height the transcript did not have.
  assert.match(sheet, /const spent = tutor\.usage !== null && tutor\.usage\.used >= tutor\.usage\.quota;/);
  const chips = sheet.indexOf('{[t("tutor.suggestQuiz"), t("tutor.suggestSummarize"), t("tutor.suggestFocus")]');
  assert.ok(chips > end, "the sheet's suggestions moved");
  assert.match(sheet.slice(end, chips), /\{messages\.length === 0 && !spent && \(\s*<div className="[^"]*\bshrink-0\b[^"]*">\s*$/,
    "the suggestions are drawn beside the offer again");
  const meters = [...sheet.matchAll(/<TutorMeter\b/g)].map((m) => m.index);
  assert.equal(meters.length, 1);
  assert.ok(meters[0] > end, "the meter stays in the composer");
  assert.match(tag(sheet, meters[0]), /\boffer=\{false\}/, "the composer draws the offer again, at its full height");
});

test("the rail keeps the offer under its meter, and both surfaces draw the one offer", () => {
  const rail = fn("AISidebar");
  assert.equal((rail.match(/<TutorOffer\b/g) ?? []).length, 0);
  assert.match(rail, /<TutorMeter usage=\{tutor\.usage\} userId=\{tutor\.userId\} email=\{tutor\.userEmail\} \/>/);
  const meter = fn("TutorMeter");
  assert.match(meter, /\boffer = true\b/, "the rail's meter draws the offer unless told not to");
  assert.match(meter, /\{offer && <TutorOffer usage=\{usage\} userId=\{userId\} email=\{email\} className="mt-2" announced \/>\}/);
  assert.equal((chrome.match(/<UsageMeter\b/g) ?? []).length, 1, "one meter for both surfaces");
  const offer = fn("TutorOffer");
  // Nothing on a paid plan or a failed read, and nothing while replies are left.
  assert.match(offer, /if \(!usage\) return null;\s*return usage\.used >= usage\.quota \? \(/);
  assert.match(offer, /\) : null;\s*\}\s*$/);
  assert.match(offer, /t\("errors\.quotaChatFree", \{ quota: usage\.quota \}\)/);
  assert.match(offer, /<UpgradePrompt kind="free" userId=\{userId\} email=\{email\} \/>/);
  assert.match(offer, /role=\{announced \? "status" : undefined\}/);
  assert.equal((chrome.match(/<UpgradePrompt kind="free"/g) ?? []).length, 1, "the offer is written once");
});

/** What the sheet's opening effect did: what it focused and what it scrolled. */
type Opening = { focused: string[]; scrolled: Scrolled[] };

/**
 * The sheet's opening effect, as written, kept between runs the way a mounted
 * sheet keeps it: the refs are made once and each `run` is one pass of the
 * effect with that render's `open` and `spent`, its timers fired.
 *
 * Lifted the way the anchor is. The one cast in the body is TypeScript's and
 * is taken out by name, so a body that grows another fails to compile here.
 */
function mountSheet(opts: { conversation?: boolean } = {}) {
  const sheet = fn("MobileAISheet");
  const from = sheet.indexOf("useEffect(() => {\n    if (open) {");
  const to = sheet.indexOf("}, [open, spent, bottomRef, replyRef]);");
  assert.ok(from > 0 && to > from, "the sheet's opening effect is no longer `useEffect(() => { if (open) { … }, [open, spent, bottomRef, replyRef])`");
  const cast = "document.activeElement as HTMLElement | null";
  const body = sheet.slice(from + "useEffect(() => {".length, to);
  assert.equal(body.split(cast).length, 2, "the opener is read some other way");
  const effect = new Function(
    "open", "spent", "placedRef", "openerRef", "closeRef", "offerRef", "inputRef", "replyRef", "bottomRef", "document", "setTimeout",
    body.replace(cast, "document.activeElement"),
  );
  const log: Opening = { focused: [], scrolled: [] };
  const focusable = (who: string) => ({ focus: () => void log.focused.push(who) });
  const button = el("upgrade", log.scrolled);
  const selectors: string[] = [];
  const refs = {
    placedRef: { current: false },
    openerRef: { current: null },
    closeRef: { current: focusable("close") },
    offerRef: { current: { ...el("offer", log.scrolled), querySelector: (q: string) => (selectors.push(q), button) } },
    inputRef: { current: focusable("input") },
    replyRef: { current: opts.conversation ? el("reply", log.scrolled) : null },
    bottomRef: { current: opts.conversation ? el("end", log.scrolled) : null },
  };
  const doc = { activeElement: focusable("opener") };
  return {
    selectors,
    /** One pass of the effect: what it did, and after how long it moved focus. */
    run(isOpen: boolean, spent: boolean): Opening & { delays: number[] } {
      log.focused = [];
      log.scrolled.length = 0;
      const timers: (() => void)[] = [];
      const delays: number[] = [];
      effect(isOpen, spent, refs.placedRef, refs.openerRef, refs.closeRef, refs.offerRef, refs.inputRef, refs.replyRef, refs.bottomRef, doc,
        (f: () => void, ms: number) => { timers.push(f); delays.push(ms); });
      timers.forEach((f) => f());
      return { focused: [...log.focused], scrolled: [...log.scrolled], delays };
    },
  };
}

test("opened with the month spent, the sheet starts on the offer and raises no keyboard", () => {
  const sheet = mountSheet();
  const opened = sheet.run(true, true);
  assert.deepEqual(opened.focused, ["close"], "the field took focus at the wall, and on a phone that is the keyboard over the price");
  assert.deepEqual(opened.delays, [300], "focus moves once the sheet has slid in, as it does for the field");
  // The block, then its first button: the log alone moves, and only as far as
  // it has to. No behaviour is named, which tests/motion-safe-scroll.test.ts
  // reads as the stylesheet's to decide.
  assert.deepEqual(opened.scrolled, [
    { who: "offer", args: { block: "nearest" } },
    { who: "upgrade", args: { block: "nearest" } },
  ]);
  assert.deepEqual(sheet.selectors, ["a, button"]);

  // With a conversation still in the log it is the same: the offer, and not
  // the reply or the end the unspent sheet reopens on.
  const kept = mountSheet({ conversation: true }).run(true, true);
  assert.deepEqual(kept.focused, ["close"]);
  assert.deepEqual(kept.scrolled.map((s) => s.who), ["offer", "upgrade"]);
});

test("opened with replies left, the sheet still puts the cursor in its field", () => {
  const empty = mountSheet().run(true, false);
  assert.deepEqual(empty.focused, ["input"]);
  assert.deepEqual(empty.delays, [300]);
  assert.deepEqual(empty.scrolled, [], "nothing said, nothing to scroll to");
  const kept = mountSheet({ conversation: true }).run(true, false);
  assert.deepEqual(kept.focused, ["input"]);
  assert.deepEqual(kept.scrolled, [{ who: "reply", args: undefined }], "where the conversation was left");
});

test("the reply that spends the month is not an open, and closing hands focus back once", () => {
  const sheet = mountSheet({ conversation: true });
  assert.deepEqual(sheet.run(true, false).focused, ["input"]);
  // The tenth reply lands: `spent` turns, the effect runs again, and the
  // student is reading an answer the anchor has just put at its first line.
  assert.deepEqual(sheet.run(true, true), { focused: [], scrolled: [], delays: [] },
    "the reply that spent the month was scrolled away from, or the cursor was taken out of the field");
  // Closed: back to whatever opened it. And a count that changes while it is
  // shut: nothing, there is no opener to return to.
  assert.deepEqual(sheet.run(false, true), { focused: ["opener"], scrolled: [], delays: [] });
  assert.deepEqual(sheet.run(false, false), { focused: [], scrolled: [], delays: [] });
  // The next open is an open, and this one is at the wall.
  const again = sheet.run(true, true);
  assert.deepEqual(again.focused, ["close"]);
  assert.deepEqual(again.scrolled.map((s) => s.who), ["offer", "upgrade"]);
});

test("the two things the wall's opening reaches for are the sheet's own", () => {
  const sheet = fn("MobileAISheet");
  // The close button in the header carries the ref focus is sent to.
  const close = sheet.indexOf('<button onClick={onClose} aria-label={t("common.close")}');
  assert.match(tag(sheet, close), /\bref=\{closeRef\}/);
  assert.equal((sheet.match(/ref=\{closeRef\}/g) ?? []).length, 1);
  // And the offer's ref is on the amber block, the one `data-tutor-offer` is on.
  assert.equal((sheet.match(/ref=\{offerRef\}/g) ?? []).length, 1);
  assert.match(fn("TutorOffer"), /<div ref=\{ref\} data-tutor-offer /);
  // The field keeps the ref the unspent open focuses.
  assert.match(sheet, /<input ref=\{inputRef\} type="text"/);
  // The rail has no part in this: it draws its offer under the meter and
  // passes it no ref.
  assert.doesNotMatch(fn("TutorMeter"), /ref=/);
  assert.doesNotMatch(fn("AISidebar"), /offerRef|closeRef|placedRef/);
});
