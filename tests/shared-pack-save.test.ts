/**
 * What the classmate gets, with an account and without one.
 *
 * A shared pack is the one acquisition loop this app runs for free: a student
 * sends a link to people studying the same material. /api/share used to answer
 * an anonymous request with a 401 and a teaser, so the classmate the link was
 * for met a sign-in wall before they had seen a single card of the thing they
 * were sent. Now the route reads the pack to anyone holding the link and says
 * whether it could verify who asked (`signedIn`); what an account buys is the
 * copy — Save, which is where the quiz and the schedule live.
 *
 * Which made the calls to action the thing to get right, twice over. Once all
 * three said "Sign up free" and pointed at /auth — a page with no signed-in
 * redirect, which would have shown an account holder a sign-in form. And
 * before the save existed, the old gate promised "you can study this pack and
 * build your own" and signing in bought a wall of read-only flip cards.
 *
 * The ways off this page to /auth are the nav's `signUpHref` and the save
 * panel's two doors, and none of them is drawn for a reader the route verified:
 * the doors sit in the arm that Save replaces, and the nav's reads `signedIn`.
 *
 * There is no DOM here, so the wiring is checked by reading it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { LOCALES } from "../lib/i18n/config";
import { loadDictionary, translate } from "../lib/i18n";
import { withoutComments } from "./strip-comments";
import { GUESS_HIDDEN, doorSlot, doorSlotClass, shareReader } from "../app/share/[share_id]/first-paint";
import { signupPath } from "../lib/auth-intent";
import { signInHref } from "../lib/safe-path";
import { ownsKey } from "../lib/user-scope";
import { MAX_REMEMBERED_COPIES, copyAnswer, forgetCopy, recallCopy, rememberCopy } from "../app/share/[share_id]/save-intent";

const ROOT = join(import.meta.dirname, "..");
const VIEW = "app/share/[share_id]/SharePackView.tsx";
const code = readFileSync(join(ROOT, VIEW), "utf8");

/**
 * The JSX shown once there is a pack — to every reader, signed in or not. From
 * the first paint when the server read it (tests/share-page.test.ts), so the
 * branch no longer waits on `loading`.
 */
function packBranch(): string {
  const start = code.indexOf("{pack && (");
  const end = code.indexOf("</main>");
  assert.ok(start > 0 && end > start, "the pack branch moved");
  return code.slice(start, end);
}

/**
 * The save panel's arm for everyone the route has not verified: a signed-out
 * reader, the server's HTML, and a stored token still being checked. Which of
 * the three decides a class and nothing else (app/share/[share_id]/first-paint.ts).
 */
function signedOutPanel(): string {
  const branch = packBranch();
  const start = branch.indexOf('doors !== "save" ? (');
  const end = branch.indexOf(") : savedId === null ? (");
  assert.ok(start > 0 && end > start, "the doors' arm of the save panel moved");
  return branch.slice(start, end);
}

/** The closing call to action, both arms. */
function closingCta(): string {
  const branch = packBranch();
  const start = branch.indexOf("{t(\"share.ctaBody\")}");
  assert.ok(start > 0, "the closing CTA moved");
  return branch.slice(start);
}

function saveBody(): string {
  const start = code.indexOf("async function runSavePack");
  const end = code.indexOf("const savePack =");
  assert.ok(start > 0 && end > start, "runSavePack moved");
  return code.slice(start, end);
}

// ── Anyone with the link reads the pack ────────────────────────────────────

test("the cards are drawn for a reader without an account", () => {
  // The branch that draws the pack asks only whether there is one. A guard on
  // `signedIn` here is the sign-in wall back, one condition at a time.
  assert.doesNotMatch(code, /\{(!loading && )?pack && signedIn/, "the pack is drawn only for a signed-in reader");
  // Less the cards the owner removed (lib/shared-deck.ts), which is still
  // every card there is to read.
  assert.match(packBranch(), /drawnCards\(pack\.flashcards\)\.map\(/);
  // And there is no second screen waiting for the old 401 to come back.
  assert.doesNotMatch(withoutComments(code), /requiresAuth/, "the view still expects a sign-in gate from the route");
  assert.doesNotMatch(withoutComments(code), /r\.status === 401/);
});

// ── Nobody is asked to sign up for an account they already have ────────────

test("a reader the route verified is never offered an account", () => {
  // Checked on the branch with the doors' arm cut out, not the file: that
  // arm legitimately sends a visitor to /auth, and a file-wide match can't tell
  // the two apart.
  const rest = packBranch().replace(signedOutPanel(), "");
  // And the arm is the one Save replaces — "save" is the route's pack on screen
  // for a reader it verified, and no other state.
  assert.equal(doorSlot({ hinted: true, signedIn: true, answered: true }), "save");
  for (const hinted of [null, false, true] as const)
    for (const signedIn of [null, false, true] as const)
      for (const answered of [false, true]) {
        const slot = doorSlot({ hinted, signedIn: shareReader(hinted, signedIn), answered });
        assert.equal(slot === "save", hinted === true && signedIn === true && answered, JSON.stringify({ hinted, signedIn, answered }));
      }
  assert.doesNotMatch(rest, /href="\/auth/, "a signed-in reader is being sent to the sign-in page");
  assert.doesNotMatch(rest, /[sS]ignUpHref|[lL]ogInHref/, "a sign-in link sits outside the signed-out arm");
  assert.doesNotMatch(
    rest,
    /t\("share\.signUpFree"\)/,
    'the pack view still says "sign up free" to someone who already signed up',
  );
});

test("the save panel sends a signed-out reader to sign in and back", () => {
  // The other half of the pair — Save needs an account, so the one arm whose
  // reader has none offers it instead.
  //
  // Per link, not per arm. There are two of them, "create an account" and
  // "log in", and a match anywhere in the arm stays green while one of them
  // leads somewhere a signed-out visitor can't go.
  //
  // The two links are written once, as `saveDoors`, because the panel lays the
  // same pair out unseen before the route answers so the cards do not move
  // when they appear (tests/share-page-live.test.ts). The arm draws that pair.
  const panel = signedOutPanel();
  assert.equal(panel.match(/\{saveDoors\}/g)?.length, 1, "the signed-out arm draws the save panel's pair of doors");
  // Hidden only by what the slot's state says, never by a class written into
  // the arm — and neither a signed-out reader's state nor the server's HTML is
  // one that hides them from the friend the link was sent to.
  assert.doesNotMatch(panel, /"[^"]*\binvisible\b[^"]*"|`[^`]*\binvisible\b[^`]*`/, "the doors are hidden by a class written into the arm");
  assert.match(panel, /aria-hidden=\{doors === "held" \? "true" : undefined\}/);
  assert.match(panel, /\$\{doorSlotClass\(doors\)\}/);
  assert.equal(doorSlotClass("open"), "", "the signed-out reader's doors are hidden from them");
  assert.equal(doorSlotClass("guess"), GUESS_HIDDEN);
  assert.doesNotMatch(` ${GUESS_HIDDEN} `, / invisible /, "the server's HTML hides the doors from everyone, not only where the layout guessed signed in");
  assert.equal(doorSlotClass("held"), "invisible");
  const from = code.indexOf("const saveDoors = (");
  const to = code.indexOf("\n  );", from);
  assert.ok(from > 0 && to > from, "the save panel's doors moved");
  const arm = code.slice(from, to);
  const hrefs = arm.match(/href=[^\s>]*/g) ?? [];
  // Both come back to this pack, and each asks /auth for the job its own label
  // offers, in the order the two are drawn. Both wore the signup mark once, so
  // "Log in" opened a page headed Create your account and a classmate who
  // already had an account was told their own email was taken. The rule is
  // tests/auth-label-matches-intent.test.ts.
  //
  // The save panel's pair, which also asks the page to finish the save on the
  // way back (app/share/[share_id]/save-intent.ts). The nav's pair does not;
  // tests/share-page.test.ts holds that line.
  assert.deepEqual(
    hrefs, ["href={saveSignUpHref}", "href={saveLogInHref}"],
    "a button leads somewhere other than sign-in-and-come-back, or offers the wrong one of /auth's two jobs",
  );
  assert.match(arm, /t\("share\.createFreeAccount"\)/);
  assert.match(arm, /t\("share\.logIn"\)/);
  assert.doesNotMatch(arm, /savePack/, "a signed-out reader is offered a Save that can only fail");
});

test("the nav offers an account in the server's HTML, and otherwise waits until it knows who is reading", () => {
  const nav = code.slice(code.indexOf("<nav "), code.indexOf("</nav>"));
  assert.notEqual(nav.length, 0, "the nav moved");
  // Two ways to be drawn: nobody has asked yet (the server's HTML, where
  // `signedIn` is null and the button is therefore the signed-out one, hidden
  // wherever the layout guessed otherwise), or somebody is known.
  assert.match(nav, /\(hinted === null \|\| signedIn !== null\) &&/, "the nav guesses before the load settles");
  assert.match(nav, /\$\{hinted === null \? GUESS_HIDDEN : ""\}/, "the server's sign-up button is shown to a signed-in reader, or stays hidden from a friend");
  // This assertion used to read `: "/auth"`, which is the bug written down as
  // a requirement: the loudest control on a page showing a locked pack sent
  // the visitor to a sign-in form that forgot the pack. Three exits carried
  // the redirect, and the test froze the fourth in place.
  assert.match(nav, /href=\{signedIn \? "\/dashboard" : signUpHref\}/);
  assert.match(nav, /signedIn \? t\("share\.myDashboard"\) : t\("share\.signUpFree"\)/);
  // The logo is the other way out. For a visitor with no account "/" is a
  // homepage pitch; /try is the product, and makes a pack before it asks for
  // anything.
  //
  // The same constant the closing panel uses, not a second copy of the path.
  // It used to be a bare "/try", which is the same destination reached by the
  // same reader for the same reason and recorded as a different one — a loop
  // judged on one number, reporting it in two halves, one of them unnamed.
  // The value itself is checked where it is declared, in the closing-CTA test
  // below.
  assert.match(nav, /<Link href=\{outExits \? SIGNED_OUT_CTA : "\/"\}/);
  assert.match(code, /const outExits = hinted === null \|\| signedIn === false;/, "the signed-out exits are not in the server's HTML, or reach a reader with an account");
});

test("the one destination the exits share still carries the pack", () => {
  // The indirection is only worth having if it points where the copies did.
  // Named here rather than only in tests/auth-return.test.ts, because that
  // guard checks the *shape* of every /auth link in the app; this one is the
  // single place that says which pack this page's link comes back to.
  //
  // One place says which pack, and the two builders both read it: `signupPath`
  // for the exits that offer an account, `signInHref` for the ones that offer
  // the account the reader already has. So the check is in three halves: the
  // source still names this pack, and each helper still hands back a link that
  // comes to it.
  //
  // What the destination is built out of is named — `/share/` and this page's
  // own id — and how, which is one interpolation, is not: the segment is
  // wrapped in `encodeURIComponent` (tests/link-segment-round-trip.test.ts owns
  // that rule) and the next thing to wrap it belongs to whoever writes it.
  const named = /const backHere = `(\/share\/\$\{[^`]*share_id[^`]*\})`;/.exec(code);
  assert.ok(named, "the shared destination stopped naming the pack the reader is looking at");
  // The signup exit carries the mark as well as the pack, and the mark is
  // appended to what `signupPath` built rather than folded into `backHere`.
  // Which is the whole point of it: `signup_utm_source` is written at
  // app/auth/page.tsx from `firstTouch()` at the moment the account is made, so
  // a mark on the `redirect=` destination would arrive one navigation after the
  // row it is supposed to describe.
  const tagged = /const signUpHref = `\$\{signupPath\(backHere\)\}&\$\{(\w+)\}`;/.exec(code);
  assert.ok(tagged, "the signup exits stopped reading it, or stopped saying a share sent them");
  const tag = new RegExp(`const ${tagged[1]} = "([^"]+)";`).exec(code);
  assert.ok(tag, "the mark stopped being one named constant");
  assert.match(code, /const saveLogInHref = signInHref\(withSaveIntent\(backHere\)\);/, "the log in exits stopped reading it");
  // Not on the log in link: that control's label says the reader already has an
  // account, so there is no signup here to attribute, and a first touch written
  // for a returning student would name this link as the reason for an account
  // that predates it.
  assert.doesNotMatch(code, /const (?:save)?[lL]ogInHref = `/, "a returning student's account is attributed to this link");

  const here = named[1].replace(/\$\{[^}]*\}/, "abc123");
  for (const built of [`${signupPath(here)}&${tag[1]}`, signInHref(here)]) {
    const url = new URL(built, "https://stydra.app");
    assert.equal(url.pathname, "/auth");
    assert.equal(url.searchParams.get("redirect"), "/share/abc123", `${built} no longer comes back to the pack`);
  }
  // The mark reaches /auth as /auth's own parameters — which is what
  // `firstTouch` reads — and not as something buried inside the encoded
  // `redirect=`, where nothing would ever look at it.
  const signUp = new URL(`${signupPath(here)}&${tag[1]}`, "https://stydra.app");
  assert.equal(signUp.searchParams.get("utm_source"), "share");
  assert.equal(signUp.searchParams.get("utm_medium"), "pack_signup");
  // And only the one about a stranger claims to know why they are there.
  assert.equal(signUp.searchParams.get("mode"), "signup");
  assert.equal(new URL(signInHref(here), "https://stydra.app").searchParams.get("mode"), null);
});

test("who is reading is settled by the answer, not by the guess", () => {
  // The first guess comes from the same session read that decides what we
  // send — not a second, separate read that could disagree with it. Then the
  // pack arm corrects it from what the route said, because a token can be
  // present and expired and only the route knows.
  assert.match(code, /setSignedIn\(Boolean\(headers\.Authorization\)\)/);
  // And neither counts for a reader storage called signed out: they sent no
  // token, so nothing the route says back can have verified them.
  assert.match(code, /const signedIn = shareReader\(hinted, said\);/);
  for (const said of [null, false, true]) {
    assert.equal(shareReader(false, said), false, "a reader with no session is told they have one");
    assert.equal(shareReader(null, said), null, "the server's HTML claims to know who is reading");
    assert.equal(shareReader(true, said), said, "a stored token outranks the route");
  }

  const packArm = code.slice(code.indexOf("if (r.ok && r.data.pack) {"), code.indexOf("else if (!r.ok && r.status !== 404)"));
  assert.notEqual(packArm.length, 0, "the pack arm moved");
  // `!== false`, not `=== true`: a body from a deploy older than the field
  // only ever reached a reader who was signed in.
  assert.match(
    packArm,
    /setSignedIn\(r\.data\.signedIn !== false\)/,
    "an expired token still reads as signed in, or a verified one as signed out",
  );
});

// ── The closing CTA ────────────────────────────────────────────────────────

test("a signed-out reader's closing CTA goes to the demo, tagged as a share", () => {
  // /upload bounces a visitor with no account to a sign-in form, so "free"
  // would be followed by a form on the first screen. The tag is how a signup
  // that came through somebody's shared pack is told apart from one that came
  // from an ad.
  const declared = /const SIGNED_OUT_CTA = "([^"]+)";/.exec(code);
  assert.ok(declared, "the signed-out destination stopped being one named constant");
  const url = new URL(declared[1], "https://stydra.app");
  assert.equal(url.pathname, "/try");
  assert.equal(url.searchParams.get("utm_source"), "share");
  assert.equal(url.searchParams.get("utm_medium"), "pack");

  const cta = closingCta();
  assert.match(cta, /\{outExits \? \(\s*<Link href=\{SIGNED_OUT_CTA\}/);
  assert.match(cta, /\) : \(\s*<Link href="\/upload"/, "a reader with an account lost the way to their own upload");
});

// ── Forwarding it again ────────────────────────────────────────────────────

test("the reader can forward the pack the way the phone in their hand forwards things", () => {
  // This is the one screen a new person actually lands on, and the only way
  // off it with the pack was a clipboard button — the desktop gesture. Three
  // quarters of this app's delivery is Instagram on a phone, where a copied
  // URL has to be pasted into an app the reader then has to go and find, and
  // the sheet is one tap to the group chat. /pack/[id] has had the sheet for
  // rounds; the capability was in the codebase and never reached here.
  const start = code.indexOf("async function shareLink()");
  assert.notEqual(start, -1, "the share page lost its forwarding gesture");
  const body = withoutComments(code.slice(start, code.indexOf("return (", start)));

  assert.match(body, /typeof navigator\.share === "function"/, "the sheet is gone, or is feature-detected by user agent");
  assert.match(body, /await navigator\.share\(\{ title: packTitle, url \}\)/, "the sheet is offered the pack without its name");
  // A dismissed sheet is a cancel, not a failure. Answering it by shoving the
  // link into the clipboard and claiming "Copied!" is the app talking over a
  // reader who just chose none of the apps it offered them.
  assert.match(
    body,
    /if \(e instanceof DOMException && e\.name === "AbortError"\) return;/,
    "a dismissed sheet falls through to the clipboard and claims it copied",
  );
  // Everything that is not a cancel still copies — desktop, and the in-app
  // browsers with no sheet, and Safari refusing a share it no longer counts as
  // part of a gesture.
  assert.match(body, /reportCopy\(copyTimer, setCopied, \(await copyText\(url\)\) \? "ok" : "failed"\)/);
  // Nothing is appended to the URL. A mark on a link a classmate passes on by
  // hand would credit this page for an arrival it did not cause.
  assert.match(body, /const url = window\.location\.href;/);

  // And it is on a button a phone can see, labelled for what it does.
  const branch = packBranch();
  const at = branch.indexOf("void shareLink()");
  assert.notEqual(at, -1, "the forwarding gesture is wired to nothing");
  const open = branch.lastIndexOf("<button", at);
  const button = branch.slice(open, branch.indexOf("</button>", at));
  assert.doesNotMatch(button, /\bhidden\b/, "the only way to forward the pack is hidden on a phone");
  assert.match(button, /t\("pack\.share"\)/, "the button names the clipboard, which is the one thing the press no longer does");
  // The press that copied still says so; the press that opened the sheet says
  // nothing, so a dismissed sheet leaves the button exactly as it was.
  assert.match(button, /copied === "ok" \? t\("pack\.copied"\) : copied === "failed" \? t\("pack\.copyFailed"\)/);
});

// ── The pack ends up in their account ──────────────────────────────────────

test("the reader can take a copy", () => {
  const branch = packBranch();
  assert.match(branch, /t\("share\.saveToMyPacks"\)/, "there is no way to keep the pack");
  assert.match(branch, /onClick=\{\(\) => void savePack\(\)\}/);
  // The sentence above the button is drawn for both arms, so what it promises
  // — a quiz and a schedule — is what either door leads to.
  assert.ok(branch.indexOf('t("share.saveIntro")') < branch.indexOf('{doors !== "save" ? ('));
});

test("the copy is owned by the reader and carries the pack they were shown", () => {
  const body = saveBody();
  assert.match(body, /\.from\("packs"\)\s*\.insert\(\{/, "nothing is written");
  assert.match(body, /user_id: userId,/, "the copy has no owner");
  // The name that was on the screen they pressed Save on, not the raw column.
  // A pack nobody named would otherwise land in a brand-new account as a blank
  // row — see tests/untitled-pack-is-still-a-pack.test.ts.
  assert.match(body, /title: packName\(pack\.title, t\("upload\.untitledPack"\)\),/);
  // pack.flashcards, not the raw response: the cards on screen have been
  // through coerceStoredCards, and a copy of the unvalidated column would put a
  // pack that can't render into the reader's own account. Less the cards the
  // owner removed, which the screen did not draw either.
  assert.match(body, /flashcards: copiedCards\(pack\.flashcards\),/);
  // The guide and the concepts too. The copy used to be cards only, so the
  // study guide — the part of a pack the model spent longest on — stayed
  // behind in the owner's account.
  assert.match(body, /study_guide: coerceSteps\(pack\.studyGuide\),/);
  assert.match(body, /key_concepts: coerceConcepts\(pack\.keyConcepts\),/);
});

test("a save is counted once it has landed", () => {
  // `share_saved` is the far end of the share loop in funnel_events. Counted
  // after the insert came back with a row, so a refused save is not a saved
  // one.
  const body = withoutComments(saveBody());
  const refused = body.indexOf("if (error || !data) {");
  const saved = body.indexOf("setSavedId(data.id);");
  const counted = body.indexOf('track("share_saved", { userId });');
  assert.ok(refused > 0 && saved > refused, "the insert's failure check moved");
  assert.ok(counted > saved, "the save is counted before it is known to have landed, or not at all");
  assert.equal(body.split('track("share_saved"').length, 2, "one save is counted more than once");
});

test("saving opens the copy, not the page they were already on", () => {
  // /pack/[id] is where the quiz, the scheduler and the tutor live. Staying
  // here would be the same dead end plus one row in the database.
  assert.match(saveBody(), /router\.push\(`\/pack\/\$\{data\.id\}`\)/);
});

test("a session that lapsed while they read comes back to this pack", () => {
  const body = saveBody();
  // …and to the save they pressed: the panel's own log-in door, which asks the
  // page to finish it on the way back. The bare address returned them to a Save
  // button to find and press a second time. tests/share-page-live.test.ts
  // presses it.
  assert.match(
    body,
    /router\.push\(saveLogInHref\)/,
    "an expired session drops them somewhere other than the pack they came for, loses the save they pressed, " +
    "or asks /auth to open as a sign-up form for a reader whose lapsed session is evidence of an account",
  );
});

test("one click is one pack", () => {
  // `savingPack` is state and reads false for a frame after the click, which
  // is long enough for a double tap on a phone to make two packs.
  assert.match(code, /const savePack = useSingleFlight\(runSavePack\)/);
  assert.doesNotMatch(code, /void runSavePack\(/, "a call still bypasses the single-flight wrapper");
});

// ── One copy per link, remembered ──────────────────────────────────────────
//
// Save leaves for the copy at once, so the mount that knew the copy's id is
// gone as it learns it. Back, or the link opened again from the chat, offered
// Save again and made a second pack of the same name. The browser now keeps
// which pack is this account's copy of which link, and the page asks `packs`
// whether that row is still there before it says "Open my copy".

const ALICE = "11111111-1111-4111-8111-111111111111";
const BOB = "22222222-2222-4222-8222-222222222222";
const LINK = "abc123def456";

/** A Storage with nothing behind it but a Map, so a test can read what was written. */
function memory() {
  const kept = new Map<string, string>();
  const store = {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k),
  };
  return { kept, storage: () => store };
}

test("a saved copy is recalled by the account that made it, for the link it was made from", () => {
  const { storage } = memory();
  assert.equal(recallCopy(storage, LINK, ALICE), null, "nothing was saved yet");
  rememberCopy(storage, LINK, ALICE, 9000);
  assert.equal(recallCopy(storage, LINK, ALICE), 9000);
  // The latest save is the one remembered: a copy made after the first was
  // deleted is the one to open.
  rememberCopy(storage, LINK, ALICE, 9004);
  assert.equal(recallCopy(storage, LINK, ALICE), 9004);
});

test("another account on the same browser, or another link, recalls nothing", () => {
  const { storage, kept } = memory();
  rememberCopy(storage, LINK, ALICE, 9000);
  assert.equal(recallCopy(storage, LINK, BOB), null, "the next student on this computer is linked to somebody else's pack");
  assert.equal(recallCopy(storage, "zzz999yyy888", ALICE), null, "one link's copy answers for another link");
  assert.equal(recallCopy(storage, LINK, null), null);
  assert.equal(recallCopy(storage, LINK, undefined), null);
  assert.equal(recallCopy(storage, LINK, ""), null);
  // The account is in the key itself, the way every per-student key is.
  assert.equal(kept.size, 1);
  const [key] = [...kept.keys()];
  assert.ok(ownsKey(key, `stydra-share-copy-${LINK}`, ALICE), key);
  assert.equal(ownsKey(key, `stydra-share-copy-${LINK}`, BOB), false);
  // And each account keeps its own, side by side.
  rememberCopy(storage, LINK, BOB, 9100);
  assert.equal(recallCopy(storage, LINK, ALICE), 9000);
  assert.equal(recallCopy(storage, LINK, BOB), 9100);
});

test("nobody signed in remembers nothing, under no key", () => {
  const { storage, kept } = memory();
  for (const nobody of [null, undefined, ""]) rememberCopy(storage, LINK, nobody, 9000);
  assert.equal(kept.size, 0, "a copy was written under a key every account shares");
});

test("a browser that refuses storage is the page as it was, and nothing throws", () => {
  const refuses = () => { throw new DOMException("denied", "SecurityError"); };
  const absent = () => undefined as unknown as Storage;
  const full = () => ({
    getItem: () => { throw new Error("read refused"); },
    setItem: () => { throw new DOMException("full", "QuotaExceededError"); },
    removeItem: () => { throw new Error("remove refused"); },
  });
  for (const storage of [refuses, absent, full]) {
    assert.doesNotThrow(() => rememberCopy(storage, LINK, ALICE, 9000));
    assert.equal(recallCopy(storage, LINK, ALICE), null);
    assert.doesNotThrow(() => forgetCopy(storage, LINK, ALICE));
  }
});

test("only a pack id is ever recalled", () => {
  // The value goes into `/pack/<id>` and into a query. Anything can be typed
  // into a browser's storage, and another script's key can collide.
  const { storage, kept } = memory();
  rememberCopy(storage, LINK, ALICE, 9000);
  const [key] = [...kept.keys()];
  for (const junk of ["", " ", "abc", "12abc", "-3", "0", "007", "1e3", "9000.5", " 9000", "9000 ", "null", "NaN", "../../auth", "9".repeat(40)]) {
    kept.set(key, junk);
    assert.equal(recallCopy(storage, LINK, ALICE), null, JSON.stringify(junk));
  }
  // And only one is ever written.
  for (const bad of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 2]) {
    kept.clear();
    rememberCopy(storage, LINK, ALICE, bad);
    assert.equal(kept.size, 0, String(bad));
  }
});

test("a deleted copy is forgotten, and only that account's", () => {
  const { storage } = memory();
  rememberCopy(storage, LINK, ALICE, 9000);
  rememberCopy(storage, LINK, BOB, 9100);
  forgetCopy(storage, LINK, ALICE);
  assert.equal(recallCopy(storage, LINK, ALICE), null);
  assert.equal(recallCopy(storage, LINK, BOB), 9100);
});

test("the notes are a family of keys, and each save takes back the ones past the newest fifty", () => {
  // One key per link, and the page only knows the link it is showing: without
  // a sweep, every link a student ever saved stays on the machine for good
  // (tests/store-sweep.test.ts holds every such module to this).
  const kept = new Map<string, string>();
  const store = {
    get length() { return kept.size; },
    key: (i: number) => [...kept.keys()][i] ?? null,
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k),
  };
  const had = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { value: store, configurable: true });
  try {
    const storage = () => store;
    kept.set("another-feature", "dark");
    rememberCopy(storage, "bobslink0001", BOB, 7);
    kept.set(`stydra-share-copy-typedbyhand1::${ALICE}`, "not-a-pack");
    kept.set(`stydra-share-copy-typedbyhand2::${BOB}`, "not-a-pack");
    for (let i = 1; i <= MAX_REMEMBERED_COPIES + 5; i++) rememberCopy(storage, `link${String(i).padStart(8, "0")}`, ALICE, 1000 + i);
    const alices = [...kept.keys()].filter((k) => k.endsWith(ALICE));
    assert.equal(alices.length, MAX_REMEMBERED_COPIES, "the family grows by one key for every link ever saved");
    assert.equal(recallCopy(storage, "link00000005", ALICE), null, "the oldest saves are the ones let go");
    assert.equal(recallCopy(storage, "link00000006", ALICE), 1006, "and not one more than that");
    assert.equal(recallCopy(storage, `link${String(MAX_REMEMBERED_COPIES + 5).padStart(8, "0")}`, ALICE), 1000 + MAX_REMEMBERED_COPIES + 5, "the save just made is kept");
    assert.ok(!kept.has(`stydra-share-copy-typedbyhand1::${ALICE}`), "a note that is not a pack id is left on the machine");
    // Never another account's, whatever it holds, and never another feature's.
    assert.equal(recallCopy(storage, "bobslink0001", BOB), 7, "one student's save swept another student's copy");
    assert.ok(kept.has(`stydra-share-copy-typedbyhand2::${BOB}`), "another account's key was taken");
    assert.equal(kept.get("another-feature"), "dark");
  } finally {
    if (had) Object.defineProperty(globalThis, "localStorage", had);
    else delete (globalThis as { localStorage?: unknown }).localStorage;
  }
});

test("a read that failed is not a copy that was deleted", () => {
  assert.equal(copyAnswer({ failed: false, found: true }), "mine");
  assert.equal(copyAnswer({ failed: false, found: false }), "gone");
  // A dropped connection on the way in must not throw away the one note that
  // stands between this student and a duplicate.
  assert.equal(copyAnswer({ failed: true, found: false }), "unknown");
  assert.equal(copyAnswer({ failed: true, found: true }), "unknown");
});

test("the copy is written down where the save lands, before the page is left", () => {
  const body = withoutComments(saveBody());
  const saved = body.indexOf("setSavedId(data.id);");
  const kept = body.indexOf("rememberCopy(() => window.localStorage, share_id, userId, data.id);");
  const left = body.indexOf("router.push(`/pack/${data.id}`)");
  assert.ok(saved > 0 && kept > saved, "a save that landed is not remembered");
  assert.ok(left > kept, "the page leaves for the copy before it has written down which pack that is");
  assert.ok(kept > body.indexOf("if (error || !data) {"), "a refused insert is remembered as a copy");
  // One save path: the pressed save and the one a door asked for (the effect
  // that calls `savePack`) both land here, so both are remembered.
  assert.equal(withoutComments(code).split(".insert(").length, 2, "a second insert that this test does not read");
});

/** The effect that asks whether this account already has its copy. */
function recallEffect(): string {
  const bare = withoutComments(code);
  const start = bare.indexOf("async function recall() {");
  const end = bare.indexOf("}, [hinted, share_id]);", start);
  assert.ok(start > 0 && end > start, "the recall effect moved");
  return bare.slice(start, end);
}

test("the page asks whether this account already has its copy, and asks `packs` one bounded question", () => {
  const effect = recallEffect();
  assert.match(effect, /const remembered = recallCopy\(\(\) => window\.localStorage, share_id, userId\);/);
  // Nothing remembered, nothing asked: the reader who never saved this link
  // costs no request.
  assert.ok(
    effect.indexOf("if (!userId || remembered === null) return;") < effect.indexOf('.from("packs")'),
    "every signed-in visit to a share link reads packs",
  );
  // By id and by owner, one row at most, one column.
  assert.match(effect, /\.from\("packs"\)\s*\.select\("id"\)\s*\.eq\("id", remembered\)\s*\.eq\("user_id", userId\)\s*\.maybeSingle\(\);/);
  // The answer goes through the three-way rule, and only "gone" forgets.
  assert.match(effect, /const said = copyAnswer\(\{ failed: Boolean\(error\), found: Boolean\(data\) \}\);/);
  assert.match(effect, /if \(said === "mine"\) setSavedId\(/);
  const forget = effect.indexOf("forgetCopy(");
  assert.ok(forget > effect.indexOf('said === "gone"'), "something other than a deleted copy forgets it");
  assert.equal(effect.split("forgetCopy(").length, 2);
  // A slow "gone" must not erase the note a later save wrote.
  assert.match(effect, /said === "gone" && recallCopy\(\(\) => window\.localStorage, share_id, userId\) === remembered/);
});

test("Save is not offered, and no save runs by itself, before the copy question is answered", () => {
  const bare = withoutComments(code);
  // Unseen and unpressable until then, in Save's own room so nothing moves.
  const branch = withoutComments(packBranch());
  const save = branch.slice(branch.indexOf(") : savedId === null ? ("), branch.indexOf('t("share.openMyCopy")'));
  assert.match(save, /disabled=\{savingPack \|\| !copyKnown\}/);
  assert.match(save, /\$\{copyKnown \? "" : "invisible"\}/);
  assert.match(save, /<Link href=\{`\/pack\/\$\{savedId\}`\}/, "the copy has no link");
  // The door's save waits for the same answer and never runs over a copy.
  const auto = bare.slice(bare.lastIndexOf("useEffect(", bare.indexOf("wantsAutoSave({")), bare.indexOf("wantsAutoSave({"));
  assert.match(auto, /if \(!copyKnown \|\| savedId !== null\) return;/);
  // And the wait is bounded: the read that never answers gives Save back.
  assert.match(bare, /const COPY_CHECK_MS = 2000;/);
  assert.match(bare, /const giveUp = window\.setTimeout\(settle, COPY_CHECK_MS\);/);
  assert.match(bare, /const settle = \(\) => \{ if \(alive\) setCopyKnown\(true\); \};/);
  // Every way out of the question settles it — nothing remembered, an answer,
  // a throw.
  assert.match(bare, /recall\(\)\s*\.catch\([\s\S]*?\)\s*\.finally\(\(\) => \{\s*window\.clearTimeout\(giveUp\);\s*settle\(\);/);
  // A different reader is a different question.
  const reset = bare.slice(bare.indexOf("if (askedAs !== hinted) {"), bare.indexOf("const [opens, setOpens]"));
  assert.match(reset, /setSavedId\(null\);\s*setCopyKnown\(false\);/);
});

// ── A failed save is not a silent one ──────────────────────────────────────

test("a refused insert says so and gives the button back", () => {
  const body = saveBody();
  assert.match(body, /if \(error \|\| !data\) \{/, "a failed insert is treated as a success");
  assert.match(body, /setSaveError\(t\("share\.saveFailed"\)\)/);
  assert.match(body, /\}\s*catch\b/, "a dropped connection throws rather than returning an error");
  assert.match(body, /\}\s*finally\s*\{[\s\S]*?setSavingPack\(false\)/, "the button stays on Saving… forever");
});

test("PostgREST's own words never reach the student", () => {
  // Its text is English whoever is asking, and it names our columns and
  // policies while it does it.
  const body = withoutComments(saveBody());
  assert.doesNotMatch(body, /setSaveError\(\s*error/);
  assert.doesNotMatch(body, /error\.message/);
});

test("a failed save is announced, not just drawn", () => {
  const branch = packBranch();
  assert.match(branch, /\{saveError && \(/);
  assert.match(branch, /<p role="alert"/, "nothing moves focus, so without this the failure is silent");
});

// ── The strings ────────────────────────────────────────────────────────────

test("every new string is translated, not left in English", () => {
  // Typed against en.ts, so a missing key is already a compile error for the
  // other eight. What nothing else catches is one copied across untranslated.
  const keys = [
    "share.myDashboard",
    "share.saveIntro",
    "share.saveToMyPacks",
    "share.openMyCopy",
    "share.saveFailed",
  ];
  return Promise.all(LOCALES.map((l) => loadDictionary(l))).then(() => {
    for (const key of keys) {
      const english = translate("en", key);
      assert.ok(english.trim().length > 0, `en ${key} is blank`);
      for (const locale of LOCALES) {
        const out = translate(locale, key);
        assert.notEqual(out, key, `${locale} renders the key path for ${key}`);
        assert.ok(out.trim().length > 0, `${locale} ${key} is blank`);
        if (locale !== "en") assert.notEqual(out, english, `${locale} ${key} was left in English`);
      }
    }
  });
});
