/**
 * The tutor that answered without the material it is sold on.
 *
 * `useAITutor` read the student's packs and dropped the error:
 *
 *   const { data } = await supabase.from("packs").select(...)
 *   setPacks(coerceStoredPacks(data));
 *
 * supabase-js reports a failed read in `error` rather than by throwing, so a
 * timeout, an expired token or a policy change left `packs` at `[]` — and the
 * tutor kept working. It answered fluently, from general knowledge, about
 * nothing the student had uploaded. The header underneath its name read "Ask
 * me anything", which is the exact string shown to somebody who genuinely has
 * no packs, so there was nothing on screen to tell the two apart.
 *
 * That is the difference between the product and a chatbot, and it is what the
 * Pro plan is for. It has to be visible when it's missing, and it has to be
 * retryable — the read happens once, when the tutor is first opened
 * (tests/tutor-lazy-library.test.ts), and nothing else ever repeats it.
 *
 * "Visible" was doing too much work: the warning arrived as a red line where a
 * grey one had been, with nothing said, in the header of a panel the student
 * had just opened to type into. So it is announced too.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { withoutComments } from "./strip-comments";
import en from "../lib/i18n/dictionaries/en";
import si from "../lib/i18n/dictionaries/si";
import es from "../lib/i18n/dictionaries/es";
import fr from "../lib/i18n/dictionaries/fr";
import pt from "../lib/i18n/dictionaries/pt";
import de from "../lib/i18n/dictionaries/de";
import hi from "../lib/i18n/dictionaries/hi";
import zh from "../lib/i18n/dictionaries/zh";
import ja from "../lib/i18n/dictionaries/ja";
import ko from "../lib/i18n/dictionaries/ko";

const ROOT = join(import.meta.dirname, "..");
const LOCALES = { en, si, es, fr, pt, de, hi, zh, ja, ko };
const src = readFileSync(join(ROOT, "app/ai-tutor-chrome.tsx"), "utf8");
/** Same file with the prose taken out — the docblocks below name these symbols. */
const code = withoutComments(src);

/** The body of `loadPacks`, where the read and its error live. */
const loadPacks = (() => {
  const start = src.indexOf("async function loadPacks()");
  assert.ok(start > 0, "loadPacks was renamed — this whole file is about it");
  return src.slice(start, src.indexOf("loadPacks();", start));
})();

test("the packs read looks at its error", () => {
  // The defect in one line. Destructuring only `data` is how it went unnoticed:
  // nothing throws, nothing logs, and the screen renders its empty state.
  assert.match(
    loadPacks,
    /const \{ rows, complete, error \} = await readOwnedAndShared<[\s\S]*?supabase\.from\("packs"\)/,
    "the read that feeds the tutor is back to a bare query it doesn't check",
  );
  assert.match(loadPacks, /if \(error \|\| !complete\)/,
    "the error must change what happens next, and so must a page that never finished");
});

test("a failed read is recorded rather than treated as an empty library", () => {
  const guard = loadPacks.slice(loadPacks.indexOf("if (error || !complete)"));
  assert.match(guard, /setPacksFailed\(true\)/);
  // And it must stop there — falling through would overwrite whatever packs a
  // previous successful read had loaded with an empty list.
  assert.match(guard.slice(0, guard.indexOf("}")), /return \[\];/,
    "and hand back the empty library, since a turn now waits for this read");
});

test("a later success clears the warning", () => {
  // Otherwise one flaky read leaves the header saying the material is
  // unreachable for as long as the tab stays open.
  assert.match(loadPacks, /setPacksFailed\(false\);\s*\n\s*setPacks\(/);
  // And what it stored is what it hands back, because a turn is now built from
  // the return value rather than from the state it sets. Two sources for one
  // library is one of them being wrong.
  assert.match(loadPacks, /setPacks\(loaded\);\s*\n\s*return loaded;/);
});

test("a turn is built from the read, not from the state it will land in", () => {
  // The third way this tutor answers without the student's material, and the
  // only one with no failure anywhere in it: the read simply hasn't finished.
  // It is four steps deep — a dynamic import of the client, `getUser`, the plan
  // check, then the packs — and the panel is typeable the moment the splash
  // clears. A question asked in that window was built from `packs` at its
  // initial `[]`, so the tutor answered from general knowledge with the header
  // still showing the grey "Ask me anything" line. Identical, from the
  // student's chair, to the failure the rest of this file is about.
  assert.match(
    code, /const load = loadPacks\(\);\s*\n\s*packsRef\.current = load;/,
    "the load has to be kept, not just started",
  );

  const send = code.indexOf("async function runSendMessageText(");
  assert.ok(send > 0, "runSendMessageText was renamed");
  const upTo = code.indexOf('fetchWithDeadline("/api/chat"', send);
  assert.ok(upTo > send, "the turn no longer goes to /api/chat");
  assert.match(
    code.slice(send, upTo), /const library = await libraryRead\(\)/,
    "the turn is sent without waiting for the library it claims to be answering from",
  );
  // The read waits for the tutor to be opened now, so a turn can arrive before
  // one exists. What it waits for is still the kept load when there is one —
  // and never an empty list handed back because there is not.
  const read = code.slice(code.indexOf("function libraryRead("), send);
  assert.match(read, /if \(packsRef\.current\) return packsRef\.current;/, "the turn no longer waits for the read in flight");
  assert.doesNotMatch(read, /return \[\]|resolve\(\[\]\)/, "a turn sent before the read began is answered from nothing");

  // And it has to send what it waited for. Awaiting the read and then reading
  // state anyway is the same bug with a delay in front of it.
  const body = code.slice(code.indexOf("body: JSON.stringify", upTo));
  const line = body.slice(0, body.indexOf("\n"));
  assert.match(line, /trimPacksForTutor\(library,/);
  assert.doesNotMatch(line, /trimPacksForTutor\(packs,/);
});

// ── the student can see it, and can do something about it ─────────────────
test("both layouts show the warning", () => {
  // The desktop sidebar and the mobile sheet are separate render trees over
  // one hook. The sheet had no subtitle at all, so on a phone — where most of
  // this app is used — there was nowhere for it to appear.
  const uses = src.match(/tutor\.packsUnavailable/g) ?? [];
  assert.equal(uses.length, 2, "the desktop sidebar and the mobile sheet");
});

test("the warning is a retry, not just a notice", () => {
  // The read runs once, on the first open. Without this the only cure is a full reload,
  // which a student has no reason to think would help.
  assert.match(src, /const retryPacks = useCallback\(\(\) => setPacksKey\(\(k\) => k \+ 1\), \[\]\)/);
  assert.match(src, /\}, \[packsKey, wanted\]\)/, "the effect must actually depend on the key");
  const buttons = src.match(/onClick=\{retryPacks\}/g) ?? [];
  assert.equal(buttons.length, 2, "both layouts");
});

test("the warning is said out loud, not just coloured red", () => {
  // The tutor answering without the student's material is the one thing this
  // header exists to say, and it swapped itself in silently: a red line where a
  // grey one was, which is nothing at all to a student who isn't looking at the
  // header of a panel they were about to type into.
  const regions = [...code.matchAll(/<div role="status">/g)];
  assert.equal(regions.length, 2, "the desktop sidebar and the mobile sheet");

  for (const m of regions) {
    // Mounted whether or not it has anything in it. `{packsFailed && <div
    // role="status">…}` inserts a region with its text already inside, which is
    // announced inconsistently across screen readers and reads in source
    // exactly like the version that works.
    const before = code.slice(code.lastIndexOf("\n", m.index), m.index);
    assert.doesNotMatch(before, /&&/, "the region itself must not be conditional");
    // And the message is what's conditional.
    assert.match(
      code.slice(m.index, m.index + 400),
      /^<div role="status">\s*\{packsFailed && \(/,
      "the region has to start empty and gain the warning",
    );
  }

  // The success line stays outside it. A library that loaded is not news, and
  // inside the region it would be read out on every page in the app.
  const success = code.indexOf("tutor.packsLoaded");
  assert.ok(success > 0, "the loaded-library line is still there");
  assert.ok(
    code.lastIndexOf("</div>", success) > code.lastIndexOf('<div role="status">', success),
    "a loaded library must not be announced",
  );
});

test("the warning does not read like an empty library", () => {
  // The whole point: these two states looked identical, and one of them is
  // our fault.
  for (const [name, dict] of Object.entries(LOCALES)) {
    // `unknown` first: the namespace holds plural nodes as well as strings now,
    // and the three keys this test reads are all plain sentences.
    const tutor = dict.tutor as unknown as Record<string, string>;
    assert.equal(typeof tutor.packsUnavailable, "string", `${name} has no tutor.packsUnavailable`);
    assert.notEqual(tutor.packsUnavailable, tutor.askMeAnything, name);
    assert.doesNotMatch(tutor.packsUnavailable, /\{\w+\}/, `${name}: nothing supplies a variable here`);
  }
});

// ── one library, one conversation ─────────────────────────────────────────
/**
 * Both surfaces are mounted at once — LoadingWrapper renders them under one
 * condition and CSS picks which is visible — and each used to call useAITutor()
 * for itself. So every hard load of every signed-in screen on a paid plan ran
 * the loader above twice: two getUser calls, two plan reads, and two reads of
 * `packs` including `flashcards`, which is the text of every card the student
 * owns. Fetched twice, to send fifteen cards a pack.
 *
 * Two states is also two conversations, which is the part a student sees: a
 * question asked in the sheet was not in the sidebar, so crossing the md
 * breakpoint showed an empty tutor and read as the thread being erased.
 */
test("the student's library is loaded once, not once per surface", () => {
  const calls = code.match(/=\s*useAITutor\(\)/g) ?? [];
  assert.equal(calls.length, 1, "one caller: AITutorChrome, which owns both surfaces");
  assert.match(code, /function AITutorChrome\(/);
});

test("both surfaces are handed that one state instead of building their own", () => {
  for (const surface of ["AISidebar", "MobileAISheet"]) {
    const at = code.indexOf(`function ${surface}(`);
    assert.ok(at > 0, `${surface} was renamed`);
    // To the `}) {` that opens the body — every `)` before it is inside an
    // arrow type and is followed by `=>`, not by the brace.
    const head = code.slice(at, code.indexOf(") {", at) + 3);
    assert.match(head, /tutor: AITutor;/, `${surface} must take the shared state`);
    // Rendered by the one component that holds it, so there is nowhere else a
    // second copy could come from.
    assert.match(code, new RegExp(`<${surface} tutor=\\{tutor\\}`));
  }
});

test("each surface follows the conversation with its own anchor", () => {
  // One ref on two rendered divs is last-write-wins: React would point it at
  // whichever mounted last, and the visible list would stop scrolling.
  const anchors = code.match(/=\s*useScrollAnchor\(/g) ?? [];
  assert.equal(anchors.length, 2, "the desktop sidebar and the mobile sheet");
  const divs = code.match(/ref=\{bottomRef\}/g) ?? [];
  assert.equal(divs.length, 2, "one anchor element each");
  const shared = code.slice(code.indexOf("return { ...speech,"));
  assert.doesNotMatch(shared.slice(0, shared.indexOf("\n")), /bottomRef/,
    "the anchor belongs to the surface, not to the state behind both of them");
});

test("the surface that isn't on screen doesn't chase the conversation", () => {
  const at = code.indexOf("function useScrollAnchor(");
  assert.ok(at > 0, "useScrollAnchor was renamed");
  const body = code.slice(at, code.indexOf("\n}", at));
  // `active` is the caller saying this surface is the visible one; the layout
  // check is the same question for the one CSS has set to display:none.
  assert.match(body, /if \(!active \|\| !el \|\| el\.getClientRects\(\)\.length === 0\) return;/);
  assert.match(body, /\}, \[dep, active\]\)/);
  // And each surface has to name the condition that makes it the visible one.
  // A constant `true` satisfies every shape check above and switches the guard
  // straight back off.
  // The rail also stands down for a conversation put back after a reload
  // (tests/tutor-store.test.ts); `!collapsed` still has to lead the condition.
  assert.match(code, /useScrollAnchor\(messages, !collapsed(?: && messages !== restored)?\)/,
    "the sidebar renders no list at all while collapsed");
  assert.match(code, /useScrollAnchor\(messages, open\)/,
    "the sheet stays mounted and merely translated away while closed");
});

test("closing the sheet doesn't re-subscribe its Escape handler on every keystroke", () => {
  // The sheet lists onClose as a dependency, so an inline arrow tore the
  // listener down and re-added it on each render — including each character
  // typed into the tutor, since the whole chrome renders on `input`. The
  // sheet's open state stayed in app/loading-wrapper.tsx when the chrome was
  // split out of it — the `open-ai-tutor` event app/signed-in-home.tsx sends
  // opens it from outside the chrome — so the stable callback is made there
  // and handed down, and the chrome has to pass it to the sheet as it is
  // rather than wrap it in an arrow of its own.
  const wrapper = withoutComments(readFileSync(join(ROOT, "app/loading-wrapper.tsx"), "utf8"));
  assert.match(wrapper, /const closeMobileSheet = useCallback\(\(\) => setMobileSheetOpen\(false\), \[\]\)/);
  assert.match(wrapper, /onCloseSheet=\{closeMobileSheet\}/);
  assert.match(code, /<MobileAISheet [^>]*onClose=\{onCloseSheet\}/);
});
