/**
 * A recap a Max subscriber was charged for, and whether it is still there
 * after a reload.
 *
 * Podcast Recap is seven a month on the top plan, the audio is the browser's
 * own voice, and so the script is the whole product. It lived in `useState` on
 * /podcast and nowhere else: a reload, or a phone that discarded the tab while
 * it was locked, put the picker back with one fewer left and nothing to play,
 * and the only thing a press on the same pack could mean was "spend another".
 *
 * Two halves. The store: whose recap a key is, which pack it is about, what it
 * refuses to hand back, and what it clears up after itself. And the screen,
 * read as source: the one request that is counted writes the store before
 * anything else can go wrong, and the control that replays a recap is not able
 * to spend one.
 */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

import {
  MAX_KEPT_RECAPS,
  MAX_RECAP_CHARS,
  readRecaps,
  saveRecap,
} from "../lib/podcast-store";
import { scopedKey } from "../lib/user-scope";
import { src, block } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { LOCALES } from "../lib/i18n/config";
import { getDictionary, loadDictionary } from "../lib/i18n";

const USER = "3f2a1c94-77b1-4e0a-9d3c-2b8e1f6a4d05";
const OTHER = "c8e5d0b2-19af-4c76-8a11-5d3e7b0f9c62";
const PACK = 42;
const PREFIX = "stydra-podcast-recap-";
const KEY = scopedKey(PREFIX + PACK, USER)!;
const SCRIPT = "Welcome back. Today: the Krebs cycle, in two minutes. Good luck on the exam.";

/** Node has no Web Storage, and `fail` is how a full disk is spelled. */
function installStorage(): { store: Map<string, string>; fail: (on: RegExp | null) => void } {
  const store = new Map<string, string>();
  let failOn: RegExp | null = null;
  const fake = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (failOn?.test(k)) throw new DOMException("quota", "QuotaExceededError");
      store.set(k, String(v));
    },
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
    key: (i: number) => [...store.keys()][i] ?? null,
    get length() {
      return store.size;
    },
  };
  Object.defineProperty(globalThis, "localStorage", { value: fake, configurable: true });
  return { store, fail: (on) => void (failOn = on) };
}

let storage = installStorage();
beforeEach(() => {
  storage = installStorage();
});

/* ------------------------------------------------------------- the store */

test("a saved recap comes back for the same account and the same pack", () => {
  saveRecap(USER, PACK, { script: SCRIPT, truncated: true }, 1_000);
  assert.deepEqual(readRecaps(USER, [PACK, 7]), {
    [PACK]: { script: SCRIPT, truncated: true, savedAt: 1_000 },
  });
  // And it is still there on the visit after that: reading is not consuming.
  assert.equal(readRecaps(USER, [PACK])[PACK]?.script, SCRIPT);
});

test("the key carries the account, so the next student on this browser has no recap", () => {
  saveRecap(USER, PACK, { script: SCRIPT }, 1_000);
  assert.deepEqual([...storage.store.keys()], [KEY]);
  assert.ok(KEY.endsWith(USER), "the key has to name whose recap it is");
  // Same browser, same pack id, a different account.
  assert.deepEqual(readRecaps(OTHER, [PACK]), {});
  // …and looking did not delete the first student's.
  assert.equal(storage.store.has(KEY), true);
  assert.equal(readRecaps(USER, [PACK])[PACK]?.script, SCRIPT);
});

test("with no account there is nothing to read and nothing is written", () => {
  for (const nobody of [null, undefined, ""]) {
    const kept = saveRecap(nobody, PACK, { script: SCRIPT }, 1);
    assert.equal(kept?.script, SCRIPT, "the screen still gets the entry for this visit");
    assert.deepEqual(readRecaps(nobody, [PACK]), {});
  }
  assert.equal(storage.store.size, 0);
});

test("one pack's recap is not another's", () => {
  saveRecap(USER, 1, { script: "one" }, 10);
  saveRecap(USER, 11, { script: "eleven" }, 20);
  const got = readRecaps(USER, [1, 11, 111]);
  assert.equal(got[1]?.script, "one");
  assert.equal(got[11]?.script, "eleven");
  assert.equal(got[111], undefined);
});

test("a new recap for a pack replaces the old one", () => {
  saveRecap(USER, PACK, { script: "first" }, 10);
  saveRecap(USER, PACK, { script: "second" }, 20);
  assert.equal(storage.store.size, 1);
  assert.equal(readRecaps(USER, [PACK])[PACK]?.script, "second");
});

test("only the script, the flag and the time are written — never the object it was handed", () => {
  const response = { script: SCRIPT, truncated: false, notes: "the whole pack", usage: { tokens: 9 } };
  saveRecap(USER, PACK, response, 5);
  assert.deepEqual(Object.keys(JSON.parse(storage.store.get(KEY)!)).sort(), ["savedAt", "script", "truncated"]);
});

test("an oversize script is not stored, and an empty one is nothing at all", () => {
  const big = "a".repeat(MAX_RECAP_CHARS + 1);
  assert.equal(saveRecap(USER, PACK, { script: big }, 1)?.script.length, MAX_RECAP_CHARS + 1);
  assert.equal(storage.store.size, 0);
  assert.equal(saveRecap(USER, PACK, { script: "a".repeat(MAX_RECAP_CHARS) }, 1) !== null, true);
  assert.equal(storage.store.size, 1);
  storage.store.clear();
  assert.equal(saveRecap(USER, PACK, { script: "   \n" }, 1), null);
  assert.equal(saveRecap(USER, null, { script: SCRIPT }, 1), null);
  assert.equal(storage.store.size, 0);
});

test("what is stored is read back as a recap or not at all, and what isn't one is removed", () => {
  const bad = [
    "{not json",
    "null",
    "42",
    JSON.stringify({ script: 7, savedAt: 1 }),
    JSON.stringify({ script: "", savedAt: 1 }),
    JSON.stringify({ script: SCRIPT }),
    JSON.stringify({ script: SCRIPT, savedAt: "yesterday" }),
    JSON.stringify({ script: "a".repeat(MAX_RECAP_CHARS + 1), savedAt: 1 }),
  ];
  for (const raw of bad) {
    storage.store.set(KEY, raw);
    assert.deepEqual(readRecaps(USER, [PACK]), {}, raw.slice(0, 40));
    assert.equal(storage.store.has(KEY), false, `left behind: ${raw.slice(0, 40)}`);
  }
  // `truncated` is true only when it is the boolean.
  storage.store.set(KEY, JSON.stringify({ script: SCRIPT, savedAt: 1, truncated: "yes" }));
  assert.equal(readRecaps(USER, [PACK])[PACK]?.truncated, false);
});

test("a recap for a pack that is no longer on the list is swept — but only this account's", () => {
  saveRecap(USER, 1, { script: "kept" }, 10);
  saveRecap(USER, 2, { script: "pack deleted" }, 20);
  saveRecap(OTHER, 2, { script: "theirs" }, 30);
  storage.store.set("stydra-study-plan-2::" + USER, "not this module's");
  storage.store.set(PREFIX + "9", JSON.stringify({ script: "from before accounts", savedAt: 1 }));

  assert.deepEqual(Object.keys(readRecaps(USER, [1])), ["1"]);
  assert.deepEqual([...storage.store.keys()].sort(), [
    scopedKey(PREFIX + 1, USER)!,
    scopedKey(PREFIX + 2, OTHER)!,
    "stydra-study-plan-2::" + USER,
  ].sort());
});

test("only the newest few are kept, so one key per pack is not room without a ceiling", () => {
  const ids = Array.from({ length: MAX_KEPT_RECAPS + 3 }, (_, i) => i + 1);
  // Saved oldest first; pack 1 is the oldest.
  for (const id of ids) saveRecap(USER, id, { script: `recap ${id}` }, 1_000 + id);
  const got = readRecaps(USER, ids);
  assert.equal(Object.keys(got).length, MAX_KEPT_RECAPS);
  assert.equal(got[1], undefined);
  assert.equal(got[3], undefined);
  assert.equal(got[4]?.script, "recap 4");
  assert.equal(got[ids.length]?.script, `recap ${ids.length}`);
  assert.equal(storage.store.size, MAX_KEPT_RECAPS);
});

test("storage that refuses is the screen as it was: nothing restored, nothing thrown, the entry still returned", () => {
  storage.fail(/podcast/);
  const kept = saveRecap(USER, PACK, { script: SCRIPT, truncated: true }, 9);
  assert.deepEqual(kept, { script: SCRIPT, truncated: true, savedAt: 9 });
  assert.deepEqual(readRecaps(USER, [PACK]), {});

  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    get() {
      throw new DOMException("blocked", "SecurityError");
    },
  });
  assert.equal(saveRecap(USER, PACK, { script: SCRIPT }, 9)?.script, SCRIPT);
  assert.deepEqual(readRecaps(USER, [PACK]), {});
});

test("a recap remembers the language it was written in", () => {
  const kept = saveRecap(USER, PACK, { script: SCRIPT, lang: "ko-KR" }, 5);
  assert.equal(kept?.lang, "ko-KR");
  assert.equal(JSON.parse(storage.store.get(KEY)!).lang, "ko-KR");
  assert.deepEqual(readRecaps(USER, [PACK])[PACK], { script: SCRIPT, truncated: false, savedAt: 5, lang: "ko-KR" });
});

test("a recap written before there was a language still reads, and has none", () => {
  storage.store.set(KEY, JSON.stringify({ script: SCRIPT, truncated: true, savedAt: 5 }));
  const got = readRecaps(USER, [PACK])[PACK];
  assert.deepEqual(got, { script: SCRIPT, truncated: true, savedAt: 5 });
  assert.equal("lang" in got, false);
});

test("a language that is not a short tag is dropped, and the recap is kept", () => {
  for (const lang of ["k".repeat(500), "en-" + "x".repeat(500), "en" + "-ab".repeat(166), 7, null, { tag: "ko-KR" }, ["ko-KR"], "", "ko KR", "<script>", "ko-KR\n"]) {
    storage.store.set(KEY, JSON.stringify({ script: SCRIPT, truncated: false, savedAt: 5, lang }));
    const got = readRecaps(USER, [PACK])[PACK];
    assert.equal(got?.script, SCRIPT, `the recap itself survives lang=${JSON.stringify(lang).slice(0, 20)}`);
    assert.equal(got?.lang, undefined, JSON.stringify(lang).slice(0, 20));
  }
  // The shapes that are tags, as browsers and this app spell them.
  for (const lang of ["ko-KR", "si_LK", "en", "zh-Hans-CN"]) {
    storage.store.set(KEY, JSON.stringify({ script: SCRIPT, truncated: false, savedAt: 5, lang }));
    assert.equal(readRecaps(USER, [PACK])[PACK]?.lang, lang);
  }
  // And it is not written down either.
  saveRecap(USER, PACK, { script: SCRIPT, lang: "k".repeat(500) }, 6);
  assert.deepEqual(Object.keys(JSON.parse(storage.store.get(KEY)!)).sort(), ["savedAt", "script", "truncated"]);
});

/* ------------------------------------------------------------ the screen */

const PAGE = withoutComments(src("app/podcast/page.tsx"));

/** The body of `function name(…) {…}` on the page. */
function fn(name: string): string {
  const at = PAGE.search(new RegExp(`function\\s+${name}\\s*\\(`));
  assert.notEqual(at, -1, `the page has no function ${name}`);
  return block(PAGE, PAGE.indexOf("{", PAGE.indexOf(")", at)));
}

test("the request that is counted writes the recap down, for this account and this pack, before it is read aloud", () => {
  const body = fn("runGenerateScript");
  const shown = body.indexOf("setScript(data.script)");
  const saved = body.search(/saveRecap\(\s*userId\s*,\s*pack\.id\s*,/);
  const spoken = body.indexOf("speak(data.script, lang)");
  assert.notEqual(shown, -1);
  assert.notEqual(saved, -1, "a successful generate has to call saveRecap(userId, pack.id, …)");
  assert.ok(saved > body.indexOf("/api/podcast"), "saved from the response, not before the request");
  assert.ok(saved < spoken, "written down before the narration, which can throw");
  // And the picker hears about it in the same visit.
  assert.match(body.slice(saved, spoken), /setRecaps\(/);
});

test("the picker is filled from the store, scoped to the account that was just read", () => {
  // Both arguments. The second is the sweep list as well as the filter, so
  // anything but the ids of the rows just loaded — `[]`, say — offers nothing
  // after a reload and deletes every recap the account has.
  const call = /setRecaps\(\s*readRecaps\(\s*userId\s*,\s*rows\.map\(\s*\(\s*(\w+)\s*\)\s*=>\s*\1\.id\s*\)\s*\)\s*\)/.exec(PAGE);
  assert.ok(call, "the page has to call setRecaps(readRecaps(userId, rows.map((p) => p.id)))");
  assert.equal(PAGE.match(/readRecaps\(/g)?.length, 1, "one read of the store, the one checked above");
  // From the same list the picker draws, and after it.
  const listed = PAGE.lastIndexOf("setPacks(rows)", call.index);
  assert.notEqual(listed, -1, "the store is read from the rows the picker was just given");
});

test("a pack with a kept recap is drawn as Listen again beside New recap; one without stays the single button", () => {
  const at = PAGE.search(/if\s*\(\s*recaps\[pack\.id\]\s*\)\s*return\s*\(/);
  assert.notEqual(at, -1, "the row has to branch on recaps[pack.id], and on nothing else");
  const open = PAGE.indexOf("(", PAGE.indexOf("return", at));
  let depth = 0;
  let end = open;
  for (; end < PAGE.length; end++) {
    if (PAGE[end] === "(") depth++;
    else if (PAGE[end] === ")" && --depth === 0) break;
  }
  const row = PAGE.slice(open, end + 1);
  assert.match(row, /onClick=\{\(\) => listenAgain\(pack\)\}/);
  assert.ok(row.includes('t("podcast.listenAgain")'), "the kept-recap row holds the Listen again button");
  assert.ok(row.includes('t("podcast.newRecap")'), "and the New recap one");
  assert.equal(row.match(/<button/g)?.length, 2);
  // Neither label is drawn anywhere else, so that branch is the only way to them.
  for (const label of ['t("podcast.listenAgain")', 't("podcast.newRecap")']) {
    assert.equal(PAGE.split(label).length - 1, 1, label);
  }
  // The row without one comes after it and is still the one button that spends.
  const rest = PAGE.slice(open + row.length, PAGE.indexOf("generating &&", open));
  assert.match(rest, /^\s*;\s*return\s*\(\s*<button key=\{pack\.id\}/);
  assert.equal(rest.includes("listenAgain"), false);
});

test("Listen again opens the player from what is kept and cannot spend a recap", () => {
  const body = fn("listenAgain");
  // What is shown and what is read aloud are the kept script itself — not
  // null, not whatever script was on screen before.
  const kept = /const\s+(\w+)\s*=\s*recaps\[pack\.id\]\s*;/.exec(body)?.[1];
  assert.ok(kept, "listenAgain reads recaps[pack.id]");
  assert.match(body, new RegExp(`if\\s*\\(\\s*!${kept}\\s*\\)\\s*return`), "nothing kept, nothing done");
  assert.deepEqual(body.match(/setScript\([^)]*\)/g), [`setScript(${kept}.script)`]);
  assert.deepEqual(body.match(/setScriptTruncated\([^)]*\)/g), [`setScriptTruncated(${kept}.truncated)`]);
  // In the language it was written in, which is not always the one the
  // interface is in now.
  assert.deepEqual(body.match(/\bspeak\([^)]*\)/g), [`speak(${kept}.script, ${kept}.lang)`]);
  assert.deepEqual(body.match(/setScriptLang\([^)]*\)/g), [`setScriptLang(${kept}.lang ?? null)`]);
  assert.match(body, /setSelectedPack\(pack\)/);
  assert.ok(body.indexOf("stopScript()") !== -1 && body.indexOf("stopScript()") < body.indexOf("speak("), "the old narration is stopped before the kept one starts");
  for (const spend of ["fetch", "generateScript", "runGenerateScript", "countThisMonth", "setPodcastsUsed", "readPackNotes", "supabase", "/api/"]) {
    assert.equal(body.includes(spend), false, `listenAgain reaches for ${spend}`);
  }
  // The control that calls it says so, is not switched off when the month is
  // spent, and sits beside a separate one that is.
  const at = PAGE.indexOf('t("podcast.listenAgain")');
  assert.notEqual(at, -1);
  const button = PAGE.slice(PAGE.lastIndexOf("<button", at), at);
  assert.match(button, /onClick=\{\(\) => listenAgain\(pack\)\}/);
  assert.equal(/disabled|spent|closed/.test(button), false, "replaying is not something the quota takes away");
  const fresh = PAGE.indexOf('t("podcast.newRecap")');
  assert.notEqual(fresh, -1);
  const freshButton = PAGE.slice(PAGE.lastIndexOf("<button", fresh), fresh);
  assert.match(freshButton, /generateScript\(pack\)/);
  assert.match(freshButton, /disabled=\{closed\}/);
  assert.match(PAGE, /const closed = spent \|\| voiceBlock !== null;/);
});

test("going back to the picker keeps the recaps", () => {
  assert.equal(fn("resetAll").includes("setRecaps"), false);
});

test("both labels exist in every language and are not the English ones left behind", async () => {
  const en = getDictionary("en").podcast;
  for (const locale of LOCALES) {
    // `getDictionary` answers in English until the chunk is in memory.
    await loadDictionary(locale);
    const d = getDictionary(locale).podcast;
    for (const key of ["listenAgain", "newRecap"] as const) {
      assert.ok(d[key].trim(), `${locale}.podcast.${key}`);
      if (locale !== "en") assert.notEqual(d[key], en[key], `${locale}.podcast.${key} is still English`);
    }
    assert.notEqual(d.listenAgain, d.newRecap, locale);
  }
});

test("a recap is written down with the language it was asked for in, and replayed in it", () => {
  const body = fn("runGenerateScript");
  assert.match(body, /const lang = speechLang\(locale\);/);
  assert.match(body, /saveRecap\(\s*userId\s*,\s*pack\.id\s*,\s*\{[^}]*\blang\b[^}]*\}\s*\)/);
  assert.match(body, /setScriptLang\(lang\)/);
  // ▶ and ↩ after a stop go through playScript, which has no pack to ask.
  assert.match(fn("playScript"), /speak\(script, scriptLang\)/);
  // And the page's own speak() prefers what it is handed.
  assert.match(PAGE, /lang: lang \|\| speechLang\(locale\)/);
});

test("a device that cannot read the recap aloud is found out before the request that spends one", () => {
  const body = fn("runGenerateScript");
  const check = body.search(/if\s*\(\s*speechPrecheck\(found\.engine, found\.voices, lang\)\s*\)\s*return;/);
  assert.notEqual(check, -1, "runGenerateScript returns when speechPrecheck names a reason");
  assert.match(body, /const found = \{ engine: hasSpeechEngine\(\), voices: await asked \};/);
  const asked = body.indexOf("const asked = loadVoices()");
  assert.ok(asked !== -1 && asked < check);
  for (const spend of ["/api/podcast", "readPackNotes", "setGenerating(true)"]) {
    assert.ok(body.indexOf(spend) > check, `${spend} comes after the device check`);
  }
  // The mount-time answer is kept, not thrown away, and is what the picker
  // and the wall are drawn from.
  assert.match(PAGE, /loadVoices\(\)\.then\(\(voices\) => \{\s*if \(alive\) setDevice\(\{ engine: hasSpeechEngine\(\), voices \}\);/);
  assert.match(PAGE, /const voiceBlock = device \? speechPrecheck\(device\.engine, device\.voices, speechLang\(locale\)\) : null;/);
  assert.match(PAGE, /voiceBlock === "no-voice" \? t\("podcast\.noVoiceHere"\)\s*: voiceBlock === "unsupported" \? t\("podcast\.noAudio"\)\s*: null/);
  assert.match(PAGE, /\{voiceNote && !spent && \(/);
});

test("the device's answer is replaced whenever its voice list changes, not kept from the first one", () => {
  // The rows are disabled from `device`, and runGenerateScript — the only
  // other place that asks — is behind those rows. So the mount effect is the
  // one place a voice that arrives late can be heard about.
  const at = PAGE.indexOf("loadVoices().then(");
  assert.notEqual(at, -1);
  const effect = block(PAGE, PAGE.indexOf("{", PAGE.lastIndexOf("useEffect(", at)));
  assert.match(effect, /const unwatch = watchVoices\(\(voices\) => \{\s*if \(alive\) setDevice\(\{ engine: hasSpeechEngine\(\), voices \}\);\s*\}\);/);
  // Taken off again on the way out, with the flag that stops a late answer.
  assert.match(effect, /return \(\) => \{ alive = false; unwatch\(\); stopSpeaking\(\); \};/);
  // And what closes the rows is still drawn from that state alone.
  assert.match(PAGE, /const closed = spent \|\| voiceBlock !== null;/);
});

test("the wall says it before Max is bought, and is the wall it was when there is nothing to say", () => {
  const at = PAGE.indexOf("<UpgradeWall");
  assert.notEqual(at, -1);
  assert.match(PAGE.slice(at, PAGE.indexOf("/>", at)), /note=\{voiceNote\}/);
  const wall = withoutComments(src("components/UpgradeWall.tsx"));
  assert.match(wall, /note\?: string \| null;/, "the slot is optional");
  assert.match(wall, /\{note && \(\s*<p role="status" data-wall-note[^>]*>\s*\{note\}\s*<\/p>\s*\)\}/);
  assert.equal(wall.split("{note}").length - 1, 1, "drawn once, inside the guard");
  // Above the buttons that spend money, not under them.
  assert.ok(wall.indexOf("data-wall-note") < wall.indexOf("<CheckoutLink"));
});

test("the sentence said before a recap exists does not point at a script below, in any language", async () => {
  const en = getDictionary("en").podcast;
  assert.equal(/script below|full recap/i.test(en.noVoiceHere), false);
  const seen = new Set<string>();
  for (const locale of LOCALES) {
    await loadDictionary(locale);
    const d = getDictionary(locale).podcast;
    assert.ok(d.noVoiceHere.trim(), `${locale}.podcast.noVoiceHere`);
    assert.notEqual(d.noVoiceHere, d.noVoice, `${locale}: the pre-check sentence is the after-the-fact one`);
    if (locale !== "en") assert.notEqual(d.noVoiceHere, en.noVoiceHere, `${locale}.podcast.noVoiceHere is still English`);
    seen.add(d.noVoiceHere);
  }
  assert.equal(seen.size, LOCALES.length);
});
