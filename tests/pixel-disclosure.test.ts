/**
 * The privacy notice, held to what the pixel actually sends.
 *
 * A disclosure is the one document in this repo that is falsified by a change
 * somewhere else. Adding a match key to `lib/pixel-boot.ts` or `lib/capi.ts` is
 * a two-line commit that costs nothing and passes every other gate, and the
 * sentence on /privacy listing what Meta receives is silently wrong from that
 * moment on — wrong in the direction where somebody read it, believed it, and
 * was told less than the truth.
 *
 * So the sentence is pinned to the code rather than to a reviewer's memory:
 * each identifier the two transports can attach has to appear in the notice,
 * and each promise the notice makes about what is never sent has to be one the
 * code structurally keeps. GDPR-POSTURE.md is the document that says which
 * legal posture this is disclosed under; it is checked for existing and for
 * still forcing the choice, because a posture memo with the decision quietly
 * removed reads as a decision made.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PIXEL_PAGE_VIEW_PATHS, pixelMaySee } from "../lib/pixel-boot";

const ROOT = join(import.meta.dirname, "..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

const NOTICE = read("app/privacy/page.tsx");
const PIXEL = read("lib/pixel-boot.ts");
const CAPI = read("lib/capi.ts") + read("lib/purchase.ts");
const EVENTS = read("app/api/events/route.ts");

test("the notice names the party the reports go to", () => {
  assert.match(NOTICE, /Meta Platforms/, "the notice does not name Meta");
  assert.match(NOTICE, /Meta pixel/, "the notice does not name the tool");
  // Both transports, because a reader who blocks scripts would otherwise take
  // the browser half for the whole of it.
  assert.match(NOTICE, /our servers may send Meta/i, "the server-side copy is undisclosed");
});

test("every identifier the code attaches is one the notice lists", () => {
  // Left side: the value as the code names it. Right side: what the sentence
  // has to say for a reader to know it is being sent. A key added to either
  // transport without a word here fails, which is the point.
  const keys: [string, RegExp, RegExp][] = [
    ["the _fbp cookie", /out\.fbp = identity\.fbp/, /_fbp/],
    ["the _fbc cookie", /out\.fbc = fbc/, /_fbc/],
    ["the IP address", /out\.client_ip_address = identity\.ip/, /IP address/i],
    ["the user agent", /out\.client_user_agent = identity\.userAgent/, /user agent/i],
    ["the hashed email", /matching\.em = em/, /SHA-256 hash of your email/i],
    ["the account id", /matching\.external_id = external/, /account identifier/i],
    // The anonymous browser id (`stydra_anon`) became a second `external_id`
    // in lib/capi.ts, because the campaign optimises on the Lead and a Lead is
    // anonymous by construction — so `userId` was null on the only event that
    // mattered. It is a match key in its own right: it is what joins that Lead
    // to the sign-up and the Purchase out of the same browser weeks later, and
    // the notice has to name it rather than let "your account identifier"
    // stand for it.
    ["the browser id", /hashId\(identity\.anonId\)/, /hash of the random identifier in the stydra_anon cookie/i],
    ["the hashed name", /out\.fn = \[fn\]/, /hash of the name you gave at checkout/i],
    ["the stored click id", /fbclid: click\.fbclid/, /click identifier from the advert/i],
  ];
  const undisclosed: string[] = [];
  for (const [what, inCode, inNotice] of keys) {
    const sent = inCode.test(PIXEL) || inCode.test(CAPI);
    if (!sent) {
      // The code stopped sending it. That is fine, and it is not this test's
      // business — but a pattern that matches nothing would let the notice
      // drop the sentence too, so say so rather than passing quietly.
      undisclosed.push(`${what}: nothing in the code matches ${inCode} any more`);
      continue;
    }
    if (!inNotice.test(NOTICE)) undisclosed.push(`${what}: sent, and not in the notice`);
  }
  assert.deepEqual(undisclosed, []);
});

test("re-issuing Meta's cookies from the server is disclosed", () => {
  const reissues = /res\.cookies\.set\(name, value/.test(EVENTS);
  assert.ok(reissues, "the events route no longer re-issues the cookies — drop this test with the sentence");
  assert.match(NOTICE, /re-issue the two Meta cookies/i, "the server sets cookies the notice does not mention");
});

test("the promise about pack pages is one the code keeps", () => {
  assert.match(
    NOTICE,
    /never sent from a page whose address identifies one of your packs/i,
    "the notice stopped making the promise",
  );
  // Kept by construction in two places: a pack path is not on the PageView
  // allowlist, and `pixelMaySee` refuses any path that would have to be
  // redacted before it could be written down at all.
  const packish = PIXEL_PAGE_VIEW_PATHS.filter((p) => p.startsWith("/pack"));
  assert.deepEqual(packish, [], "a pack route is on the PageView allowlist");
  assert.equal(pixelMaySee("/pack/8f2b1c34-5d6e-47a8-9b0c-1d2e3f4a5b6c"), false);
  assert.equal(pixelMaySee("/try"), true, "the rule refuses everything — check the fixture");
});

test("the notice says what is never in a report, and says it about study material", () => {
  for (const word of ["notes", "uploads", "study packs", "flashcards", "quiz answers"]) {
    assert.ok(
      NOTICE.includes(word),
      `the notice no longer says ${word} are never in a report`,
    );
  }
});

test("the posture memo still makes the owner choose", () => {
  const memo = read("GDPR-POSTURE.md");
  // The two ways of closing the organic-EU gap, and the line that records
  // which was taken. A memo that keeps only the recommendation reads as a
  // decision somebody made; these are what keep it a question.
  assert.match(memo, /^- \*\*A1 — /m, "the default-deny option is gone");
  assert.match(memo, /^- \*\*A2 — /m, "the accept-knowingly option is gone");
  assert.match(memo, /Date decided:/, "the decision line is gone");
});
