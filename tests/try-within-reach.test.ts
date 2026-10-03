/**
 * Everything the demo asks a visitor to press has to be pressable.
 *
 * /try is the page the advertising buys. It opens in Instagram's in-app
 * webview, on a phone, with roughly 375x600 of screen, and it has three
 * controls that matter: the button that runs the demo, the refusal's way
 * forward when the cap turns someone away, and the panel under the finished
 * pack that asks for the account the campaign optimises on. Each of them was
 * unreachable in a different way, and none of the three was visible in a type
 * check or in any assertion this suite already had:
 *
 *   - the primary button shipped in the prerendered HTML with `disabled=""`,
 *     because its guard was written against a state that is empty until React
 *     arrives. A disabled button dispatches no click, so React's replay of a
 *     tap made during hydration never happened either;
 *   - `errorRef` was declared, dereferenced by `revealError`, and attached to
 *     nothing, so both callers were silent no-ops and the refusal went on
 *     being drawn under the fold;
 *   - `revealResult` spends its once-per-run guard on the skeleton, which is
 *     what lets a visitor watch the cards arrive — and left nothing for the
 *     end of the stream, where six cards are taller than the viewport and the
 *     ask sits under them.
 *
 * These read the page as text because there is no DOM here. That is enough:
 * every one of the three was a wiring mistake, not a rendering one.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { needsSession } from "../lib/protected-routes";

const PAGE = "app/try/page.tsx";
const LANDING = "app/landing-page.tsx";

const page = () => withoutComments(src(PAGE));

// ── refs ──────────────────────────────────────────────────────────────────
test("every element ref this page declares is attached to an element", () => {
  // The general form of the `errorRef` bug, because that is what it was: a ref
  // that is declared and dereferenced and never attached is a scroll that
  // silently doesn't happen, and nothing about the code's shape says so. The
  // sweep is over element refs only — `useRef(false)` and friends are values,
  // and are not meant to be attached to anything.
  const s = page();
  const declared = [...s.matchAll(/const (\w+) = useRef<HTML\w+>\(null\)/g)].map((m) => m[1]);
  assert.ok(declared.length >= 3, "the page stopped holding refs to the elements it scrolls");

  const unattached = declared.filter((name) => !s.includes(`ref={${name}}`));
  assert.deepEqual(unattached, [], "declared, dereferenced, attached to nothing");
});

test("the refusal's own ref is on the alert, not on whatever is nearest", () => {
  // `revealError` exists for one element: the red block that carries the cap's
  // sentence and the only way forward it offers. Attached to the result block
  // instead, it would scroll somewhere plausible and still never show it.
  const s = page();
  const alert = /<div\s+ref=\{errorRef\}\s+role="alert"/.exec(s);
  assert.ok(alert, "the refusal alert is not what errorRef points at");
  assert.match(s, /errorRef\.current\?\.scrollIntoView/, "revealError stopped scrolling it");
});

// ── the money button ──────────────────────────────────────────────────────
test("the demo's button is not born disabled", () => {
  // The empty-box guard is right and stays. What it may not do is decide from
  // a state that is empty because nothing has run yet: the server renders
  // `notes` as "", so a guard reading it alone ships a dead button to the
  // phone for the whole hydration window — which the page's own comment says
  // is long enough to paste into.
  //
  // PREMISE UPDATED 2026-09-07: the photo button gave the press a second thing
  // to wait for (`reading`), so the guard is a chain now rather than one flag
  // and a parenthesis.
  //
  // PREMISE UPDATED 2026-10-03 (w41 try-empty-press): an empty box no longer
  // disables the button at all. A disabled button ignores the press, and
  // `generate` answers an empty box with the count and the caret in the box
  // (tests/try-empty-press.test.ts). What is left of the guard is the topic
  // rule, and the empty box only dims the button. Both still read `mounted`:
  // whatever the box does to the button, it does from hydration, never from
  // first paint.
  const s = page();
  const disabled = /disabled=\{streaming(?: \|\| \w+)* \|\| \(([\s\S]{0,80}?)\)\}/.exec(s);
  assert.ok(disabled, "the primary button stopped guarding the topic, or stopped saying how");
  assert.match(disabled[1], /\bmounted\b/, "the topic guard is decided before React can read the box");
  assert.doesNotMatch(disabled[1], /notes/, "an empty box disables the button again, and a press on it is ignored");
  const dim = /const emptyBox = ([^;]+);/.exec(s);
  assert.ok(dim, "the empty box's quieter look is no longer one named value");
  assert.match(dim[1], /^mounted && /, "the empty box dims the button before React can read the box");
  assert.match(dim[1], /notes\.trim\(\)\.length === 0/, "the dim is no longer about the empty box");
  assert.match(s, /\$\{emptyBox \? " opacity-60" : ""\}/, "the button no longer draws the empty box quieter");
});

test("what makes the guard live is hydration itself, not the paste rescue", () => {
  // Both halves of the same requirement. `mounted` has to be false in the
  // render that has to match the prerendered HTML, and true from the moment
  // React can read the box — including for the visitor who pasted nothing,
  // who is the whole reason the guard exists. Flipped from inside the paste
  // rescue it would be owed to that visitor and never paid, because the
  // rescue gives up on an empty box.
  const s = page();
  const store = /const mounted = useSyncExternalStore\((\w+), (\w+), (\w+)\);/.exec(s);
  assert.ok(store, "nothing tells this page when it hydrated");
  const [, , client, server] = store;
  assert.match(
    s,
    new RegExp(`const ${server} = \\(\\) => false;`),
    "the server snapshot is not false, so the guard is decided before React can read the box",
  );
  assert.match(
    s,
    new RegExp(`const ${client} = \\(\\) => true;`),
    "the client snapshot never says hydrated, so the empty box is never guarded",
  );
  const rescue = /useEffect\(\(\) => \{[\s\S]{0,600}?notesRef\.current\?\.value[\s\S]{0,600}?\n  \}, \[\]\);/.exec(s);
  assert.ok(rescue, "the paste rescue moved");
  assert.doesNotMatch(
    rescue[0],
    /mounted/i,
    "the guard went back behind the paste rescue, which returns early on the empty box it is for",
  );
});

test("the run reads the box, not only the state that mirrors it", () => {
  // The other half of shipping the button enabled: a tap made before hydration
  // is replayed afterwards, and can reach the run while `notes` is still the
  // empty string the server rendered. Answering a pasted lecture with "add a
  // bit more material" is the failure that would replace the dead button.
  const s = page();
  assert.match(
    s,
    /const typed = notes \|\| notesRef\.current\?\.value \|\| "";/,
    "the run stopped falling back to the field itself",
  );
  assert.match(s, /if \(typed !== notes\) setNotes\(typed\)/, "the box and the state can disagree");
});

// ── the ask under the pack ────────────────────────────────────────────────
test("the panel that asks for the account is brought within reach", () => {
  // Six cards are taller than the viewport an ad lands in, so the panel under
  // them starts below the fold. `revealResult` cannot do it — its once-per-run
  // guard is deliberately spent on the skeleton so the cards are seen arriving
  // — which left the campaign's conversion moment reachable only by guessing.
  //
  // PREMISE CHANGED, and this is why. Until now these lines required
  // `panelRef.current?.scrollIntoView({ block: "nearest" })` and said in as
  // many words that "nearest" was what kept the cards the panel rests on.
  // Measured at 375x600 on the built page it does the exact opposite: the
  // panel is 492px of a 600px screen, "nearest" on an element that nearly
  // fills the viewport scrolls its bottom to the bottom, and the ask arrived
  // with cards one to five entirely above the screen and 76px of card six
  // showing. The proof was scrolled away to make room for the request to trade
  // an email for it, by the one line whose comment claimed it was the reason
  // the proof stayed. So what is pinned here is the property that was always
  // being asked for and was never true — the ask is placed by measuring the
  // ask, at a known height, and the scroll only ever goes down.
  const s = page();
  const fn = /function revealPanel\(\)[\s\S]{0,1200}?\n  \}\n/.exec(s);
  assert.ok(fn, "revealPanel moved");
  assert.doesNotMatch(
    fn[0],
    /scrollIntoView/,
    "the ask is placed by scrollIntoView again — every block value it takes is measured off the panel, which is taller than the phone this page is advertised into",
  );
  assert.match(
    fn[0],
    /askRef\.current/,
    "nothing scrolls to the ask, or it scrolls to the panel around it instead of the buttons in it",
  );
  // PREMISE CHANGED again, one measurement later. These lines used to require
  // `window.innerHeight * ASK_BOTTOM_FRACTION`, and re-measured at 375x600 on
  // the built page that put the ask row at 508-552 — underneath the consent
  // banner, which is `fixed` across the bottom 108px of the screen and is up
  // for exactly the visitor an advert has just delivered. 92% of a viewport
  // that has only 82% of itself left over is not on the screen. So the
  // fraction is taken of the usable height now, and the page has to go and
  // measure that rather than assume it or carry a copy of the banner's height.
  assert.match(
    fn[0],
    /usableBottom\(\) \* ASK_BOTTOM_FRACTION/,
    "the ask is landed against the whole viewport again, so the fixed consent banner covers it on the phone this page is advertised into",
  );
  assert.match(
    s,
    /function usableBottom\(\)[\s\S]{0,800}?elementFromPoint\(/,
    "nothing asks the browser what is covering the bottom of the screen — a hardcoded banner height would be a second number to drift",
  );
  assert.match(
    s,
    /const ASK_BOTTOM_FRACTION = 0\.9\d?;/,
    "the ask row is landed somewhere other than near the bottom of the screen — every pixel above it is a card, and the cards are the argument for pressing it",
  );
  assert.match(
    fn[0],
    /if \(target <= window\.scrollY \+ 1\) return;/,
    "the end of a stream can now drag the page back up, past a visitor who scrolled it themselves",
  );
  // Both endings of a run that produced a pack: the clean one, and a stream
  // that dropped with cards already on the screen. `hasPack` draws the panel
  // for both, so both owe the scroll.
  const run = /async function runGenerate\(\)[\s\S]*?\n  \}\n/.exec(s);
  assert.ok(run, "runGenerate is no longer one function");
  assert.equal(
    [...run[0].matchAll(/revealPanel\(\)/g)].length,
    2,
    "one of the two ways a run ends with cards on screen stopped asking",
  );
  assert.match(s, /ref=\{panelRef\}/, "the panel it scrolls to is not the panel that is drawn");
});

test("the ask lands with one finished card on the screen", () => {
  // The other half of the same instant. DemoCard draws `card.question` and
  // "tap to reveal"; `card.answer` is behind a tap, and nothing anywhere on
  // this page asks for that tap. So the panel that trades an email for the
  // cards was reached with six question sides on the screen and not one
  // answer — the demo asking to be believed rather than showing its work.
  const s = page();
  const fn = /function revealPanel\(\)[\s\S]{0,1200}?\n  \}\n/.exec(s);
  assert.ok(fn, "revealPanel moved");
  assert.match(
    fn[0],
    /setAnswerShown\(true\)/,
    "the ask arrives over six unturned cards again",
  );
  // PREMISE CHANGED, same measurement. This asked for card one, on the
  // reasoning that the first card is the one a visitor already read. At
  // 375x600 on the built page card one lands 514px above the top of the
  // viewport at the instant the ask arrives: turning it over reveals an answer
  // to nobody. The card that is actually on the screen then is the last one —
  // measured at top 70 / bottom 238, whole, with the ask row at 409-453 — so
  // that is the one that gets turned over. Still exactly one: flipping all six
  // answers a question nobody asked and spends the one interaction this page
  // has.
  assert.match(
    s,
    /revealAnswer=\{i === cards\.length - 1 && answerShown\}/,
    "either nothing is turned over for the visitor, or it is a card that is not on the screen when the ask arrives",
  );
  // And the visitor still outranks the page. `flipped` reads their own tap
  // first and only falls through to `revealAnswer` while they have not given
  // one, so a card they closed stays closed.
  assert.match(
    s,
    /const flipped = tapped \?\? Boolean\(revealAnswer\);/,
    "the automatic flip can now overrule a card the visitor closed",
  );
});

// ── a way to a price ──────────────────────────────────────────────────────
test("a visitor who has already decided can find out what it costs", () => {
  // PREMISE CHANGED: /upgrade came out from behind the session gate (live#5),
  // so there are two routes to a price now. This one stays as it is — the
  // fragment is on the page /try already links to and costs no navigation —
  // and the assertion below is what this test was always really about: that a
  // visitor who has decided can find out what it costs without an account.
  assert.equal(needsSession("/upgrade"), false, "/upgrade went back behind the session gate");
  const s = page();
  assert.match(s, /href="\/#pricing"/, "/try has no route to a price");
  assert.match(
    src(LANDING),
    /id="pricing"/,
    "the fragment /try points at does not exist on the landing page",
  );
  // And it is a `Link`, which is both what next/link documents for scrolling
  // to an id and what @next/next/no-html-link-for-pages requires of a link to
  // a page in this app — a plain anchor here is a lint error, and lint is a
  // gate. Worst case the hash is missed and the visitor lands on the page the
  // table is on, which is still a route to a price.
  assert.match(s, /<Link href="\/#pricing" prefetch=\{false\}/, "the price link stopped being a Link");
});

test("the price link is a footer link and not a second call to action", () => {
  // The signup under the cards is what the campaign optimises on. A pricing
  // button competing with it would be this fix costing more than it returns.
  const s = page();
  const at = s.indexOf('href="/#pricing"');
  assert.ok(at > 0);
  const footer = s.indexOf("<footer");
  assert.ok(footer > 0 && at > footer, "the price link escaped the footer");
  assert.doesNotMatch(
    s.slice(at, at + 200),
    /btn-glow|btn-ghost/,
    "the price link is dressed as a button",
  );
});

// ── the proof ─────────────────────────────────────────────────────────────
test("the honest proof renders on the page the adverts actually buy", () => {
  // The whole `growth.proof` block was written for a landing page the campaign
  // never sends anyone to. These two lines carry no number — so nothing here
  // can drift from lib/plan.ts — and both are true of shipped code: Recall
  // Mode grades a typed answer, every rating feeds the schedule, and there are
  // no reviews on this page to invent.
  const s = page();
  assert.match(s, /t\("growth\.proof\.attributionSub"\)/);
  assert.match(s, /t\("growth\.proof\.honest"\)/);
  assert.doesNotMatch(
    s,
    /growth\.proof\.honestCta/,
    '"Try it free — no account" is an invitation to the page they are standing on',
  );
});

test("the proof sits under the ask, not above it", () => {
  // It is what a visitor who scrolled past the button reads while deciding.
  // Above the button it would push the one control the campaign is paid on
  // further down a 600px screen, which is the defect next door.
  const s = page();
  const proof = s.indexOf('t("growth.proof.attributionSub")');
  const cta = s.indexOf('t("growth.try.saveCta")');
  assert.ok(proof > 0 && cta > 0, "one of the two stopped being on this page");
  assert.ok(proof > cta, "the proof was moved above the button it is meant to support");
});
