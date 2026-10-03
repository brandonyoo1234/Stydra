/**
 * The streak milestone dialog offers a Share.
 *
 * "7-day streak!" is the proudest moment the app has for its most engaged
 * students, and it used to end on one button that only closed it — while a
 * quiz result, the /try demo and a pack all ask for a share. A share from here
 * is a classmate's link to /try, so it is checked two ways: the link by what
 * the funnel's own parser keeps of it, and the dialog by its wiring, since
 * there is no DOM in this suite.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { isShareCancel, streakShareUrl } from "../lib/streak-share";
import { parseAttribution } from "../lib/attribution";
import { needsSession } from "../lib/protected-routes";
import { DEFAULT_LOCALE, LOCALES, localeFromSearch } from "../lib/i18n/config";
import type { Dictionary } from "../lib/i18n/dictionaries/en";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const PAGE = withoutComments(src("app/dashboard/page.tsx"));

/** MilestoneModal's own source, from its signature to the next top-level declaration. */
function modal(): string {
  const start = PAGE.indexOf("function MilestoneModal(");
  assert.ok(start !== -1, "MilestoneModal is gone from app/dashboard/page.tsx");
  const rest = PAGE.slice(start + 1);
  const end = rest.search(/\n(?:function |const |type |export )/);
  return PAGE.slice(start, end === -1 ? undefined : start + 1 + end);
}

test("the link lands on /try with the two tags that count it as a streak share", () => {
  const url = new URL(streakShareUrl("https://stydra.xyz", DEFAULT_LOCALE));
  assert.equal(url.origin, "https://stydra.xyz");
  assert.equal(url.pathname, "/try");
  assert.equal(needsSession(url.pathname), false, "a shared link to a sign-in wall is a dead end");
  // Every parameter, so a username or a `ref` added later fails by being there.
  assert.deepEqual([...url.searchParams.keys()], ["utm_source", "utm_medium"]);

  const now = "2026-10-03T00:00:00.000Z";
  assert.deepEqual(parseAttribution(url.search, url.pathname, now), {
    utm_source: "streak",
    utm_medium: "share",
    landing_path: "/try",
    first_seen: now,
  });
});

test("outside English the link carries the sharer's language, and only then", () => {
  for (const locale of LOCALES) {
    const url = new URL(streakShareUrl("https://stydra.xyz", locale));
    assert.equal(url.searchParams.get("utm_source"), "streak", locale);
    assert.equal(url.searchParams.get("utm_medium"), "share", locale);
    if (locale === DEFAULT_LOCALE) {
      assert.equal(url.searchParams.has("lang"), false, "English needs no ?lang=");
    } else {
      assert.equal(localeFromSearch(url.search), locale, `${locale}: /try opens in another language`);
    }
  }
});

test("a closed share sheet is a cancel, and nothing else is", () => {
  assert.equal(isShareCancel(new DOMException("closed", "AbortError")), true);
  // A sheet that could not open (no user activation, a blocked type) is a
  // failure, and the clipboard is what is left.
  assert.equal(isShareCancel(new DOMException("no", "NotAllowedError")), false);
  assert.equal(isShareCancel(new DOMException("bad", "DataError")), false);
  assert.equal(isShareCancel(new Error("AbortError")), false);
  assert.equal(isShareCancel(undefined), false);
});

test("every language has the message, with the day count in it", async () => {
  for (const locale of LOCALES) {
    const dict = (await import(`../lib/i18n/dictionaries/${locale}`)).default as Dictionary;
    const text = dict.dashboard.milestoneShareText;
    assert.ok(text.includes("{count}"), `${locale}: the share says nothing about the streak`);
    assert.ok(text.includes("Stydra"), `${locale}: the share doesn't name the app it is about`);
  }
});

test("the milestone dialog has a Share that shares like every other share", () => {
  const m = modal();
  // A second button, and not the one that closes the dialog.
  assert.match(m, /onClick=\{\(\) => void share\(\)\}/, "the dialog has no Share button");
  assert.match(m, /<button onClick=\{onClose\}/, "the CTA no longer closes the dialog");
  // A thumb-sized target.
  assert.match(m, /className="[^"]*\bmin-h-11\b[^"]*"[^>]*>\s*<Icon name="share"/);

  const body = m.slice(m.indexOf("async function share()"));
  const fn = body.slice(0, body.indexOf("\n  }\n") + 4);
  assert.match(fn, /t\("dashboard\.milestoneShareText", \{ count: days \}\)/);
  assert.match(fn, /streakShareUrl\(window\.location\.origin, locale\)/);
  assert.match(fn, /navigator\.share\(\{ title: "Stydra", text, url \}\)/);
  // Nothing awaited before the sheet: a fetch first would spend the tap's
  // user activation and the sheet would refuse to open.
  const sheet = fn.indexOf("await navigator.share(");
  assert.ok(sheet !== -1, "the share sheet is not awaited");
  assert.equal(fn.slice(0, sheet).includes("await"), false,
    "something is awaited before the share sheet opens");

  // A cancelled sheet is an answer, not a reason to copy.
  const abort = fn.search(/if \(isShareCancel\(e\)\) return;/);
  const copy = fn.search(/copyText\(`\$\{text\}\\n\\n\$\{url\}`\)/);
  assert.ok(abort !== -1, "cancelling the share sheet falls through to the clipboard");
  assert.ok(copy !== -1 && abort < copy, "no clipboard fallback after a refused share");
  assert.match(fn, /reportCopy\(copyTimer, setCopied, ok \? "ok" : "failed"\)/);
  // Sharing is not dismissing.
  assert.equal(/onClose\(/.test(fn), false, "sharing closes the dialog");
});
