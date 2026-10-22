/**
 * "Welcome back", to somebody who has never been here.
 *
 * /auth is one page doing two jobs, and it opened with a heading that only
 * ever described one of them. Every signup entry point in the funnel lands
 * there — the nav's Get started, the hero button, the final call to action,
 * the footer, all three pricing cards, and /try's Save my pack — so the first
 * sentence this product said to a brand-new student was that they had been
 * here before. It is the one screen every customer passes through exactly
 * once, and it opened by getting them wrong.
 *
 * Underneath the heading it went further. Enter ran log in, always; the filled
 * button said Login and the outlined one said Sign up. So the visitor who
 * pressed Get started, typed the address they were about to register and hit
 * Enter got "that email and password don't match an account" — a true sentence
 * about a form they never asked for, at the last step of the funnel.
 *
 * The signal was there the whole time and simply wasn't carried: which link
 * they pressed. Signup links say so now, and the page reads it for its
 * heading, its button labels and which button Enter belongs to.
 *
 * A hint, not a mode. Both buttons stay on screen and both still do exactly
 * what they did, so a visitor the hint gets wrong is one press from the right
 * one rather than stuck on the wrong form; and unmarked /auth still means log
 * in, because that is what a bookmark, a shared link and an expired session
 * bouncing through lib/safe-path.ts have always meant.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src, sources } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { INTENT_PARAM, authIntent, loginPath, otherIntent, signupPath } from "../lib/auth-intent";

const AUTH = withoutComments(src("app/auth/page.tsx"));

test("a link that says it's a signup is read as one", () => {
  assert.equal(authIntent("signup"), "signup");
});

test("an unmarked visit is still a login", () => {
  // The bookmark, the shared link, the expired session. Nothing about those
  // changed, and nothing about them should.
  for (const mode of [null, undefined, "", "login"]) {
    assert.equal(authIntent(mode), "login", JSON.stringify(mode ?? null));
  }
});

test("a mark nobody wrote is not a signup", () => {
  // The parameter is a hint off our own links, and it arrives from the address
  // bar like everything else. Anything that isn't the word falls to the safe
  // reading rather than to a heading nobody meant.
  for (const junk of ["SIGNUP", "sign-up", "signup ", "1", "true", "register", "?signup"]) {
    assert.equal(authIntent(junk), "login", junk);
  }
});

test("a signup link carries the mark and nothing else", () => {
  assert.equal(signupPath(), `/auth?${INTENT_PARAM}=signup`);
});

test("a signup link that has somewhere to go keeps it whole", () => {
  // /try's two buttons carry a destination, and one of them has a query string
  // in it. Unencoded, that `?` ends the redirect and the pack is lost at the
  // one point in the funnel where the tokens are already spent.
  assert.equal(signupPath("/claim"), `/auth?${INTENT_PARAM}=signup&redirect=%2Fclaim`);
  assert.equal(
    signupPath("/upload?carry=lost"),
    `/auth?${INTENT_PARAM}=signup&redirect=%2Fupload%3Fcarry%3Dlost`,
  );
});

test("the destination survives being read back off the link", () => {
  // The round trip is the thing that matters, not the spelling of the escape.
  for (const dest of ["/claim", "/upload?carry=lost", "/pack/12?tab=review"]) {
    const url = new URL(signupPath(dest), "https://stydra.app");
    assert.equal(url.searchParams.get("redirect"), dest);
    assert.equal(url.searchParams.get(INTENT_PARAM), "signup");
  }
});

test("the heading is the one the visit is about", () => {
  assert.match(
    AUTH,
    /t\(intent === "signup" \? "auth\.createAccount" : "auth\.welcomeBack"\)/,
    "the sign-in page greets everybody the same way again",
  );
});

test("Enter runs the job the visitor came for", () => {
  // The form's default action was hard-wired to log in, which is what sent a
  // new student's first Enter into "that email and password don't match an
  // account".
  const start = AUTH.indexOf("function handleSubmit(");
  assert.notEqual(start, -1, "the form's submit handler is gone");
  const body = AUTH.slice(start, AUTH.indexOf("}", AUTH.indexOf("void auth", start)));
  assert.match(body, /void auth\(intent\)/, "Enter is wired to one of the two jobs again");
});

test("the filled button is the one the heading is about", () => {
  // A heading that says Create your account over a filled Login button is the
  // same wrong claim written twice: which button is emphasised says what we
  // think the visitor is here for, exactly as the heading does.
  const start = AUTH.indexOf('<button\n              type="submit"');
  assert.notEqual(start, -1, "the button pair moved");
  const pair = AUTH.slice(start, AUTH.indexOf("</div>", start));
  const labels = [...pair.matchAll(/\{actionLabel\((intent|other)\)\}/g)].map((m) => m[1]);
  assert.deepEqual(labels, ["intent", "other"], "the two buttons no longer follow the visit");
  // And neither of them is spelled to one job the way they both used to be.
  assert.doesNotMatch(pair, /t\("auth\.(login|signup|loggingIn|signingUp)"\)/);
});

test("the second button is for the job the first one isn't", () => {
  // Both halves matter. A pairing that hands back the same job draws two
  // buttons onto one form; a pairing that always hands back signup labels the
  // second button for whatever the first isn't and then runs signup anyway.
  for (const intent of ["login", "signup"] as const) {
    assert.notEqual(otherIntent(intent), intent, `both buttons are ${intent}`);
  }
  assert.equal(otherIntent("login"), "signup");
  assert.equal(otherIntent("signup"), "login");
});

test("the second button runs what its label says", () => {
  // The label comes from `other` and so must the call. Spelled to one job,
  // this is the original bug moved one button along: a control that reads Log
  // in and registers an account, on the page where that distinction is the
  // entire point.
  assert.match(AUTH, /const other = otherIntent\(intent\)/, "the pairing stopped being derived from the visit");
  const start = AUTH.indexOf("function handleOtherClick");
  assert.notEqual(start, -1, "the second button's handler moved");
  const body = AUTH.slice(start, AUTH.indexOf("\n  }", start));
  assert.match(body, /void auth\(other\)/, "the second button runs a job of its own choosing");
});

test("both ways in are still on the page", () => {
  // The hint is a guess about a stranger, and a wrong guess still has to cost
  // one press rather than end the visit. What this stopped asserting is that
  // both ways in are drawn the same size. Two full-width buttons under a
  // heading reading "Create your account" put the visit's job and its
  // opposite side by side as an equal choice — and on the traffic this funnel
  // buys, the opposite is wrong for nearly everybody and answers the ones who
  // take it with "invalid login credentials". So the second way across is a
  // text link under the form on a signup visit, and stays the outlined button
  // on a login visit.
  //
  // What is asked instead is that it is always exactly one of the two.
  // `intent` has two values, so complementary guards mean every visit is
  // offered one — a third control, a guard on anything but the intent, or two
  // guards naming the same visit is how this quietly stops being true.
  const row = AUTH.indexOf('<div className="flex flex-col gap-3 pt-2 sm:flex-row">');
  assert.notEqual(row, -1, "the button row moved");
  const rowBody = AUTH.slice(row, AUTH.indexOf("</div>", row));
  const submit = rowBody.indexOf('type="submit"');
  const gate = rowBody.indexOf("intent ===");
  assert.notEqual(submit, -1, "the form's own button moved");
  assert.ok(gate === -1 || submit < gate, "the form's own button now sits behind a condition");

  const others = [...AUTH.matchAll(/onClick=\{handleOtherClick\}/g)];
  assert.equal(others.length, 2, "the way across is drawn once, or three times");
  const guards = others.map((m) => {
    const before = AUTH.slice(0, m.index);
    const hits = [...before.matchAll(/\{intent === "(login|signup)" && \(/g)];
    const last = hits[hits.length - 1];
    // Nearest preceding guard only: one further up the page would mean this
    // control is outside it and on screen for both visits.
    return last && before.length - last.index! < 700 ? last[1] : null;
  });
  assert.deepEqual(guards.slice().sort(), ["login", "signup"], "one visit has no way across");
});

test("the mark reaches no further than the screen", () => {
  // It decides what the page says, and nothing else. A hint off a link that
  // could steer signInWithPassword, signUp or where either lands would be a
  // query parameter with an opinion about somebody's account.
  for (const call of ["signInWithPassword", "signUp(", "signInWithOAuth", "router.push", "router.replace"]) {
    const at = AUTH.indexOf(call);
    if (at === -1) continue;
    const around = AUTH.slice(at, AUTH.indexOf(")", at) + 1);
    assert.doesNotMatch(around, /\bintent\b|\bother\b/, `${call} is being steered by the link that was clicked`);
  }
});

test("every link to /auth says which of its two jobs it is for", () => {
  // Spelled by hand at each site this drifts a link at a time, and a Get
  // started that quietly loses its mark is the original bug back on that one
  // button — invisible in review, because a bare /auth is exactly what an
  // ordinary link to this page looks like. So none of them are written by
  // hand: signupPath for the links that mean sign up, loginPath for the ones
  // that mean log in, signInHref in lib/safe-path.ts for a log in that has to
  // come back somewhere.
  const ALLOWED: Record<string, string> = {
    "app/auth/layout.tsx": "the page's own canonical URL, which is not a link",
    "app/loading-wrapper.tsx": "a pathname comparison, which is not a link either",
  };
  const offenders = sources()
    .filter(([path]) => path.startsWith("app/") || path.startsWith("components/"))
    .filter(([path]) => !(path in ALLOWED))
    .filter(([, body]) => /["'`]\/auth\b/.test(withoutComments(body)))
    .map(([path]) => path);
  assert.deepEqual(offenders, [], "a hand-written /auth link");
});

test("the landing page's calls to action are marked, every one of them", () => {
  const code = withoutComments(src("app/landing-page.tsx"));
  // Six: the nav's Get started, the footer, one on each of the three pricing
  // cards, and Pro's yearly line. (The hero and the final call to action open
  // the demo, and signup is at the demo's end: tests/demo-reachable.test.ts.)
  // A floor rather than an equality, because another one is the good
  // direction; what this catches is one of them going back to a bare link,
  // which is the shape the whole funnel was in.
  assert.ok(
    (code.match(/signupPath\(/g) ?? []).length >= 6,
    "a call to action on the landing page stopped saying it is a signup",
  );
  // And the two links that mean log in are still the two labelled log in.
  const login = [...code.matchAll(/href=\{loginPath\(\)\}[\s\S]{0,400}?<\/Link>/g)];
  assert.equal(login.length, 2, "the landing page's two log in links");
  for (const [link] of login) {
    assert.match(link, /t\("landing\.nav\.login"\)/, "a link built as a log in is labelled something else");
  }
});

test("a log in link is a log in link", () => {
  // Unmarked, deliberately: it is what /auth has always meant on its own, and
  // authIntent reads it back that way.
  assert.equal(loginPath(), "/auth");
  assert.equal(authIntent(new URL(loginPath(), "https://stydra.app").searchParams.get(INTENT_PARAM)), "login");
});

test("the heading exists in the language the reader picked", async () => {
  // tests/i18n.test.ts holds the other nine locales to this one's shape; what
  // is checked here is that the key the page asks for is a key at all.
  const en = (await import("../lib/i18n/dictionaries/en")).default;
  assert.equal(typeof en.auth.createAccount, "string");
  assert.notEqual(en.auth.createAccount, en.auth.welcomeBack);
});
