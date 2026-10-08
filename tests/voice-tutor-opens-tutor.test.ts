/**
 * "Open the text AI tutor" opens the text AI tutor.
 *
 * /voice-tutor in a browser with no speech recognition (Instagram's, TikTok's
 * and Facebook's webviews on iOS, Firefox) says so, then says the typed tutor
 * works here and offers to open it. Until w48 that offer was a link to Home.
 * Home does not open the tutor: on a phone the typed tutor is a sheet that
 * comes up on the window event `open-ai-tutor` and on nothing else, so the
 * press ended on Home with the sheet shut and the one row that dispatches the
 * event two screens down the page. The shell that listens is mounted on this
 * screen too, which is the whole fix: the control dispatches the event itself.
 *
 * And the Korean paywall headline. `{feature}은(는)` is a template printed as
 * copy: the particle depends on the last consonant of a feature name the
 * sentence is handed at run time, so both spellings were shown, parentheses and
 * all, on the line that sells the plan.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import ko from "../lib/i18n/dictionaries/ko";
import en from "../lib/i18n/dictionaries/en";
import { ownsScreen } from "../lib/owns-screen";
import { src, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";

const PAGE = withoutComments(src("app/voice-tutor/page.tsx"));
const SHELL = withoutComments(src("app/loading-wrapper.tsx"));
const LABEL = 't("voiceTutor.openTextTutor")';

/** The opening tag of the element the label sits in. */
function controlTag(): string {
  const at = PAGE.indexOf(LABEL);
  assert.notEqual(at, -1, "the no-speech panel still offers the text tutor");
  assert.equal(PAGE.indexOf(LABEL, at + 1), -1, "the label is drawn once, so there is one control to hold");
  const open = PAGE.lastIndexOf("<", at);
  return tag(PAGE, open);
}

test("the offer is a button that opens the tutor in place, not a link to Home", () => {
  const control = controlTag();
  assert.match(control, /^<button\b/, `the control is a <button>, got: ${control.slice(0, 40)}`);
  assert.match(control, /\btype="button"/);
  assert.doesNotMatch(control, /\bhref=/, "it no longer navigates anywhere");
  assert.match(
    control,
    /onClick=\{\(\) => window\.dispatchEvent\(new CustomEvent\("open-ai-tutor"\)\)\}/,
    "a press dispatches the event the shell opens the sheet on",
  );
});

test("the button still reads as the link the sentence ends on, with its hit box", () => {
  const cls = /className="([^"]*)"/.exec(controlTag())?.[1].split(/\s+/) ?? [];
  for (const needed of ["relative", "tap", "underline", "font-medium", "bg-transparent", "p-0"]) {
    assert.ok(cls.includes(needed), `className carries ${needed}`);
  }
});

test("the shell that hears the event is on this screen and opens the sheet", () => {
  assert.equal(ownsScreen("/voice-tutor"), false, "the tutor chrome is mounted on /voice-tutor");
  const listen = SHELL.indexOf('window.addEventListener("open-ai-tutor", handleOpen)');
  assert.notEqual(listen, -1, "app/loading-wrapper.tsx listens for the same event name");
  const handler = SHELL.lastIndexOf("const handleOpen = () => {", listen);
  assert.notEqual(handler, -1);
  const body = SHELL.slice(handler, listen);
  assert.match(body, /setMobileSheetOpen\(true\)/, "which opens the phone sheet");
  assert.match(body, /setCollapsed\(false\)/, "and expands a collapsed rail on a wide window");
});

test("the Korean paywall headline has no particle that depends on the feature's name", () => {
  const line = ko.upgradeWall.isFeature;
  assert.ok(line.includes("{feature}") && line.includes("{plan}"), "both placeholders are kept");
  for (const pair of ["은(는)", "이(가)", "을(를)", "(으)로", "와(과)", "(이)"]) {
    assert.ok(!line.includes(pair), `no "${pair}" in: ${line}`);
  }
  assert.doesNotMatch(line, /[()]/, "no parenthesised alternative of any kind");
  // Every caller of the key: components/UpgradeWall.tsx, handed these two names.
  const walls: [string, string][] = [[ko.deepdive.wallFeature, "Pro"], [ko.podcast.wallFeature, "Max"]];
  for (const [feature, plan] of walls) {
    const shown = line.replace("{feature}", feature).replace("{plan}", plan);
    assert.ok(shown.includes(feature) && shown.includes(`${plan} 전용 기능`), shown);
    // Nothing follows the feature name, so no particle has to agree with it.
    assert.ok(shown.endsWith(feature), `the feature name ends the line: ${shown}`);
  }
  assert.ok(en.upgradeWall.isFeature.includes("{feature}"), "en is still the source of the key");
});
