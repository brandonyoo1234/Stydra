/**
 * Whether the advert that paid for a visit survives the click it paid for.
 *
 * The ads land on `/try?lang=en&utm_source=meta&utm_campaign=…`, with Meta's
 * own `fbclid` appended. The account is made one navigation later on /auth. In
 * between, `signupPath()` builds `/auth?mode=signup&redirect=…` and nothing
 * else — so the campaign crossed that hop in exactly one place: a localStorage
 * key.
 *
 * lib/attribution.ts's own docblock names the problem with that: "Storage is
 * refused outright inside a partitioned webview — which is where a large share
 * of this app's paid traffic arrives". When it is refused, `firstTouch()` on
 * /auth reads nothing, parses /auth's own untagged URL, correctly returns null,
 * and the sign-up writes `{ language }` alone. `signup_utm_campaign` lands
 * null, and `select plan, signup_utm_campaign from profiles` — which that file
 * calls "the whole report" — cannot tell the campaign from organic traffic.
 *
 * The page it happens on already knows. `savePendingPack` writes and reads back
 * to find out whether the jar is alive, which is what `carryBlocked` is; the
 * branch that fires on a proven-dead jar still handed attribution off through
 * that same jar. So the links carry it in the URL, where nothing can refuse it.
 *
 * Two halves are held here, because either alone passes while the pair is
 * broken: that the carrying works, and that the links actually use it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_VALUE_CHARS, campaignQuery, withCampaign } from "../lib/attribution";
import { block, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const DEMO = withoutComments(src("app/try/page.tsx"));

test("an untagged visit carries nothing, exactly as it stores nothing", () => {
  // Same rule as parseAttribution's, and for the same reason: a link decorated
  // on an organic visit is noise in the column that decides a campaign's life.
  assert.equal(campaignQuery(""), "");
  assert.equal(campaignQuery("?draft=try&carry=lost"), "");
  assert.equal(withCampaign("/auth?mode=signup", "?carry=lost"), "/auth?mode=signup");
});

test("the six parameters an advert sets are the six that travel", () => {
  const search = "?utm_source=meta&utm_medium=paid&utm_campaign=b1&utm_content=ad3" +
    "&utm_term=flashcards&fbclid=ABC123&draft=try";
  const carried = new URLSearchParams(campaignQuery(search));
  assert.equal(carried.get("utm_source"), "meta");
  assert.equal(carried.get("utm_campaign"), "b1");
  assert.equal(carried.get("fbclid"), "ABC123");
  // Not everything on the URL. `draft` is /upload's own instruction and means
  // nothing to /auth; a carry that took the whole query string would be a
  // different bug wearing this one's clothes.
  assert.equal(carried.get("draft"), null);
  assert.equal([...carried.keys()].length, 6);
});

test("a value too long for the column it lands in is cut before it gets there", () => {
  // The same ceiling parseAttribution applies, applied on the way out too —
  // these land in `text` columns on the table every signed-in read touches.
  const long = "x".repeat(MAX_VALUE_CHARS + 50);
  const carried = new URLSearchParams(campaignQuery(`?fbclid=${long}`));
  assert.equal(carried.get("fbclid")?.length, MAX_VALUE_CHARS);
});

test("the link's own parameters win over anything arriving from outside", () => {
  // `mode=signup` is what /auth reads to pick its heading, and `redirect` is
  // where the pack is waiting. A visit that arrives carrying either — appended
  // by a redirect, or typed — must not be able to repoint the button.
  const out = withCampaign(
    "/auth?mode=signup&redirect=%2Fclaim",
    "?fbclid=ABC&mode=login&redirect=%2Fevil",
  );
  const url = new URL(out, "https://stydra.xyz");
  assert.equal(url.searchParams.get("mode"), "signup");
  assert.equal(url.searchParams.get("redirect"), "/claim");
  // The campaign still rides along. Only the two the link sets itself are
  // defended, and they are defended by being written last.
  assert.equal(url.searchParams.get("fbclid"), "ABC");
});

test("what comes back is still a relative link", () => {
  // These are Link hrefs. An absolute one would send the visitor to the
  // canonical origin from whatever preview or locale host they are reading on.
  const out = withCampaign("/auth?mode=signup", "?fbclid=ABC123");
  assert.ok(out.startsWith("/auth?"), out);
  assert.match(out, /fbclid=ABC123/);
});

test("a href this has never seen before does not become a thrown error", () => {
  // A lost campaign is a gap in a report. A signup button that throws while
  // rendering its own href is a lost customer, so this is never the reason one
  // stops working. `new URL` with a base resolves almost anything rather than
  // throwing, so the guarantee worth asserting is the one callers rely on:
  // whatever goes in, something relative comes out and nothing is raised.
  for (const odd of ["://nonsense", "", "?only=query", "#hash", "/auth#top"]) {
    const out = withCampaign(odd, "?fbclid=ABC");
    assert.equal(typeof out, "string", odd);
    assert.doesNotMatch(out, /^https?:/, `${odd} came back absolute`);
  }
  assert.match(withCampaign("/auth#top", "?fbclid=ABC"), /^\/auth\?fbclid=ABC#top$/);
});

/**
 * Every `href={…}` on /try, as the expression inside the braces.
 *
 * Read as balanced braces rather than by regex: two of these hold a nested
 * ternary, and `/href=\{[^}]*\}/` stops at the first `}` it meets inside one.
 */
function hrefs(): string[] {
  const out: string[] = [];
  for (const m of DEMO.matchAll(/href=\{/g)) {
    out.push(block(DEMO, m.index + "href=".length));
  }
  return out;
}

test("every link out of the demo into /auth carries the advert with it", () => {
  // The names the page writes down for its /auth destinations, read off the
  // page rather than listed here — a fourth one added tomorrow is covered.
  const named = [...DEMO.matchAll(/const (\w+) = signupPath\(/g)].map((m) => m[1]);
  assert.ok(named.length >= 3, `expected /try's signup constants, saw ${named.join(", ")}`);

  const goesToAuth = new RegExp(`\\b(?:signupPath|loginPath|${named.join("|")})\\b`);
  const found = hrefs().filter((h) => goesToAuth.test(h));
  assert.ok(found.length >= 5, `expected /try's /auth links, saw ${found.length}`);

  for (const href of found) {
    assert.match(
      href,
      /\bcarry\(/,
      `this link leaves /try for /auth without the campaign on it: ${href.replace(/\s+/g, " ")}`,
    );
  }
});

test("the carry is a hook the page calls, not a read during render", () => {
  // /try is prerendered. A href read straight off window.location during
  // render is a hydration mismatch on every signup link on the page, which
  // React answers by discarding the tree and rebuilding it client-side. The
  // hook exists to make the first client render agree with the prerender.
  assert.match(DEMO, /const carry = useCampaignCarry\(\);/);
  const hook = withoutComments(src("lib/use-campaign-carry.ts"));
  assert.match(hook, /useSyncExternalStore\(/, "the boundary between server and client answer is gone");
  assert.doesNotMatch(hook, /useEffect/, "it went back to synchronising state it only needs to read");
});
