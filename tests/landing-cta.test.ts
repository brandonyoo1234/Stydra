/**
 * The search landing pages send people to a screen that takes what they have.
 *
 * `/pdf-to-flashcards` is headlined "Turn a PDF into flashcards" and its first
 * step reads "Upload the PDF — Drag it in". `/youtube-to-notes` asks for a
 * video link. Both pointed their main button at `/try`, which is one textarea:
 * no file picker, no URL field. Someone arriving from Google holding the exact
 * thing the headline named landed on the one screen in the product that cannot
 * take it — after the page had spent eight hundred words persuading them.
 *
 * Nothing failed loudly. The pages rendered, the demo worked, and the closing
 * copy had already been reworded to ask for "a few paragraphs from it" pasted
 * in by hand — the page apologising for its own button rather than changing it.
 *
 * The fix routes those two at `/upload`, which takes files and links, via
 * `/auth?redirect=/upload` since it is behind the gate. That made a second bug
 * load-bearing: `/auth` answered a signup with `redirect ?? "/onboarding"`, so
 * any link carrying a `?redirect=` created an account with no username — the
 * key the friends list, the leaderboard and shared packs all use. It had gone
 * unnoticed because `/claim` was the only such link and handles onboarding
 * itself. `signupDestination` now honours both, and these tests cover the join
 * between the two halves: the button, the redirect it carries, the vetting that
 * redirect has to survive, and the screen it finally opens.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { safeInternalPath, signupDestination } from "../lib/safe-path";
import { UPLOAD_MODES, uploadHref, uploadModeFrom } from "../lib/upload-mode";
import { signupPath } from "../lib/auth-intent";
import { UPLOAD_ACCEPT } from "../lib/upload-file-kind";
import { IMAGE_ACCEPT } from "../lib/image-mime";

const ROOT = join(import.meta.dirname, "..");
const src = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

const USE_CASE = "components/UseCasePage.tsx";
const useCase = src(USE_CASE);

/** The pages that render UseCasePage, and the input each one's headline names. */
const PAGES = [
  { path: "/free-flashcard-maker", file: "app/free-flashcard-maker/page.tsx" },
  { path: "/pdf-to-flashcards", file: "app/pdf-to-flashcards/page.tsx" },
  { path: "/youtube-to-notes", file: "app/youtube-to-notes/page.tsx" },
];

type Cta = { href: string; label: string };
type Hero = { primary: Cta; secondary: Cta; note: string };

/**
 * The real button table, lifted out of the component and evaluated.
 *
 * Restating it here would leave these tests agreeing with a copy — which is how
 * a page ends up promising one thing in its headline and offering another in
 * its button. Compiled from the actual source, so a table rewritten to point
 * somewhere else either fails to extract or is caught by the assertions below.
 */
function compileHero(): Record<string, Hero> {
  const grab = (re: RegExp, what: string) => {
    const m = useCase.match(re);
    assert.ok(m, `${what} moved — these tests no longer read the real buttons`);
    return m[0];
  };
  const code = [
    grab(/function signUpFor\(mode: UploadMode\): Cta\["href"\] \{[\s\S]*?\n\}/, "signUpFor"),
    grab(/const HERO: Record<UseCaseInput, \{[^}]*\}> = \{[\s\S]*?\n\};/, "HERO"),
    "return HERO;",
  ].join("\n");
  // Type annotations are all that's stripped; `new Function` parses JS. The
  // real `uploadHref` and `signupPath` are handed in rather than reimplemented,
  // so the ?mode= the buttons carry is the one /upload is actually read with,
  // and the mark on the front of the link is the one /auth is actually read
  // with — these four pages are read by somebody who has never heard of us.
  const js = code
    .replace(/function signUpFor\(mode: UploadMode\): Cta\["href"\]/, "function signUpFor(mode)")
    .replace(/const HERO: Record<UseCaseInput, \{[^}]*\}> =/, "const HERO =");
  return new Function("uploadHref", "signupPath", js)(uploadHref, signupPath) as Record<string, Hero>;
}

const HERO = compileHero();

/** The path `/auth` would actually navigate to, given one of our own links. */
function afterSignIn(href: string): string | null {
  const q = href.indexOf("?");
  if (q === -1) return null;
  return safeInternalPath(new URLSearchParams(href.slice(q + 1)).get("redirect"));
}

// ── the screen each button opens can take what the headline asked for ──────

test("the demo takes text and a photograph and nothing else, which is the whole reason for this file", () => {
  // Every assertion below rests on this: HERO leads with a signup exactly where
  // the headline names something the demo cannot accept.
  //
  // PREMISE UPDATED 2026-09-07: it grew a file picker. `type="file"` used to
  // stand for "text only" and now says nothing, so what replaces it is the
  // narrower claim the buttons actually rest on — the picker offers images and
  // only images, and a PDF or a link still has nowhere to go on that screen.
  // A demo that could take a PDF would make /pdf-to-flashcards' primary button
  // wrong, and this is what says so.
  const tryPage = src("app/try/page.tsx");
  assert.match(tryPage, /accept=\{IMAGE_ACCEPT\}/, "/try's picker filters on something else now — revisit HERO");
  assert.ok(!IMAGE_ACCEPT.split(",").some((t) => t.includes("pdf")), "the demo's own picker offers PDFs — revisit HERO");
  assert.doesNotMatch(tryPage, /UPLOAD_ACCEPT/, "/try offers documents now — revisit HERO");
  assert.doesNotMatch(tryPage, /extract-youtube/, "/try takes links now — revisit HERO");
  assert.match(tryPage, /<textarea/, "/try no longer takes pasted text either");
});

test("/upload is the screen that takes a file and a link", () => {
  const upload = src("app/upload/page.tsx");
  assert.match(upload, /type="file"/, "the page the file CTAs point at can't open a file");
  // Two halves, because the attribute is derived — see lib/image-mime.ts. The
  // list is what says PDFs are offered; the attribute is what says the input is
  // given the list rather than a second copy of it that can disagree. The list
  // moved to lib/upload-file-kind.ts, where the answer to "can this screen take
  // it" already lived — the offer used to be made in one file and kept in
  // another, which is how `.pdf` came to be offered by a screen that could not
  // recognise one.
  assert.ok(UPLOAD_ACCEPT.split(",").includes(".pdf"), "the file input no longer offers PDFs");
  assert.match(upload, /accept=\{UPLOAD_ACCEPT\}/, "the file input filters on something else now");
  assert.match(upload, /extract-youtube/, "the page the link CTA points at can't take a link");
  assert.ok(
    existsSync(join(ROOT, "app/api/extract-youtube/route.ts")),
    "the YouTube CTA leads to a page calling an endpoint that doesn't exist",
  );
});

test("a page whose headline names a file or a link never leads with the demo", () => {
  // The defect, stated directly. `/try` may still be offered — second, as the
  // thing needing no account — but it cannot be the button that keeps a promise
  // it is unable to keep.
  for (const input of ["pdf", "youtube"] as const) {
    const hero = HERO[input];
    assert.ok(hero, `HERO has no entry for ${input}`);
    assert.notEqual(
      hero.primary.href,
      "/try",
      `the ${input} pages lead with a screen that has no way to accept a ${input}`,
    );
    assert.equal(
      afterSignIn(hero.primary.href),
      `/upload?mode=${input}`,
      `the ${input} pages' main button doesn't end up on the tab that takes a ${input}`,
    );
    assert.equal(hero.secondary.href, "/try", `${input} stopped offering the no-account demo at all`);
  }
});

test("the notes page still leads with the demo, because there the demo is the promise", () => {
  // Pasted text is exactly what /try takes, so sending that visitor through a
  // signup instead would be the same mistake pointing the other way.
  assert.equal(HERO.text.primary.href, "/try");
  assert.equal(afterSignIn(HERO.text.secondary.href), "/upload?mode=text");
});

test("every page declares which input its headline promises", () => {
  const declared = new Set(Object.keys(HERO));
  for (const { path, file } of PAGES) {
    const m = src(file).match(/^\s*input: "([^"]+)",/m);
    assert.ok(m, `${path} renders UseCasePage without saying what it asks for`);
    assert.ok(declared.has(m[1]), `${path} declares input "${m[1]}", which HERO has no buttons for`);
  }
  // Both directions: an entry nothing uses is a button pair nobody checked.
  const used = new Set(PAGES.map(({ file }) => src(file).match(/^\s*input: "([^"]+)",/m)?.[1]));
  for (const key of declared) {
    assert.ok(used.has(key), `HERO defines "${key}" but no page uses it`);
  }
});

test("the buttons say what they cost, on the pages where signing up is the cost", () => {
  // "No credit card" was true and beside the point on a page whose real
  // friction is the account. The note has to name it before the click.
  for (const input of ["pdf", "youtube"] as const) {
    assert.match(HERO[input].note, /free account/, `the ${input} note doesn't mention the account`);
    assert.match(HERO[input].note, /no account at all/, `the ${input} note doesn't offer the way around it`);
  }
});

// ── the redirect survives the trip ─────────────────────────────────────────

test("no sign-up link on these pages forgets where the visitor was going", () => {
  // A bare /auth drops someone who came to convert a PDF onto an empty
  // dashboard, one navigation short of the thing they came for.
  //
  // Read off the links the page actually builds, not off the text of the file.
  // Every button goes through `signUpFor`, and since that went through
  // `signupPath` there is no `/auth` left in this source to scan for — a walk
  // that read only literals would have gone quiet here without failing.
  const mentions = Object.keys(HERO)
    .flatMap((input) => [HERO[input].primary.href, HERO[input].secondary.href])
    .filter((href) => href.startsWith("/auth"));
  assert.ok(mentions.length > 0, "these pages no longer link to sign-in at all");
  for (const href of mentions) {
    assert.match(href, /redirect=/, `a link to /auth here carries no ?redirect= — found "${href}"`);
    // And says which of /auth's two jobs it is. The reader of one of these four
    // pages has read eight hundred words from a product they had never heard
    // of; "Welcome back" is the wrong first sentence to end that on.
    assert.match(href, /mode=signup/, `a link to /auth here doesn't say it is a signup — found "${href}"`);
  }
  assert.match(useCase, /return signupPath\(uploadHref\(mode\)\);/);
});

test("the redirect these links carry is one /auth will honour", () => {
  // /auth vets ?redirect= through safeInternalPath and silently drops anything
  // it rejects. A link whose value doesn't survive that would leave the whole
  // fix doing nothing, and would do it without an error anywhere.
  for (const input of Object.keys(HERO)) {
    for (const cta of [HERO[input].primary, HERO[input].secondary]) {
      if (!cta.href.startsWith("/auth")) continue;
      const q = cta.href.slice(cta.href.indexOf("?") + 1);
      const raw = new URLSearchParams(q).get("redirect");
      assert.ok(raw, `${input}'s sign-up link has no redirect to vet`);
      assert.equal(safeInternalPath(raw), raw, `${input}'s redirect is dropped by /auth's own vetting`);
    }
  }
});

// ── the tab the visitor asked for ──────────────────────────────────────────

test("an unrecognised mode falls back to a tab rather than to nothing", () => {
  // /upload renders its body with `mode === "text"`-style checks, so a value
  // matching no tab shows a heading, a row of buttons, and nothing underneath.
  // A stale bookmark or a typo must cost the wrong tab, not an empty form.
  for (const m of UPLOAD_MODES) assert.equal(uploadModeFrom(m), m);
  for (const bad of ["", "TEXT", "pdfs", "video", "text ", null, undefined]) {
    assert.equal(uploadModeFrom(bad), null, `${JSON.stringify(bad)} was accepted as a tab`);
  }
});

test("/upload has a tab for every mode, and a mode for every tab", () => {
  // The two used to be separate declarations of the same three values. A tab
  // added here without a mode is one no link can open; a mode with no tab is a
  // link that opens an empty form.
  const upload = src("app/upload/page.tsx");
  const tabs = [...upload.matchAll(/\{ key: "([^"]+)", label: t\(/g)].map((m) => m[1]);
  assert.deepEqual(tabs.sort(), [...UPLOAD_MODES].sort());
});

test("/upload opens on the tab the link named, from the first paint", () => {
  const upload = src("app/upload/page.tsx");
  // As the initial state, not in an effect: setting it after the first paint
  // shows the wrong tab and then swaps it, and anything typed into that first
  // frame is thrown away with the tab it was typed into.
  assert.match(
    upload,
    /useState<InputMode>\(\s*\(\) => uploadModeFrom\(searchParams\.get\("mode"\)\) \?\? "text",?\s*\)/,
    "/upload no longer reads ?mode= as its opening tab",
  );
  assert.doesNotMatch(
    upload,
    /useEffect\([^)]*setMode\(uploadModeFrom/,
    "the opening tab moved into an effect, which paints the wrong one first",
  );
  // Without a boundary above it, `useSearchParams` fails the production build
  // on a statically rendered page. This is load-bearing, not decoration.
  assert.match(upload, /<Suspense>\s*<UploadForm \/>\s*<\/Suspense>/);
});

test("the mode survives every hop between the landing page and the tab", () => {
  // Four modules and three redirects separate "I have a PDF" from the tab that
  // takes one: the button's href, /auth's vetting, signupDestination's ?next=,
  // and onboarding's replace. Each hop carries the whole path as one parameter
  // of another URL, and each is a place the query could be eaten. Walked here
  // with the real functions rather than asserted a step at a time.
  for (const mode of UPLOAD_MODES) {
    const href = HERO[mode][mode === "text" ? "secondary" : "primary"].href;
    assert.ok(href.startsWith("/auth?"), `${mode}'s account button isn't a sign-up link`);

    // 1. /auth reads ?redirect= and vets it.
    const redirect = safeInternalPath(new URL(`https://x${href}`).searchParams.get("redirect"));
    assert.equal(redirect, uploadHref(mode), `${mode}'s destination is dropped by /auth's vetting`);

    // 2. Signing up hands it to onboarding as ?next= rather than replacing it.
    const next = new URL(`https://x${signupDestination(redirect)}`).searchParams.get("next");
    assert.equal(next, uploadHref(mode), `${mode}'s destination is lost on the way to onboarding`);

    // 3. Onboarding vets it again before replacing, and lands here.
    const landed = safeInternalPath(next);
    assert.ok(landed, `${mode}'s destination is dropped by onboarding's vetting`);
    const opened = uploadModeFrom(new URL(`https://x${landed}`).searchParams.get("mode"));
    assert.equal(opened, mode, `someone who came with a ${mode} opens on the ${opened} tab`);
  }
});

// ── signing up through a redirect still asks for a username ────────────────

test("a redirect no longer costs a new account its username", () => {
  // `redirect ?? "/onboarding"` skipped the username step for every link
  // carrying one — and nothing anywhere asks again. Usernames are what the
  // friends list, the leaderboard and shared packs are keyed on.
  assert.equal(signupDestination(null), "/onboarding");
  assert.equal(signupDestination("/upload"), "/onboarding?next=%2Fupload");
  // Both questions answered, in order: onboarding runs, then the destination.
  const dest = new URL(`https://x${signupDestination("/upload")}`);
  assert.equal(dest.pathname, "/onboarding");
  assert.equal(dest.searchParams.get("next"), "/upload");
});

test("a destination with a query string of its own isn't read as onboarding's", () => {
  // `&` is the character that does the damage: unencoded it ends onboarding's
  // `next` and starts a parameter of its own, so the visitor arrives at a path
  // truncated at the ampersand. A bare `?` inside a value is harmless, which is
  // why it makes a useless test.
  const dest = new URL(`https://x${signupDestination("/pack/9?tab=quiz&card=3")}`);
  assert.equal(dest.searchParams.get("next"), "/pack/9?tab=quiz&card=3");
  assert.equal(dest.searchParams.get("card"), null, "the nested query leaked into onboarding's own params");
});

test("/claim is the one destination that still goes first", () => {
  // /claim saves the pack the visitor arrived with before sending them on to
  // onboarding. Routing it through the form instead puts a form they can
  // abandon in front of a pack that exists only in localStorage.
  assert.equal(signupDestination("/claim"), "/claim");
  assert.match(src("app/claim/page.tsx"), /onboarding/, "/claim stopped continuing to onboarding");
});

test("both signup paths and the Google button use it", () => {
  const auth = src("app/auth/page.tsx");
  // Three call sites: the confirmation email, the immediate push when
  // confirmation is off, and OAuth — which is one button for sign-in and
  // sign-up both, and cannot tell which it is doing.
  assert.equal(
    (auth.match(/signupDestination\(redirect\)/g) ?? []).length,
    3,
    "a signup path stopped going through signupDestination",
  );
  // Wrapped in withReadersLanguage since the link can be opened on a device
  // that has never seen this reader — tests/language-unset.test.ts owns that.
  assert.match(auth, /emailRedirectTo: withReadersLanguage\(`\$\{window\.location\.origin\}\$\{signupDestination\(redirect\)\}`, wanted\)/);
  assert.match(auth, /redirectTo: `\$\{window\.location\.origin\}\$\{signupDestination\(redirect\)\}`/);
  assert.match(auth, /router\.push\(signupDestination\(redirect\)\);/);
  // Sign-IN is untouched: someone who already has a username has no business
  // being sent through onboarding. Which page it lands on instead is not this
  // test's business — tests/auth-destination.test.ts owns that, and pinning the
  // path here is what kept the login landing on the marketing page for a year.
  assert.match(auth, /router\.push\(redirect \?\? "\/[^"]*"\);/, "the log-in path now detours through onboarding");
});

test("onboarding doesn't ask a returning account for a name it already has", () => {
  // Sending everyone through it is only safe because it forwards anyone who is
  // already set up. Without this, Google sign-in — which cannot tell a new
  // account from a returning one — would show every returning student a form
  // asking them to pick a username their own row already holds, which the
  // availability check would then report as taken.
  const onboarding = src("app/onboarding/page.tsx");
  assert.match(onboarding, /readProfile</, "onboarding no longer looks up the existing username");
  assert.match(onboarding, /"username"/);
  // Forwarded to where `namedAccountDestination` says (lib/onboarding-draft.ts):
  // `next`, or the dashboard — and for the one account that has not finished
  // here, a named one with no pack and no `next`, step 2 rather than a
  // redirect. Never the name form: the branch returns either way, before the
  // code that fills it. tests/onboarding-step2-reload.test.ts holds the rule.
  assert.match(
    onboarding,
    /if \(row\?\.username\) \{[\s\S]*?const destination = await namedAccountDestination\(next, \(\) => ownsAnyPack\(supabase, user\.id\)\);\s*if \(destination !== null\) \{ router\.replace\(destination\); return; \}[\s\S]*?setStep\(2\);\s*return;\s*\}/,
    "onboarding stopped forwarding an account that already has a username",
  );
  // And the destination it was handed is honoured after the form too, or the
  // ?next= we now attach is dropped for everybody who fills it in.
  assert.match(onboarding, /const next = safeInternalPath\(searchParams\.get\("next"\)\);/);
  assert.match(onboarding, /if \(next\) \{\s*router\.replace\(next\);/);
});
