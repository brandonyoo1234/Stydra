/**
 * The visitor who signs up for a pack and arrives without one still gets an
 * account that works, and is told why the form in front of them is empty.
 *
 * /claim is reached as /auth?redirect=/claim, and `signupDestination` in
 * lib/safe-path.ts lets that one destination skip onboarding — every other
 * `?redirect=` is handed to onboarding as `?next=` precisely because an account
 * with no username is an account for whom the friends list, the leaderboard and
 * shared packs silently never work, and nothing anywhere asks again. The
 * exemption is granted on the promise, written in that file, that /claim routes
 * through onboarding itself.
 *
 * It kept that promise on one of its two exits. The other —
 *
 *     const pending = readPendingPack(accountCreated);
 *     if (!pending) {
 *       router.replace("/upload");
 *       return;
 *     }
 *
 * — is the exit taken by exactly the person the carry-over was built for: the
 * demo pack didn't survive the walk to /auth, or the OAuth tab had storage of
 * its own, or the signup came a week later. They were sent to an empty upload
 * form, with no username, no onboarding, and nothing on screen about the pack
 * they had made the account to keep.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { landingFor, safeInternalPath } from "../lib/safe-path";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

// ── where an account goes next ────────────────────────────────────────────

test("an account with no username picks one before it goes anywhere", () => {
  assert.equal(landingFor(null, "/upload"), "/onboarding?next=%2Fupload");
  assert.equal(landingFor(undefined, "/pack/9"), "/onboarding?next=%2Fpack%2F9");
});

test("an account that already has a username is not marched through it again", () => {
  assert.equal(landingFor("hana", "/pack/9"), "/pack/9");
});

test("a blank username is not a username", () => {
  // A profile row exists long before onboarding runs — the Lemon Squeezy
  // webhook writes one — so the column being present is not the question.
  for (const empty of ["", "   ", "\n"]) {
    assert.match(
      landingFor(empty, "/upload"),
      /^\/onboarding\?/,
      `${JSON.stringify(empty)} counted as a username`,
    );
  }
});

test("a destination with a query of its own survives being handed to onboarding", () => {
  // This is what the encoding is for, and it now has a caller: /claim sends
  // the empty-handed visitor to /upload with a reason attached, and an
  // unencoded `next=/upload?carry=lost` would be read as onboarding's own
  // `carry` parameter and dropped on the way through.
  const dest = new URL(`https://x${landingFor(null, "/upload?carry=lost")}`);
  assert.equal(dest.pathname, "/onboarding");
  assert.equal(safeInternalPath(dest.searchParams.get("next")), "/upload?carry=lost");
});

test("a destination that isn't ours is not honoured", () => {
  // Every caller builds `next` from a row id today. The day one builds it from
  // a query parameter is not the day anyone will remember this didn't look.
  assert.equal(landingFor("hana", "https://evil.example/x"), "/dashboard");
  assert.equal(landingFor("hana", "//evil.example"), "/dashboard");
  assert.match(landingFor(null, "/\\evil.example"), /next=%2Fdashboard$/);
});

// ── neither way off /claim ends in a dead stop ────────────────────────────

const CLAIM = withoutComments(src("app/claim/page.tsx"));
const UPLOAD = withoutComments(src("app/upload/page.tsx"));

/** The callback /claim leaves through, found by the only navigation that asks. */
function lander(): string {
  const nav = /\breplace\(landingFor\(/.exec(CLAIM);
  assert.ok(nav, "/claim navigates without asking whether the account has a username");
  const decl = [...CLAIM.slice(0, nav.index).matchAll(/const (\w+) = useCallback\(/g)].pop();
  assert.ok(decl, "the navigation sits in nothing the rest of the page can reuse");
  return decl[1];
}

/** The body of /claim's `claim` callback — the half with the two exits in it. */
function claimBody(): string {
  const start = CLAIM.indexOf("const claim = useCallback(");
  const end = CLAIM.indexOf("useEffect(() => {");
  assert.ok(start > 0 && end > start, "the claim callback moved");
  return CLAIM.slice(start, end);
}

test("every way out of the claim goes through the same question", () => {
  const land = lander();
  const body = claimBody();
  // Not "the empty branch calls it too": nothing in here may navigate on its
  // own, because a third exit added later would be the same bug again.
  assert.doesNotMatch(body, /router\.replace\(/, "an exit from the claim navigates on its own again");
  const calls = [...body.matchAll(new RegExp(`\\b${land}\\(`, "g"))];
  assert.ok(calls.length >= 2, `only ${calls.length} exit goes through ${land}()`);
});

test("a username lookup that fails still lets go of the screen", () => {
  const land = lander();
  const start = CLAIM.indexOf(`const ${land} = useCallback(`);
  const body = CLAIM.slice(start, CLAIM.indexOf("const claim = useCallback("));
  assert.ok(body.length > 0, `${land} moved below the claim it serves`);
  assert.match(body, /try \{[\s\S]*?readProfile[\s\S]*?\} catch/, "readProfile can throw past the navigation");
  const nav = body.indexOf("replace(");
  const caught = body.indexOf("} catch");
  assert.ok(caught > 0 && nav > caught, "the navigation depends on the profile read succeeding");
});

test("the visitor who arrives with nothing is told why the form is empty", () => {
  const land = lander();
  const branch = /if \(!pending\) \{[\s\S]*?\n {6}\}/.exec(claimBody());
  assert.ok(branch, "the branch for an account with nothing to claim is gone");
  const sent = new RegExp(`${land}\\(\\s*\\w+,\\s*"([^"]+)"`).exec(branch[0]);
  assert.ok(sent, `nothing sends the empty-handed visitor anywhere through ${land}()`);

  const url = new URL(`https://x${sent[1]}`);
  assert.equal(url.pathname, "/upload");
  const carried = [...url.searchParams].filter(([k]) => k === "carry");
  assert.equal(carried.length, 1, "they are sent to the form with nothing that explains it");
  const [key, value] = carried[0];

  // Read at first render, like `mode` is, and for the same reason: an effect
  // paints the bare form and explains it a frame later, which is the frame
  // they decide this didn't work.
  const held = new RegExp(
    `const \\[(\\w+)\\][^\\n]*useState\\(\\(\\) =>\\s*searchParams\\.get\\("${key}"\\) === "${value}"`,
  ).exec(UPLOAD);
  assert.ok(held, `/upload never reads ?${key}=${value}, so nothing there says anything`);

  const shown = new RegExp(`\\{${held[1]} && \\(([\\s\\S]{0,700}?)\\n {12}\\)\\}`).exec(UPLOAD);
  assert.ok(shown, `${held[1]} is read off the URL and never drawn`);
  // Announced, because it is on screen before anyone touches anything and
  // there is no focus move to carry it.
  assert.match(shown[1], /role="status"/, "the explanation is never announced");
  assert.match(shown[1], /t\("[\w.]+"\)/, "the explanation is one language only");
});

test("the visitor whose pack was lost is sent to the form with their paste asked for", () => {
  // The pack and the notes live under separate keys, so the notes can outlive
  // the pack. The lost landing asks for them, and /upload reads the same mark
  // the demo's own draft link carries.
  const lost = /"(\/upload\?[^"]*carry=lost[^"]*)"/.exec(claimBody());
  assert.ok(lost, "the lost-pack landing moved");
  const params = new URL(`https://x${lost[1]}`).searchParams;
  assert.equal(params.get("carry"), "lost");
  assert.equal(params.get("draft"), "try", "the lost-pack landing leaves the carried notes behind");
  assert.match(UPLOAD, /searchParams\.get\("draft"\) === "try"/);
  // And onboarding in between does not eat the second parameter.
  const dest = new URL(`https://x${landingFor(null, lost[1])}`);
  assert.equal(safeInternalPath(dest.searchParams.get("next")), lost[1]);
});

test("the pack that did save still lands on the pack", () => {
  const land = lander();
  const body = claimBody();
  const after = body.slice(body.indexOf("clearPendingPack();"));
  assert.notEqual(after.length, 0, "the post-insert half moved");
  // Anything may follow the id — this test's claim is *which* pack the claim
  // ends up on, and it should not fail the day that destination grows a
  // parameter. It has one: `?study=1`, which deals the first card instead of
  // describing it. What that parameter is and that the pack screen still reads
  // it belong to tests/first-card.test.ts, so they are asserted there once
  // rather than half-asserted in both places by a regex that only notices the
  // query by refusing to match it.
  assert.match(
    after,
    new RegExp(`${land}\\(\\s*\\w+,\\s*\`/pack/\\$\\{packId\\}[^\`]*\``),
    "the saved pack is no longer where the claim ends up",
  );
});

test("the empty form they land on is not the whole of what they're offered", () => {
  // Being told why the box is empty was the first half. They made an account
  // to keep a pack and there isn't one, and everything else on this screen
  // ends in a wait and a generation that can fail — so the notice carries the
  // same one-tap ready-made pack the last screen of signup offers, from the
  // same component, so the two cannot drift apart.
  const notice = /\{carryLost && \(([\s\S]{0,900}?)\n {12}\)\}/.exec(UPLOAD);
  assert.ok(notice, "the carry-lost notice is gone");
  assert.match(notice[1], /<DemoPackOffer /, "the notice explains and offers nothing");
  const offer = withoutComments(src("components/DemoPackOffer.tsx"));
  assert.match(offer, /insertDemoPack\(/, "the offer no longer writes a pack");
  assert.match(withoutComments(src("lib/open-demo-pack.ts")), /from\("packs"\)\s*\.insert\(/, "the shared insert no longer writes a pack");
  // Anything may follow the id, for the reason given in the test above: which
  // pack the offer opens is this file's claim, and what the link carries —
  // `?study=1` to deal the deck, `?sample=1` so the pack screen knows the deck
  // is ours — is asserted where those parameters are defined, in
  // tests/first-card.test.ts and tests/share-prompt.test.ts.
  assert.match(offer, /router\.push\(`\/pack\/\$\{data\.id\}[^`]*`\)/, "the pack it writes is never opened");
});
