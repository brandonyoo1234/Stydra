/**
 * `/?upgraded=1` opened where nobody is signed in.
 *
 * Lemon Squeezy's confirmation button points at that address. The copied
 * checkout link exists so whoever holds the card pays on their own device, and
 * that device has no Stydra session by design — so the person who paid a
 * minute ago was shown the marketing page and "Start free", with the parameter
 * still in the address. Only app/signed-in-home.tsx read it.
 *
 * What is held here:
 *
 * - the landing page reads the arrival and says the payment arrived, with a
 *   way to sign in, in all ten languages;
 * - it says so only once the session check has ANSWERED signed out. Unknown is
 *   every signed-in buyer for the first moment of every load, and their home
 *   reads the same parameter when it mounts — a strip shown on a guess would
 *   tell a signed-in buyer to sign in and take the parameter from under them;
 * - an outage is not an answer;
 * - the parameter leaves the address when the strip goes up and not before,
 *   and nothing else in the address goes with it.
 *
 * There is no DOM in this suite. The decision is a function and is tested as
 * one; that the page uses it, and for what, is read from the source.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { PAID_RETURN_HOME, paidReturnSignedOut } from "../lib/paid-return-signed-out";
import { signInHref } from "../lib/safe-path";
import { arrivedFromCheckout, urlWithoutUpgradedParam } from "../lib/plan-refresh";
import { LOCALES } from "../lib/i18n/config";
import { getDictionary, isDictionaryLoaded, loadDictionary } from "../lib/i18n";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const LANDING = withoutComments(src("app/landing-page.tsx"));

test("the strip is for a finished checkout and an answered signed-out session, and nothing else", () => {
  assert.equal(paidReturnSignedOut(true, false, false), true, "paid, and the check answered nobody");
  assert.equal(paidReturnSignedOut(true, null, false), false, "the check has not answered: this may be the buyer, signed in");
  assert.equal(paidReturnSignedOut(true, true, false), false, "signed in: the home has its own handling");
  assert.equal(paidReturnSignedOut(true, false, true), false, "an outage is not an answer, whatever was known before it");
  assert.equal(paidReturnSignedOut(true, null, true), false, "an outage is not an answer");
  for (const loggedIn of [null, true, false]) {
    for (const outage of [true, false]) {
      assert.equal(paidReturnSignedOut(false, loggedIn, outage), false, "an ordinary visit never gets it");
    }
  }
});

test("only ?upgraded=1 is an arrival from checkout, and taking it out leaves the rest of the address", () => {
  assert.equal(arrivedFromCheckout("?upgraded=1"), true);
  assert.equal(arrivedFromCheckout("?lang=si&upgraded=1"), true);
  assert.equal(arrivedFromCheckout(""), false);
  assert.equal(arrivedFromCheckout("?upgraded=0"), false);
  assert.equal(urlWithoutUpgradedParam("https://stydra.xyz/?upgraded=1"), "/");
  assert.equal(urlWithoutUpgradedParam("https://stydra.xyz/?upgraded=1&lang=si#pricing"), "/?lang=si#pricing");
  assert.equal(urlWithoutUpgradedParam("https://stydra.xyz/?lang=si"), null);
});

test("the landing page reads the arrival once, from the address, on the client only", () => {
  assert.match(
    LANDING,
    /const \[fromCheckout\] = useState\(\(\) => typeof window !== "undefined" && arrivedFromCheckout\(window\.location\.search\)\);/,
    "app/landing-page.tsx should read `arrivedFromCheckout(window.location.search)` in a state initializer — once, " +
      "because the parameter is taken out of the address afterwards, and behind a window check because this page is prerendered",
  );
  assert.equal(
    LANDING.match(/arrivedFromCheckout\(/g)?.length,
    1,
    "one read of the arrival: a second, later one would see the address after the parameter was removed",
  );
});

test("the landing page gates the strip on the answered signed-out state, through the one function", () => {
  assert.match(
    LANDING,
    /const paidReturn = paidReturnSignedOut\(fromCheckout, loggedIn, outage\);/,
    "the strip's condition should be `paidReturnSignedOut(fromCheckout, loggedIn, outage)` — the arrival, the session " +
      "check's own answer and the outage flag, not a guess from storage and not the arrival alone",
  );
  const at = LANDING.indexOf("{paidReturn && (");
  assert.ok(at >= 0, "the strip should render under `{paidReturn && (` and under nothing wider");
  assert.equal(LANDING.match(/data-paid-return/g)?.length, 1, "one strip");
  const strip = LANDING.slice(at, LANDING.indexOf("<nav", at));
  assert.ok(strip.includes("data-paid-return"), "the strip sits above the header, inside the signed-out page");
  assert.match(strip, /role="status"/, "the strip is a status: it is news, and it arrives after the page does");
  assert.match(strip, /\{t\("home\.paidSignedOut"\)\}/, "the strip says the payment arrived, through the dictionary");
  assert.match(
    strip,
    /<Link\s+href=\{signInHref\(PAID_RETURN_HOME\)\}/,
    "the strip carries the way to sign in, and the way back to this arrival: signed in, the home reads it and waits for the plan",
  );
  assert.equal(PAID_RETURN_HOME, "/?upgraded=1");
  assert.equal(signInHref(PAID_RETURN_HOME), "/auth?redirect=%2F%3Fupgraded%3D1", "the arrival survives the trip through /auth");
  assert.equal(arrivedFromCheckout(PAID_RETURN_HOME.slice(1)), true, "and the home it lands on reads it as one");
  assert.match(strip, /<Link[^>]*className="[^"]*\bmin-h-11\b[^"]*\bmin-w-11\b/, "the sign-in link is at least 44px each way");
  assert.match(strip, /\{t\("landing\.nav\.login"\)\}/, "the link is named as the header's own log-in link is");
  assert.match(
    strip,
    /className="[^"]*\babsolute\b[^"]*\btop-0\b/,
    "the strip is laid over the header, out of the flow: it arrives after first paint and must not push the hero down",
  );
  // The signed-out page is the last return of the component; the two earlier
  // ones — the outage screen and the signed-in home — come before the strip.
  assert.ok(LANDING.indexOf("if (outage) {") < at && LANDING.indexOf("if (loggedIn && user) {") < at, "the strip belongs to the signed-out page only");
});

test("the parameter leaves the address when the strip is up, and not before", () => {
  const effect = /useEffect\(\(\) => \{\s*if \(!paidReturn\) return;[\s\S]*?\}, \[paidReturn\]\);/.exec(LANDING)?.[0];
  assert.ok(effect, "an effect keyed on `paidReturn` that does nothing until it is true");
  assert.match(effect, /urlWithoutUpgradedParam\(window\.location\.href\)/);
  assert.match(effect, /window\.history\.replaceState\(window\.history\.state, "", once\)/);
  assert.equal(
    LANDING.match(/urlWithoutUpgradedParam\(/g)?.length,
    1,
    "nothing else on this page removes the parameter: while the session check is running the visitor may be the " +
      "signed-in buyer, and app/signed-in-home.tsx reads it when it mounts",
  );
});

test("every language says the payment arrived", async () => {
  const en = getDictionary("en").home.paidSignedOut;
  assert.match(en, /^Payment received\./);
  assert.match(en, /sign in/i);
  const seen = new Set<string>();
  for (const locale of LOCALES) {
    await loadDictionary(locale);
    assert.ok(isDictionaryLoaded(locale), `${locale}: the dictionary loads`);
    const line = getDictionary(locale).home.paidSignedOut;
    assert.ok(typeof line === "string" && line.trim().length > 20, `${locale}: home.paidSignedOut is a sentence`);
    assert.doesNotMatch(line, /\{|\}/, `${locale}: no placeholders — nothing is filled in`);
    if (locale !== "en") assert.notEqual(line, en, `${locale}: translated, not the English line`);
    seen.add(line);
  }
  assert.equal(seen.size, LOCALES.length, "ten languages, ten lines");
});
