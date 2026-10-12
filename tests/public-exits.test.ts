/**
 * A link out of a public page must not end at the sign-in form.
 *
 * Three did. /feedback — which the landing page footer links to twice, and
 * which exists so a student locked out of their account has somewhere to write
 * from — had "← Back" and "Back to studying", both pointing at /dashboard. The
 * gate in app/loading-wrapper.tsx bounces /dashboard to /auth, so the way out of
 * the app's one support channel was a sign-in form, and the button promising
 * "studying" delivered it to people who had never studied here.
 *
 * The third was worse. The /invite/[token] failure card — expired link, bad
 * link — carried one control, "Go to dashboard", shown to the one person an
 * invite is ever for: a classmate without an account, because not having one is
 * what being invited means. The page had already read the session into
 * `signedIn` and never asked it.
 *
 * The rule is not "never link to a protected route". It is that a control
 * offering a *way out* has to work for whoever is reading it, and on a public
 * page that includes people with no account. A link that names a destination
 * the reader asked for — "My packs" on a 404 — is a different thing: the gate
 * carries it through /auth?redirect= and signing in lands them where they were
 * going. The exemptions below are all of that second kind, or code that only
 * renders with a session, and each says which.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { PROTECTED_ROUTES, needsSession, backToAppHref, crashExit } from "../lib/protected-routes";
import { LOCALES } from "../lib/i18n/config";
import { loadDictionary, translate } from "../lib/i18n";
import { publicModules, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

type Exit = { file: string; href: string; line: number };

/** Every `href="/…"` literal, on a module that renders somewhere public. */
function protectedExits(): Exit[] {
  const found: Exit[] = [];
  for (const [file, s] of publicModules()) {
    for (const m of s.matchAll(/href="(\/[^"]*)"/g)) {
      const path = m[1].split("?")[0].split("#")[0];
      if (needsSession(path)) {
        found.push({ file, href: m[1], line: s.slice(0, m.index).split("\n").length });
      }
    }
  }
  return found;
}

/**
 * The bare protected links allowed to stay, and why.
 *
 * Keyed by file and listing the exact hrefs reviewed, so adding one to a file
 * already here fails too. An exemption is a sentence somebody wrote after
 * reading the branch it sits in; inheriting it by being in the same file is how
 * it stops being that.
 */
const ALLOWED: Record<string, { hrefs: string[]; why: string }> = {
  // app/claim/page.tsx used to sit here for the /upload on its failure card,
  // excused as "only renders after a session claimed the pack". True, and
  // beside the point: the question this guard asks is whether a signed-out
  // reader gets bounced, and the one that mattered on that control was whether
  // a signed-*in* one had a username yet. It hadn't. The link is a button
  // through `land` now, so there is nothing here to excuse — which is why an
  // exemption is a sentence about one branch and not a licence for the file.
  "app/not-found-view.tsx": {
    hrefs: ["/dashboard"],
    why: "'My packs' beside a 'Back to home' that works for anyone — a destination, and /auth?redirect= carries it",
  },
  // Reached through the wrapper's `import("./ai-tutor-chrome")`, which the
  // walk follows from the root layout — so it comes back public the way the
  // whole shell does, and this is the branch that isn't.
  "app/ai-tutor-chrome.tsx": {
    hrefs: ["/voice-tutor"],
    why: "the tutor sidebar's header link; app/loading-wrapper.tsx mounts the chrome only when loggedIn && plan !== 'free'",
  },
  // The 'done' phase's link is `afterResetPath(search)` now (the vetted
  // destination, else /dashboard), which this walk reads as no literal at all.
  "app/reset-password/page.tsx": {
    hrefs: ["/settings"],
    why: "the 'signedIn' phase, which does not exist without a session",
  },
  "app/share/[share_id]/SharePackView.tsx": {
    hrefs: ["/upload"],
    why: "the signed-in arm of the closing CTA; a reader /api/share reports signed out gets /try instead",
  },
  "app/try/page.tsx": {
    hrefs: ["/upload"],
    why: "the 'you already have an account' strip above the demo, which renders only once getSession has handed back an id",
  },
  // /upgrade left PROTECTED_ROUTES (live#5), so the page a stranger can now
  // read is walked like any other public page. Its one protected exit is the
  // nav, and it is drawn from `userId` — the id the session read handed back —
  // not from the optimistic "nobody has answered yet" state the cards render
  // in. A reader without a session gets the sign-in link in its place.
  "app/upgrade/page.tsx": {
    hrefs: ["/dashboard"],
    why: "the nav's 'My packs', rendered only once getUser has answered with a user id",
  },
  "app/signed-in-home.tsx": {
    // The two /upgrade links — the desktop nav button and the mobile banner
    // row — are not exits any more: /upgrade is public, and this list is only
    // about the ones that end at /auth.
    //
    // /upload four times, all inside the one hero button row and all mutually
    // exclusive at run time. dueCount > 0 renders the quiet "+ New pack" beside
    // "Start review"; `lapsedPack` renders it again beside "Study anyway"; the
    // else branch renders one loud button that is either "Create your first
    // pack" (packsCount === 0 && !loadFailed) or the same "+ New pack" once
    // more. A reader sees one of them, the walk sees all four, and every one of
    // them hangs off dueCount, streak and packsCount — all read from the
    // session's own library.
    //
    // w56: and twice more in the same row, in the branch for a student whose
    // review is done and who owns a pack (`quizPackId`) — "+ New pack" beside
    // "Take a quiz", written once for each order of the two. Still one at a
    // time, still behind the session's own library.
    hrefs: ["/dashboard", "/profile", "/review", "/settings", "/upload", "/upload", "/upload", "/upload", "/upload", "/upload"],
    why: "the signed-in home, which app/landing-page.tsx renders only when there is a session",
  },
};

test("no way out of a public page ends at the sign-in form", () => {
  const byFile = new Map<string, string[]>();
  for (const e of protectedExits()) {
    byFile.set(e.file, [...(byFile.get(e.file) ?? []), e.href].sort());
  }
  const unexplained: string[] = [];
  for (const [file, hrefs] of byFile) {
    const allowed = ALLOWED[file];
    if (!allowed) { unexplained.push(`${file} -> ${hrefs.join(", ")}`); continue; }
    // Not a set comparison: two links to /dashboard is a different page from one.
    if (hrefs.join(",") !== [...allowed.hrefs].sort().join(",")) {
      unexplained.push(`${file} -> ${hrefs.join(", ")} (reviewed: ${allowed.hrefs.join(", ")})`);
    }
  }
  assert.deepEqual(
    unexplained, [],
    "these send a signed-out reader to /auth; if that is right for the branch, say why in ALLOWED",
  );
});

test("the sweep for those links actually finds them", () => {
  // Without this the guard passes loudest when it is broken: a reachability
  // walk that reaches nothing declares every page in the app clean.
  const mods = publicModules();
  const exits = protectedExits();
  // 44 is the number counted the day this was written, not a comfortable
  // guess — a floor set below the real count is a floor that lets the walk
  // lose half the app and still say yes. Adding public pages only raises it.
  assert.ok(mods.size >= 44, `only ${mods.size} public modules found — the import walk stopped resolving`);
  // Exact, and derived: every protected link that exists is one ALLOWED
  // accounts for, so the scan going quiet is arithmetic rather than judgement.
  const reviewed = Object.values(ALLOWED).reduce((n, a) => n + a.hrefs.length, 0);
  assert.equal(exits.length, reviewed, "the href scan and the exemption table disagree about how many there are");
  // The walk has to leave the app screens out, or "public" means "every file".
  assert.ok(!mods.has("app/settings/page.tsx"), "a protected-only page came back public");
  assert.ok(mods.has("app/feedback/page.tsx"), "a public page is missing from the walk");
  assert.ok(mods.has("components/NavLogo.tsx"), "the walk never left app/ into a shared component");
});

test("every exemption still points at a link that exists", () => {
  // A stale entry is an exemption nobody granted, waiting to be inherited.
  const files = new Set(protectedExits().map((e) => e.file));
  assert.deepEqual(
    Object.keys(ALLOWED).filter((f) => !files.has(f)), [],
    "these excuse a link that is no longer there",
  );
});

test("a reader with no account is sent home, not to the sign-in form", () => {
  assert.equal(backToAppHref(true), "/dashboard");
  // Not /auth. The homepage asks the session question itself — landing-page.tsx
  // renders SignedInHome when there is one — so it is the one destination that
  // is right whichever way the caller guessed.
  assert.equal(backToAppHref(false), "/");
  assert.ok(!needsSession(backToAppHref(false)), "the fallback is a route the gate bounces");
});

test("the route list the gate reads is the one this guard reads", () => {
  // The list lived in app/loading-wrapper.tsx and this test would have had to
  // copy it. The wrapper's own docblock is about two lists that stopped
  // agreeing; a third would have been the same mistake wearing a test's hat.
  assert.ok(PROTECTED_ROUTES.length >= 15, "the protected list has been emptied");
  assert.doesNotMatch(
    withoutComments(src("app/loading-wrapper.tsx")), /const PROTECTED_ROUTES\s*=/,
    "the wrapper has its own copy of the list again",
  );
  assert.match(src("app/loading-wrapper.tsx"), /from "@\/lib\/protected-routes"/);
  assert.ok(needsSession("/pack/12"), "a child route of a protected one reads as public");
  assert.ok(!needsSession("/try"), "the free demo reads as protected");
});

test("the support page sends a stranger somewhere that exists", () => {
  const s = src("app/feedback/page.tsx");
  // Twice: the nav and the thank-you card. Both said /dashboard, and this page
  // is linked from the landing footer, so plenty of its readers have no account.
  assert.equal(
    s.match(/backToAppHref\(Boolean\(userId\)\)/g)?.length, 2,
    "one of the two feedback exits still names a route outright",
  );
  assert.doesNotMatch(withoutComments(s), /href="\/dashboard"/, "an exit is still hardcoded");
  // The label moves with the destination: "Back to studying" is a promise to
  // someone with something to go back to.
  assert.match(s, /userId \? t\("feedback\.backToStudying"\) : t\("common\.backHome"\)/);
});

test("a dead invite link leaves the classmate somewhere they can go", () => {
  const s = src("app/invite/[token]/InviteView.tsx");
  assert.match(s, /href=\{backToAppHref\(signedIn\)\}/, "the failure card still names /dashboard outright");
  assert.doesNotMatch(withoutComments(s), /href="\/dashboard"/);
  assert.match(s, /signedIn \? t\("invite\.goToDashboard"\) : t\("common\.backHome"\)/);
});

test("a crash on a public page leaves a stranger somewhere they can go", () => {
  const s = src("app/error.tsx");
  // This boundary renders at whatever route threw, so it is the landing page's
  // error screen, and /try's, and an invite's. Its exemption used to read "'My
  // packs' beside a Retry that works for anyone" — but retry re-renders the
  // segment that just threw (03-file-conventions/error), so for anything
  // deterministic it is this screen again. The 404's exemption, one entry
  // below, says "beside a 'Back to home'". That was the difference.
  assert.match(s, /crashExit\(signedIn\)/, "the crash screen decides its own exit again");
  assert.doesNotMatch(withoutComments(s), /href="\/dashboard"/, "the exit is hardcoded again");
  // The word has to travel with the destination. A link that goes home and
  // still says "My packs" is the same broken promise pointed the other way.
  assert.match(s, /\{t\(exit\.labelKey\)\}/, "the exit's label is written out by hand");
  assert.doesNotMatch(withoutComments(s), /errors\.myPacks/, "one of the two labels is hardcoded");
  // The reader comes from the store, not an effect: react-hooks/set-state-in-effect
  // rejects the effect version, and null-before-hydration is the whole point.
  assert.match(s, /useSyncExternalStore\(subscribeAuthHint, readerNow, readerBeforeAsking\)/);
});

test("the crash screen's exit works for a reader nobody has placed yet", () => {
  // null is the server render and the first paint. It has to answer as the
  // stranger, because the stranger's answer is the one that is right for both.
  for (const hint of [null, false] as const) {
    const exit = crashExit(hint);
    assert.equal(exit.href, "/", `a reader read as ${hint} was sent to ${exit.href}`);
    assert.ok(!needsSession(exit.href), "the crash screen's only exit is a route the gate bounces");
    assert.equal(exit.labelKey, "common.backHome");
  }
  assert.deepEqual(crashExit(true), { href: "/dashboard", labelKey: "errors.myPacks" });
});

test("both words the crash screen can call its exit exist everywhere", async () => {
  // The label is picked at runtime from a guess about the reader, so a key that
  // resolves in English and nowhere else would show as the key itself on the
  // screen that is already the worst one in the app.
  for (const locale of LOCALES) {
    await loadDictionary(locale);
    for (const hint of [null, true, false] as const) {
      const { labelKey } = crashExit(hint);
      assert.notEqual(translate(locale, labelKey), labelKey, `${locale} has no ${labelKey}`);
    }
  }
});

test("the way home is one string, not one per page", () => {
  // It was notFound.backHome, already translated into nine languages. /feedback
  // and /invite want the same words, and a second copy of a string is how two
  // copies of a string stop agreeing.
  const en = src("lib/i18n/dictionaries/en.ts");
  assert.equal(en.match(/^\s+backHome:/gm)?.length, 1, "backHome exists in more than one namespace");
  assert.match(src("app/not-found-view.tsx"), /t\("common\.backHome"\)/, "the 404 kept its own copy");
});
