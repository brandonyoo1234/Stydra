/**
 * Settings' notifications panel, read inside Instagram's browser.
 *
 * The push row answers with a sentence whenever the browser can't be asked,
 * and on an iPhone Instagram's browser reports what Safari does before the app
 * is on the home screen, "ios-install-first". So a student inside Instagram was
 * told "Tap Share, then 'Add to Home Screen'" — a Share menu Instagram's
 * browser doesn't have, for an install it can't do. SessionNextSteps stopped
 * saying that inside an app's browser in 1602e85; this row was still saying it.
 * Android's webview reports "unsupported", which is true of the webview and
 * says nothing about the Chrome one tap away.
 *
 * The same row put a 192px sentence beside its label, which left "Notifications
 * on this device" an 84px column at 320 wide, and the email switch above it
 * drew 46×28 with nothing grown around it.
 *
 * The rules: inside an app's browser the answer is "Needs Safari or Chrome",
 * ahead of every other; the return strip sits under the row as the way there;
 * a sentence answer stacks under the label instead of beside it; and the
 * switch answers a 44px tap.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { closeParen, guardsAt, src, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { tapRegion } from "./tap-area";
import { LOCALES } from "../lib/i18n/config";

const PAGE = withoutComments(src("app/settings/page.tsx"));
const PANEL = PAGE.slice(PAGE.indexOf("{pushState !== null && ("));

type Dict = Record<string, Record<string, unknown>>;
const load = async (locale: string): Promise<Dict> =>
  (await import(`../lib/i18n/dictionaries/${locale}.ts`)).default as Dict;
const say = (d: Dict, key: string) => {
  const [ns, name] = key.split(".");
  return String(d[ns]?.[name] ?? "");
};

/**
 * The sentence-answer ladder as the function it is: which key a browser in a
 * given state, inside an app or not, is shown. Evaluated rather than matched,
 * so reordering the arms is a change in what the student reads, not in text.
 */
function ladder(): (inApp: boolean, pushState: string) => string {
  const at = PANEL.indexOf('"pwa.iosHint"');
  assert.ok(at >= 0, "the push row no longer answers an iPhone at all");
  const open = PANEL.lastIndexOf("{t(", at) + 2;
  const args = PANEL.slice(open + 1, closeParen(PANEL, open) - 1).trim().replace(/,$/, "");
  assert.doesNotMatch(args, /[;{}]|=>/, `the ladder is no longer a plain expression: ${args}`);
  return new Function("inApp", "pushState", `return (${args});`) as (inApp: boolean, pushState: string) => string;
}

const REFUSALS = ["denied", "ios-install-first", "unsupported"];

test("inside an app's browser the answer is another browser, whatever this one reports", async () => {
  // Where `inApp` comes from: the one hook every other webview line uses.
  assert.match(PAGE, /import \{ useInAppBrowser \} from "@\/lib\/use-in-app-browser";/);
  assert.match(PAGE, /const inApp = useInAppBrowser\(\);/);

  const pick = ladder();
  const inside = new Set(REFUSALS.map((s) => pick(true, s)));
  assert.equal(inside.size, 1, `an app's browser gets ${inside.size} different answers: ${[...inside].join(", ")}`);
  const [key] = inside;
  assert.equal(key, "pack.tutorNeedsBrowser", "an app's browser is told something other than the browser it needs");

  for (const locale of LOCALES) {
    const d = await load(locale);
    const line = say(d, key);
    // Brand names stay in Latin script in every dictionary, so the two words
    // are checkable across all ten.
    assert.match(line, /Safari/, `${locale}: the in-app answer doesn't name Safari: ${line}`);
    assert.match(line, /Chrome/, `${locale}: the in-app answer doesn't name Chrome: ${line}`);
    assert.notEqual(line, say(d, "pwa.iosHint"), `${locale}: the in-app answer is the install line again`);
  }
});

test("outside an app's browser every refusal still says its own thing", () => {
  const pick = ladder();
  assert.equal(pick(false, "denied"), "pwa.remindBlocked");
  assert.equal(pick(false, "ios-install-first"), "pwa.iosHint", "Safari on an iPhone lost the install line");
  assert.equal(pick(false, "unsupported"), "settings.pushUnsupported");
});

test("the return strip sits under the push row, drawn whenever the row is", () => {
  assert.match(PAGE, /import \{ BrowserHint \} from "@\/components\/BrowserHint";/);
  const at = PANEL.indexOf("<BrowserHint");
  assert.ok(at >= 0, "the panel names another browser and gives no way to get there");
  assert.equal(PAGE.split("<BrowserHint").length, 2, "settings draws the way back more than once");
  const hint = tag(PANEL, at);
  assert.match(hint, /\bvariant="return"/, "the strip for somebody with an account is the one this page needs");
  assert.match(hint, /\scompact(?:=\{true\})?(?=\s|\/?>)/, `the whole panel, inside a settings row: ${hint}`);
  assert.match(hint, /\bembedded\b/, "a panel drawn inside the notifications panel");
  // Under the answer, not above the label it answers.
  assert.ok(PANEL.indexOf('"pwa.iosHint"') < at, "the way there sits above the sentence that sends them");
  // Only the row's own condition around it: it draws nothing outside an app's
  // browser by itself.
  const guards = guardsAt(PAGE, PAGE.indexOf("{pushState !== null && (") + at);
  assert.equal(guards.length, 1, `the strip is behind ${guards.length} conditions: ${guards.join(" | ")}`);
  assert.ok(guards[0].startsWith("pushState !== null"), `the strip is behind something else: ${guards[0]}`);
});

test("a sentence answer stacks under the label; a control stays beside it", () => {
  assert.match(PAGE, /const pushAnswers = pushState !== "on" && pushState !== "ready";/);
  const row = tag(PANEL, PANEL.indexOf("<div"));
  const cls = /className=\{`([^`]*)`\}/.exec(row)?.[1];
  assert.ok(cls, `the push row's classes are no longer a template: ${row}`);
  const arms = /\$\{pushAnswers \? "([^"]*)" : "([^"]*)"\}/.exec(cls);
  assert.ok(arms, `the row doesn't choose its shape by the answer: ${cls}`);
  const [, stacked, beside] = arms;
  assert.match(stacked, /\bflex-col\b/, "a sentence answer is drawn beside the label again");
  assert.match(beside, /\bjustify-between\b/, "the button and the tick lost their place beside the label");
  // The answer takes the width it is given now; what made it a narrow
  // right-hand column cannot come back.
  const answer = tag(PANEL, PANEL.lastIndexOf("<p", PANEL.indexOf('"pwa.iosHint"')));
  for (const cls of ["shrink-0", "text-right", "max-w-[12rem]"]) {
    assert.ok(!answer.includes(cls), `the stacked answer is still a column: ${cls}`);
  }
});

test("the email switch answers a 44px tap without moving", () => {
  const at = PAGE.indexOf('role="switch"');
  const open = PAGE.lastIndexOf("<button", at);
  const button = tag(PAGE, open);
  const cls = /className="([^"]*)"/.exec(button)?.[1] ?? "";
  // The box it draws, which the region grows from.
  assert.match(button, /width: 46,/, "the switch changed width");
  assert.match(button, /height: 28,/, "the switch changed height");
  const region = tapRegion(cls, 28, 46);
  assert.ok(region.h >= 44, `the switch answers ${region.h}px high`);
  assert.ok(region.w >= 44, `the switch answers ${region.w}px wide`);
  // Grown, not padded: padding or a min-height would move the knob and the row.
  assert.doesNotMatch(cls, /(?:^|\s)(?:p[xytblr]?-|min-h-|h-)/, `the switch grew its box instead: ${cls}`);
});
