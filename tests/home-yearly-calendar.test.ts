/**
 * Two things the signed-in home offered worse than the screens beside it.
 *
 * The year: every other place the app sells Pro draws components/YearlyAlt.tsx
 * under its button, and the home's plan banner — the one upgrade button a free
 * student sees every day — sold the month alone.
 *
 * The calendar: on the days nothing is due the home names the next review day
 * and offers to put it in a calendar. components/SessionNextSteps.tsx gives
 * Safari on an iPhone the calendar file, which opens the phone's own sheet;
 * the home sent the same phone to a Google sign-in.
 *
 * Read off the source, the way tests/calendar-link.test.ts reads the summary
 * block: the home is a client screen with no server render to ask.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { calendarFileHref, offersCalendarFile } from "../lib/calendar-link";
import { closeParen, guardsAt, src, tag, tagEnd } from "./source-scan";
import { withoutComments } from "./strip-comments";

const HOME = withoutComments(src("app/signed-in-home.tsx"));

const SAFARI_IOS =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
const INSTAGRAM_IOS =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 340.0.0.22.109";
const CHROME_ANDROID =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36";

const squash = (s: string) => s.replace(/\s+/g, " ").trim();

// ── the year under the plan banner ────────────────────────────────────

test("the plan banner offers the year once, under its own Pro button", () => {
  assert.match(HOME, /import \{ YearlyAlt \} from "@\/components\/YearlyAlt";/, "the home does not import YearlyAlt");
  const at = HOME.indexOf("<YearlyAlt");
  assert.ok(at >= 0, "the home sells the month and never mentions the year");
  assert.equal(HOME.indexOf("<YearlyAlt", at + 1), -1, "the home draws the year more than once");

  const open = squash(HOME.slice(at, tagEnd(HOME, at) + 1));
  assert.match(open, /\/>$/, `YearlyAlt wraps something, so the banner changes shape with no year: ${open}`);
  // The same account the banner's own button checks out.
  assert.match(open, /surface=\{SURFACE\}/, open);
  assert.match(open, /userId=\{userId\}/, open);
  assert.match(open, /email=\{userEmail\}/, open);
  // A line of text is 20px tall: `.tap` is what makes it a thumb's target.
  assert.match(open, /className="[^"]*\brelative\b[^"]*\btap\b/, `the yearly link has no tap region: ${open}`);

  // In the banner, after its button and before the trust block.
  const banner = HOME.indexOf('t("home.planBannerTitle")');
  const button = HOME.indexOf('t("common.upgradeProFirst"', banner);
  const trust = HOME.indexOf("<CheckoutTrust", banner);
  assert.ok(banner >= 0 && button > banner && trust > button, "the plan banner is not shaped as this test reads it");
  assert.ok(at > button && at < trust, "the year is not under the plan banner's button");
  const heads = guardsAt(HOME, at).map(squash);
  assert.ok(heads.some((h) => h.startsWith('plan === "free" && (') || h.startsWith('plan === "free" && !pending && (') || h.startsWith('plan === "free" && !pending && clear && (')), `the year is offered to a paying plan: ${heads.join(" | ")}`);
});

test("with no yearly variant the trust block keeps the margin it had", () => {
  const trust = HOME.indexOf("<CheckoutTrust", HOME.indexOf('t("home.planBannerTitle")'));
  const open = squash(HOME.slice(trust, tagEnd(HOME, trust) + 1));
  assert.match(open, /className=\{YEARLY_AVAILABLE \? "mt-4" : "mt-1"\}/, open);
});

// ── the calendar file on the next-review row ──────────────────────────

/** The home's own question, lifted out and run: the initializer of `appleFile`. */
function appleFileFor(userAgent: string, standalone = false): boolean {
  const from = HOME.indexOf("const [appleFile] = useState(");
  assert.ok(from >= 0, "the home no longer decides the link in a lazy initializer, so the row can change after paint");
  const open = from + "const [appleFile] = useState".length;
  const init = HOME.slice(open + 1, closeParen(HOME, open) - 1)
    .replace(" as unknown as { standalone?: boolean }", "")
    .replace(/,\s*$/, "");
  return new Function("navigator", "window", "offersCalendarFile", `return (${init})();`)(
    { userAgent, standalone },
    { matchMedia: () => ({ matches: false }) },
    offersCalendarFile,
  ) as boolean;
}

test("the home decides the link before first paint, from the browser it is in", () => {
  assert.equal(appleFileFor(SAFARI_IOS), true, "Safari on an iPhone is still sent to a Google sign-in");
  assert.equal(appleFileFor(SAFARI_IOS, true), false, "the installed app has no browser to hand a file to");
  assert.equal(appleFileFor(INSTAGRAM_IOS), false);
  assert.equal(appleFileFor(CHROME_ANDROID), false, "Android is offered a file it cannot open");
});

test("the file is for the day the home names, and opens the daily review", () => {
  assert.match(
    HOME,
    /const comeBackFile = comeBack && appleFile\s*\? calendarFileHref\(\{ day: comeBack\.day, path: "\/review", locale \}\)\s*: null;/,
    "the file is not for the day the row names, or does not open the daily review",
  );
  // And that call builds a link to this site's own route.
  const href = calendarFileHref({ day: "2026-10-04", path: "/review", locale: "en" }, new Date(2026, 9, 2, 10, 0));
  assert.ok(href?.startsWith("/api/calendar?"), `not the calendar route: ${href}`);
});

test("on the phones that get the file it replaces the Google link, never both", () => {
  const label = HOME.indexOf('t("pack.addReviewToAppleCalendar")');
  assert.ok(label >= 0, "the home never offers the file");
  const file = guardsAt(HOME, label).map(squash);
  assert.ok(file.some((h) => h.startsWith("comeBackFile && (")), `the file's link is drawn without a file: ${file.join(" | ")}`);
  const google = guardsAt(HOME, HOME.indexOf('t("pack.addReviewToCalendar")')).map(squash);
  assert.ok(google.some((h) => h.startsWith("comeBackCalendar && !comeBackFile && !inApp && (")),
    `both links are drawn at once, or an app's browser is sent to Google again: ${google.join(" | ")}`);
});

test("the file's link is a 44px target that opens in this tab", () => {
  const anchor = tag(HOME, HOME.lastIndexOf("<a ", HOME.indexOf('t("pack.addReviewToAppleCalendar")')));
  assert.match(anchor, /href=\{comeBackFile\}/);
  assert.match(anchor, /\bmin-h-11\b/, "the one reminder this phone can set is a 20px line for a thumb");
  assert.doesNotMatch(anchor, /target=/, "the file opens a blank tab instead of the phone's sheet");
});
