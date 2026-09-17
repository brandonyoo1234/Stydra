/**
 * The /try save box is a heading, a button and one line.
 *
 * It was seven blocks around one press: a paragraph, the button, "just an email
 * and a password" (which ignored Google), the plan note, two proof lines and
 * the demo's footnote. The line that stays names Google only where /auth will
 * show the Google button, and the rest moved behind "What's free?", still on
 * the page, so what free is gets said before the account is made.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import en from "../lib/i18n/dictionaries/en";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const DEMO = withoutComments(src("app/try/page.tsx"));

test("the one line names Google only where /auth offers it", () => {
  assert.match(DEMO, /const GOOGLE_AUTH_ENABLED = process\.env\.NEXT_PUBLIC_GOOGLE_AUTH_ENABLED === "true";/);
  assert.match(DEMO, /const inAppBrowser = useInAppBrowser\(\);/);
  assert.match(
    DEMO,
    /\{GOOGLE_AUTH_ENABLED && !inAppBrowser\s*\?\s*t\("growth\.try\.saveReassure"\)\s*:\s*t\("growth\.try\.saveReassureEmail"\)\s*\}/,
  );
  assert.match(en.growth.try.saveReassure, /Google/);
  assert.doesNotMatch(en.growth.try.saveReassureEmail, /Google|password/i);
});

test("everything else a stranger might read sits behind \"What's free?\"", () => {
  const open = DEMO.indexOf("<details");
  assert.ok(open > DEMO.indexOf('t("growth.try.saveCta")'), "the disclosure is not under the button");
  const close = DEMO.indexOf("</details>", open);
  const folded = DEMO.slice(open, close);
  const summary = folded.indexOf('t("growth.try.whatsFree")');
  assert.ok(summary > 0 && summary < folded.indexOf("</summary>"), "the disclosure is not labelled");
  for (const key of [
    "growth.try.saveBody",
    "growth.try.planNote",
    "growth.proof.attributionSub",
    "growth.proof.honest",
    "growth.try.footnote",
  ]) {
    const at = DEMO.indexOf(`t("${key}"`);
    assert.ok(at > open && at < close, `${key} is laid out in the open again`);
  }
});
