/**
 * The demo carries the PASTE through signup, or it doesn't offer to.
 *
 * The output half of this funnel has been tested for rounds — a pack is
 * stashed, /claim saves it, and tests/pack-carried.test.ts holds the promise to
 * the write that backs it. The input half landed in Round 6 with nothing on it.
 *
 * It is three links and every one of them fails silently. /try stashes the
 * draft on a keystroke; the refusal panel points at `/upload?draft=try` only
 * when that write is known to have taken; /upload restores the text only when
 * the arrival carries that mark. Rename the mark on one side, drop the boolean,
 * or let the sample paste into the stash, and the visitor makes an account and
 * lands on an empty textarea — which is the exact failure the change was
 * written to stop, back in the same shape, with four gates green over it.
 *
 * So: the round trip, the hour it is bounded to, and the three links as the two
 * pages actually spell them.
 */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { savePendingNotes, readPendingNotes, clearPendingNotes } from "../lib/pending-notes";
import { signupPath } from "../lib/auth-intent";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const NOTES = "Mitochondria make ATP by chemiosmosis across the inner membrane.";

/** The store as a browser that works: writes land, reads give them back. */
function workingStorage(): Map<string, string> {
  const store = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  };
  return store;
}

beforeEach(workingStorage);

// ── what the write reports ────────────────────────────────────────────────

test("a draft that landed reports that it landed", () => {
  assert.equal(savePendingNotes(NOTES), true);
  // Not just the boolean. `true` is what turns the refusal's button into a
  // promise about notes, so it has to mean the notes are readable.
  assert.equal(readPendingNotes(), NOTES);
});

test("a webview that swallows the write is not told it worked", () => {
  // The failure this whole handoff is aimed at: a store that accepts
  // `setItem` and has nothing on the next read. It does not throw, so a
  // try/catch alone would call this a success and send the visitor to an empty
  // form with an explanation of something that never happened.
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: () => null,
    setItem() {},
    removeItem() {},
  };
  assert.equal(savePendingNotes(NOTES), false);
});

test("emptying the box throws yesterday's draft away rather than keeping it", () => {
  assert.equal(savePendingNotes(NOTES), true, "nothing was stashed, so the clear below proves nothing");
  assert.equal(savePendingNotes("   "), false, "blank is not a draft worth carrying");
  assert.equal(readPendingNotes(), null, "the box was cleared and the stash outlived it");
});

// ── how long it is allowed to sit there ───────────────────────────────────

test("a draft older than an hour is gone, and gone from the store too", () => {
  const store = workingStorage();
  assert.equal(savePendingNotes(NOTES), true);
  const [key] = [...store.keys()];
  const raw = JSON.parse(store.get(key)!) as { text: string; savedAt: number };
  store.set(key, JSON.stringify({ ...raw, savedAt: Date.now() - 61 * 60 * 1000 }));
  assert.equal(readPendingNotes(), null, "an hour-old paste came back");
  // Wiped rather than merely refused. This is raw typing in a browser somebody
  // may share; an age check that leaves the text in place bounds what is shown,
  // not what is there.
  assert.equal(store.get(key), undefined, "a stale draft was left in the store");
});

test("a draft with no timestamp is stale, not fresh", () => {
  const store = workingStorage();
  store.set("stydra-pending-notes", JSON.stringify({ text: NOTES }));
  assert.equal(readPendingNotes(), null, "an undated draft was restored");
});

test("what comes back is shape-checked, not trusted", () => {
  const store = workingStorage();
  for (const junk of ["", "{", "null", "[]", '"just a string"', '{"text":42,"savedAt":0}', '{"text":"  ","savedAt":0}']) {
    store.set("stydra-pending-notes", junk);
    assert.equal(readPendingNotes(), null, `${junk} reached a textarea`);
  }
});

/**
 * Last of the behavioural tests, and it has to be: a throwing store latches
 * `storageRefused` inside lib/pending-notes for the rest of the module's life,
 * which is right — a write attempted per keystroke should ask a browser that
 * said no exactly once — and makes every `savePendingNotes` after this one
 * return false. A test declared under here would pass on a stash that never
 * happened.
 */
test("a browser with storage switched off says no instead of throwing", () => {
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem() { throw new Error("denied"); },
    setItem() { throw new Error("denied"); },
    removeItem() { throw new Error("denied"); },
  };
  assert.equal(savePendingNotes(NOTES), false);
  assert.equal(readPendingNotes(), null);
  // And the throw doesn't escape the wipe either, which runs on the press that
  // consumes the draft — inside an effect, where nothing would catch it.
  assert.doesNotThrow(clearPendingNotes);
});

// ── the three links, as the pages spell them ──────────────────────────────

const DEMO = withoutComments(src("app/try/page.tsx"));
const UPLOAD = withoutComments(src("app/upload/page.tsx"));

/**
 * The chain, followed rather than described: the boolean the stash returns, the
 * link it turns on, and the mark that link carries.
 *
 * Anchored at the flag and walked forwards, because /try builds more than one
 * `signupPath("/upload?…")` — the pack-lost handoff is another — and a scan
 * that took the first one it saw would have been reading the wrong link. It
 * was: this helper's first draft passed a mutation that renamed the mark on
 * /upload's side, which is precisely the break it exists to catch.
 */
function draftHandoff(): { flag: string; link: string } {
  const held = /set(\w+)\(savePendingNotes\(/.exec(DEMO);
  assert.ok(held, "the demo stashes the draft without reading whether the stash worked");
  const state = new RegExp(`const \\[(\\w+), set${held[1]}\\] = useState`).exec(DEMO);
  assert.ok(state, `set${held[1]} writes to somewhere this page never reads`);
  const flag = state[1];
  // The destination the flag being true selects, in the href that reads it.
  const chosen = new RegExp(String.raw`href=\{[^}]*\b${flag}\s*\?\s*(\w+)`).exec(DEMO);
  assert.ok(chosen, `nothing on the page links anywhere different when ${flag} is true`);
  const built = new RegExp(String.raw`const ${chosen[1]} = signupPath\("([^"]+)"\)`).exec(DEMO);
  assert.ok(built, `${chosen[1]} is linked but is not a signup path built here`);
  return { flag, link: built[1] };
}

test("the refusal's way out is the paste box, marked as coming from the demo", () => {
  const [path, query] = draftHandoff().link.split("?");
  assert.equal(path, "/upload", "a refused visitor holding notes is sent somewhere with no box");
  const [param, value] = [...new URLSearchParams(query).entries()][0] ?? [];
  assert.ok(param && value, "the link carries no mark for /upload to read");
  // The reader, in the other file, spelled the way that file spells it. This is
  // the seam: two string literals in two files with nothing between them that
  // would notice a rename, and a rename costs the visitor their notes.
  assert.match(
    UPLOAD,
    new RegExp(String.raw`searchParams\.get\("${param}"\)\s*===\s*"${value}"`),
    `/upload doesn't read ?${param}=${value}, so the carried notes arrive at an empty box`,
  );
});

test("the promise is only made to a browser that took the write", () => {
  // A page that stashed and linked unconditionally reads identically to this
  // one on every browser that works, and sends every webview to an empty form
  // with an explanation of something that didn't happen. So: every href that
  // reaches the marked destination has the flag in the condition that picks it.
  const { flag, link } = draftHandoff();
  const uses = [...DEMO.matchAll(/href=\{([^}]*)\}/g)]
    .map((m) => m[1])
    .filter((h) => h.includes(link) || new RegExp(String.raw`\b\w*DRAFT\w*\b`).test(h));
  assert.ok(uses.length > 0, "the marked destination is built and never linked");
  for (const use of uses) {
    assert.ok(use.includes(flag), `a signup link offers to carry the draft without checking ${flag}: ${use}`);
  }
  // And what that call resolves to is a signup that comes back here: there is
  // no account yet, so the walk is /auth then /onboarding, and `redirect` is
  // the only thing on it that remembers where the notes were going.
  const resolved = new URL(signupPath(link), "https://stydra.com");
  assert.equal(resolved.pathname, "/auth", "the draft link no longer starts at the signup form");
  assert.equal(resolved.searchParams.get("redirect"), link, "signup forgets the marked box on the way through");
});

test("the sample never becomes somebody's carried draft", () => {
  // "Use sample notes" fills the box with our paragraph about photosynthesis.
  // Carrying that would land a new account on /upload holding an example — and
  // would overwrite the real paste the same browser was already holding.
  const effect = /useEffect\(\(\) => \{\s*if \(!(\w+) \|\| (\w+) \|\| ([\s\S]{0,80}?)\) return;\s*set\w+\(savePendingNotes\(/.exec(DEMO);
  assert.ok(effect, "the stash is no longer guarded on the way in");
  assert.match(effect[3], /[Ss]ample/, "the sample paste is stashed like a real one");
  assert.match(effect[2], /account/i, "a signed-in student's notes go in a key with no name on it");
});

test("/upload spends the draft it restores once a pack from it has saved, not on sight", () => {
  // It used to be wiped on the same page load that showed it, so a reload, a
  // failed generation or a trip to the pack page and back found an empty box.
  // Now it is spent where the pack is: on every save that comes back with a row.
  // A draft left behind after that refills the box with notes already used.
  assert.match(UPLOAD, /readPendingNotes\(\)/, "/upload never reads the draft");
  const clears = [...UPLOAD.matchAll(/clearPendingNotes\(\)/g)];
  assert.ok(clears.length >= 2, "both save paths no longer spend the draft");
  for (const c of clears) {
    const before = UPLOAD.slice(Math.max(0, c.index - 160), c.index);
    assert.match(before, /setSaved\(true\)/, "the draft is spent somewhere other than a save that landed");
  }
  assert.doesNotMatch(
    UPLOAD,
    /useEffect\(\(\) => \{\s*if \(draftCarried\) clearPendingNotes\(\)/,
    "the draft is wiped the moment it is shown again",
  );
});

test("a demo pack on screen leaves the paste in place", () => {
  // The pack stash used to clear the notes, so the visitor who went on to build
  // the full pack from /upload arrived at an empty box.
  const stash = /if \(hasPack && !accountId && !sampleShown\) \{([\s\S]{0,400}?)\n\s{4}\}/.exec(DEMO);
  assert.ok(stash, "the /try pack stash moved");
  assert.doesNotMatch(stash[1], /clearPendingNotes/, "showing a pack throws the notes away");
});

test("the demo pack's bridge opens /upload asking for the draft", () => {
  // Two presses carry this label now: the bridge under a demo pack, and the
  // offer's first-pack button (ProOffer, `firstFree`). Both promise a pack from
  // the same notes, so both have to ask for the same draft.
  const PACK = withoutComments(src("app/pack/[id]/page.tsx"));
  const bridges = [...PACK.matchAll(/<Link href="([^"]+)"[^>]*>\s*\{t\("pack\.demoBridgeCta"\)\}/g)];
  assert.ok(bridges.length >= 2, `only ${bridges.length} link(s) carry the bridge label — one moved`);
  for (const bridge of bridges) assert.equal(bridge[1], "/upload?draft=try");
});
