/**
 * The subject a stranger typed into /try's topic box, and /upload's topic
 * field on the far side of the signup.
 *
 * A visitor with no notes types "The causes of the French Revolution", gets
 * six cards, makes an account to keep them, and the claimed pack's offer sends
 * them to /upload?draft=try to build the full one. That address read only the
 * notes draft, so they landed on an empty notes box holding nothing to paste.
 * lib/try-topic.ts carries the subject, and the type check sees none of what
 * matters about the hop:
 *
 *  - nobody pressed Build. Onboarding's `?draft=topic` starts a pack because
 *    its student did; this one was typed before there was an account, and a
 *    pack is a third of a free month. It fills a field and stops;
 *  - it is the device's, written with no account to name, so it is bounded the
 *    way the notes draft is: an hour, and read only by an arrival carrying the
 *    demo's own mark;
 *  - notes that came through the same signup win, because a pack from their
 *    notes is about their class;
 *  - the last press on /try is the one that counts, and only a stranger's;
 *  - it is their own words, so it never rides in an address;
 *  - "I have notes to paste" on the sample's summary goes to the same mark,
 *    and a student who has said notes is not shown the topic field: the press
 *    takes the subject away, and leaves carried notes alone.
 *
 * The first half runs the module against a fake store. The second reads the
 * two screens, because "only under the mark" and "never starts" are facts
 * about where a call sits.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  TRY_TOPIC_KEY, TRY_TOPIC_MAX_AGE_MS,
  saveTryTopic, readTryTopic, clearTryTopic, tryTopicOnArrival, choseNotes,
} from "../lib/try-topic";
import { TOPIC_MAX_CHARS } from "../lib/notes-limits";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem"> & { map: Map<string, string> };

function memoryStorage(): Store {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => { map.set(k, String(v)); },
    removeItem: (k: string) => { map.delete(k); },
  };
}

const NOW = Date.UTC(2026, 9, 5, 12, 0, 0);
const SUBJECT = "The causes of the French Revolution";

// ── The module ───────────────────────────────────────────────────────────────

test("a subject kept at the press comes back, and is still there for a reload", () => {
  const storage = memoryStorage();
  assert.equal(saveTryTopic(SUBJECT, { storage, now: NOW }), true);
  assert.deepEqual(JSON.parse(storage.map.get(TRY_TOPIC_KEY)!), { topic: SUBJECT, savedAt: NOW });
  assert.equal(TRY_TOPIC_KEY, "stydra-try-topic");
  // Read, not taken: /upload reloaded finds it again.
  assert.equal(readTryTopic({ storage, now: NOW + 60_000 }), SUBJECT);
  assert.equal(readTryTopic({ storage, now: NOW + 120_000 }), SUBJECT);
  assert.ok(storage.map.has(TRY_TOPIC_KEY));
});

test("it is kept trimmed, as the route was sent it", () => {
  const storage = memoryStorage();
  assert.equal(saveTryTopic(`  ${SUBJECT}\n`, { storage, now: NOW }), true);
  assert.equal(readTryTopic({ storage, now: NOW }), SUBJECT);
});

test("after an hour it is not offered, and is removed", () => {
  const storage = memoryStorage();
  saveTryTopic(SUBJECT, { storage, now: NOW });
  assert.equal(TRY_TOPIC_MAX_AGE_MS, 60 * 60 * 1000);
  assert.equal(readTryTopic({ storage, now: NOW + TRY_TOPIC_MAX_AGE_MS }), SUBJECT);
  assert.equal(readTryTopic({ storage, now: NOW + TRY_TOPIC_MAX_AGE_MS + 1 }), null);
  assert.equal(storage.map.has(TRY_TOPIC_KEY), false);
});

test("one from a clock that has since gone backwards is not offered", () => {
  const storage = memoryStorage();
  saveTryTopic(SUBJECT, { storage, now: NOW });
  assert.equal(readTryTopic({ storage, now: NOW - 1 }), null);
  assert.equal(storage.map.has(TRY_TOPIC_KEY), false);
});

test("a subject the route would refuse is not kept, and takes the last one with it", () => {
  for (const bad of ["", " ", "a", "x".repeat(TOPIC_MAX_CHARS + 1)]) {
    const storage = memoryStorage();
    saveTryTopic(SUBJECT, { storage, now: NOW });
    assert.equal(saveTryTopic(bad, { storage, now: NOW }), false);
    assert.equal(readTryTopic({ storage, now: NOW }), null, JSON.stringify(bad.slice(0, 5)));
  }
  // The longest the route takes is kept whole.
  const storage = memoryStorage();
  assert.equal(saveTryTopic("x".repeat(TOPIC_MAX_CHARS), { storage, now: NOW }), true);
  assert.equal(readTryTopic({ storage, now: NOW })?.length, TOPIC_MAX_CHARS);
});

test("a later press replaces the earlier subject; clearing removes it", () => {
  const storage = memoryStorage();
  saveTryTopic(SUBJECT, { storage, now: NOW });
  saveTryTopic("Enzyme kinetics", { storage, now: NOW + 1000 });
  assert.equal(readTryTopic({ storage, now: NOW + 2000 }), "Enzyme kinetics");
  clearTryTopic({ storage });
  assert.equal(readTryTopic({ storage, now: NOW + 2000 }), null);
  assert.equal(storage.map.size, 0);
});

test("what is under the key but is not a subject reads as nothing and is removed", () => {
  const junk = [
    "not json", "null", "42", "[]", "\"Photosynthesis\"",
    JSON.stringify({ topic: SUBJECT }),                                  // no time: age unknown
    JSON.stringify({ topic: SUBJECT, savedAt: "now" }),
    JSON.stringify({ topic: SUBJECT, savedAt: null }),
    JSON.stringify({ topic: 7, savedAt: NOW }),
    JSON.stringify({ topic: { toString: "x" }, savedAt: NOW }),
    JSON.stringify({ topic: "a", savedAt: NOW }),                        // under the route's floor
    JSON.stringify({ topic: "x".repeat(TOPIC_MAX_CHARS + 1), savedAt: NOW }), // a lecture, not a subject
    JSON.stringify({ text: SUBJECT, savedAt: NOW }),                     // the notes draft's shape
  ];
  for (const raw of junk) {
    const storage = memoryStorage();
    storage.setItem(TRY_TOPIC_KEY, raw);
    assert.equal(readTryTopic({ storage, now: NOW }), null, raw.slice(0, 40));
    assert.equal(storage.map.has(TRY_TOPIC_KEY), false, raw.slice(0, 40));
  }
});

test("a store that throws, keeps nothing, or is not there never throws at the caller", () => {
  const throwing = {
    getItem: () => { throw new Error("SecurityError"); },
    setItem: () => { throw new Error("QuotaExceededError"); },
    removeItem: () => { throw new Error("SecurityError"); },
  };
  assert.equal(saveTryTopic(SUBJECT, { storage: throwing, now: NOW }), false);
  assert.equal(readTryTopic({ storage: throwing, now: NOW }), null);
  assert.doesNotThrow(() => clearTryTopic({ storage: throwing }));
  assert.doesNotThrow(() => saveTryTopic("", { storage: throwing }));
  // A webview that takes the write into a store that is not there.
  const hollow = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  assert.equal(saveTryTopic(SUBJECT, { storage: hollow, now: NOW }), false);
  // A server render, a blocked context.
  assert.equal(saveTryTopic(SUBJECT, { storage: null, now: NOW }), false);
  assert.equal(readTryTopic({ storage: null, now: NOW }), null);
  assert.doesNotThrow(() => clearTryTopic({ storage: null }));
  // And left to itself off a browser, where there is no localStorage at all.
  assert.equal(readTryTopic(), null);
  assert.equal(saveTryTopic(SUBJECT), false);
});

test("left to itself it uses the device's localStorage, the store the signup walk keeps", () => {
  const device = memoryStorage();
  const tab = memoryStorage();
  const g = globalThis as { localStorage?: unknown; sessionStorage?: unknown };
  const before = { l: Object.getOwnPropertyDescriptor(g, "localStorage"), s: Object.getOwnPropertyDescriptor(g, "sessionStorage") };
  Object.defineProperty(g, "localStorage", { value: device, configurable: true });
  Object.defineProperty(g, "sessionStorage", { value: tab, configurable: true });
  try {
    assert.equal(saveTryTopic(SUBJECT), true);
    assert.ok(device.map.has(TRY_TOPIC_KEY));
    assert.equal(tab.map.size, 0);
    assert.equal(readTryTopic(), SUBJECT);
    clearTryTopic();
    assert.equal(device.map.size, 0);
  } finally {
    if (before.l) Object.defineProperty(g, "localStorage", before.l); else delete g.localStorage;
    if (before.s) Object.defineProperty(g, "sessionStorage", before.s); else delete g.sessionStorage;
  }
});

// ── What /upload does with it ────────────────────────────────────────────────

test("only the demo's own mark reads it, and without the mark the store is not touched", () => {
  const storage = memoryStorage();
  saveTryTopic(SUBJECT, { storage, now: NOW });
  let reads = 0;
  const read = () => { reads++; return readTryTopic({ storage, now: NOW }); };
  assert.equal(tryTopicOnArrival({ draftMark: "try", notesCarried: null, read }), SUBJECT);
  assert.equal(reads, 1);
  // A plain /upload, onboarding's ?draft=topic, and anything else an address can say.
  for (const draftMark of [null, "", "topic", "TRY", "try ", "1"]) {
    assert.equal(tryTopicOnArrival({ draftMark, notesCarried: null, read }), null, String(draftMark));
  }
  assert.equal(reads, 1, "an arrival that is not from the demo never reads the store");
  assert.ok(storage.map.has(TRY_TOPIC_KEY));
});

test("notes that came through the same signup win, and the subject is left where it is", () => {
  const storage = memoryStorage();
  saveTryTopic(SUBJECT, { storage, now: NOW });
  let reads = 0;
  const read = () => { reads++; return readTryTopic({ storage, now: NOW }); };
  assert.equal(tryTopicOnArrival({ draftMark: "try", notesCarried: "Mitochondria make ATP…", read }), null);
  assert.equal(reads, 0);
  assert.ok(storage.map.has(TRY_TOPIC_KEY));
});

test("at the mark with nothing held, or something stale, the field stays as it was", () => {
  const storage = memoryStorage();
  assert.equal(tryTopicOnArrival({ draftMark: "try", notesCarried: null, read: () => readTryTopic({ storage, now: NOW }) }), null);
  saveTryTopic(SUBJECT, { storage, now: NOW });
  const late = NOW + TRY_TOPIC_MAX_AGE_MS + 60_000;
  assert.equal(tryTopicOnArrival({ draftMark: "try", notesCarried: null, read: () => readTryTopic({ storage, now: late }) }), null);
});

test("all it can answer is a subject for a field: there is no start in it", () => {
  const answer = tryTopicOnArrival({ draftMark: "try", notesCarried: null, read: () => SUBJECT });
  assert.equal(typeof answer, "string");
  // And the module names no run, no route and no address.
  const lib = withoutComments(readFileSync(join(ROOT, "lib/try-topic.ts"), "utf8"));
  assert.doesNotMatch(lib, /fetch\(|\/api\/|location|searchParams|URLSearchParams|router|handleGenerate|sessionStorage/);
  assert.deepEqual([...lib.matchAll(/^import .*$/gm)].map((m) => m[0]), ['import { topicFits } from "@/lib/notes-limits";']);
});

// ── "I have notes to paste", under the sample summary's topic box ────────────

test("the notes link takes the subject away, so the same mark opens the notes box", () => {
  const storage = memoryStorage();
  saveTryTopic(SUBJECT, { storage, now: NOW });
  const arrive = (notesCarried: string | null) =>
    tryTopicOnArrival({ draftMark: "try", notesCarried, read: () => readTryTopic({ storage, now: NOW }) });
  // The claimed pack's bridge, which nobody answered "notes" to, still gets it.
  assert.equal(arrive(null), SUBJECT);
  choseNotes({ storage });
  assert.equal(storage.map.has(TRY_TOPIC_KEY), false);
  assert.equal(arrive(null), null);
  // And a reload of /upload after it does not bring the subject back.
  assert.equal(readTryTopic({ storage, now: NOW + 1 }), null);
});

test("it leaves notes carried from /try where they are, and everything else in the store", () => {
  const storage = memoryStorage();
  const notes = JSON.stringify({ text: "Mitochondria make ATP…", savedAt: NOW });
  storage.setItem("stydra-pending-notes", notes);
  storage.setItem("stydra-pending-pack", "{}");
  saveTryTopic(SUBJECT, { storage, now: NOW });
  choseNotes({ storage });
  assert.deepEqual([...storage.map.keys()].sort(), ["stydra-pending-notes", "stydra-pending-pack"]);
  assert.equal(storage.getItem("stydra-pending-notes"), notes);
  // With nothing held, and with no store, it is a press like any other.
  assert.doesNotThrow(() => choseNotes({ storage: memoryStorage() }));
  assert.doesNotThrow(() => choseNotes({ storage: null }));
  assert.doesNotThrow(() => choseNotes({ storage: { getItem: () => null, setItem: () => {}, removeItem: () => { throw new Error("blocked"); } } }));
});

const topicStart = withoutComments(readFileSync(join(ROOT, "components/TopicStart.tsx"), "utf8"));
const topicStartFlat = topicStart.replace(/\s+/g, " ");

test("the sample summary's notes link says so at the press, and keeps the demo's mark", () => {
  // The mark stays: it is what brings carried notes back on /upload.
  assert.match(topicStartFlat, /<Link href="\/upload\?draft=try" onClick=\{\(\) => choseNotes\(\)\} className="[^"]*" style=\{\{ color: S\.primary \}\}> \{t\("pack\.haveNotesToPaste"\)\} <\/Link>/);
  assert.match(topicStart, /^import \{ choseNotes \} from "@\/lib\/try-topic";$/m);
  // Only the link. The topic box beside it starts a pack from what is typed
  // HERE, through lib/pending-topic.ts, and has no business with /try's.
  assert.equal(topicStart.match(/choseNotes\(/g)?.length, 1);
  assert.doesNotMatch(topicStart, /clearTryTopic|readTryTopic|saveTryTopic|TRY_TOPIC_KEY|localStorage/);
  // One notes link on the component, so there is not a second without the press.
  assert.equal(topicStart.match(/draft=try/g)?.length, 1);
});

// ── /upload, by source ───────────────────────────────────────────────────────

const upload = withoutComments(readFileSync(join(ROOT, "app/upload/page.tsx"), "utf8"));
const uploadFlat = upload.replace(/\s+/g, " ");

test("/upload reads it once, at first render, under the address's own mark and behind the notes", () => {
  assert.match(uploadFlat, /const \[tryTopicCarried\] = useState\(\(\) => tryTopicOnArrival\(\{ draftMark: searchParams\.get\("draft"\), notesCarried: draftCarried, read: \(\) => readTryTopic\(\), \}\)\);/);
  // The notes draft is read first and is what `notesCarried` is.
  assert.match(uploadFlat, /const \[draftCarried\] = useState\(\(\) => searchParams\.get\("draft"\) === "try" \? readPendingNotes\(\) : null, \);/);
  assert.ok(uploadFlat.indexOf("const [draftCarried]") < uploadFlat.indexOf("const [tryTopicCarried]"));
  // Nothing else on the page reads the store or asks the rule.
  assert.equal(upload.match(/readTryTopic\(/g)?.length, 1);
  assert.equal(upload.match(/tryTopicOnArrival\(/g)?.length, 1);
});

test("it opens the topic field with the subject in it, at first render", () => {
  assert.match(uploadFlat, /const \[topicOpen, setTopicOpen\] = useState\(tryTopicCarried !== null\);/);
  assert.match(uploadFlat, /const \[topic, setTopic\] = useState\(tryTopicCarried \?\? ""\);/);
  // And outranks a draft left in this form, as carried notes do.
  assert.match(uploadFlat, /const carriedFromTry = useRef\(draftCarried !== null \|\| tryTopicCarried !== null\);/);
});

test("it never starts a generation: focus on Generate is everything the arrival does", () => {
  // Every use of the value, so a new one has to be put here and argued for:
  // where it is read, the three first-render values, and the focus effect.
  assert.equal(upload.match(/\btryTopicCarried\b/g)?.length, 6);
  assert.match(uploadFlat, /useEffect\(\(\) => \{ if \(tryTopicCarried !== null\) topicGenerateButton\.current\?\.focus\(\); \}, \[tryTopicCarried\]\);/);
  // The start without a press is onboarding's alone, behind `carryOnFire` and
  // fed by `topicCarry` — which this arrival never sets. The page's other three
  // are each a press: the short-paste offer, Enter in the topic field, and the
  // retry button. Four before this change and four after.
  assert.equal(upload.match(/void handleGenerate\(\)/g)?.length, 4);
  assert.match(uploadFlat, /if \(turn === "start"\) void handleGenerate\(\);/);
  for (const m of uploadFlat.matchAll(/setTopicCarry\(([^)]*)\)/g)) {
    const around = uploadFlat.slice(Math.max(0, m.index - 300), m.index + 300);
    assert.doesNotMatch(around, /tryTopic|readTryTopic/, `setTopicCarry(${m[1]}) sits near the /try subject`);
  }
  // Onboarding's mark is still its own, and still the only thing that takes that stash.
  assert.match(uploadFlat, /const topicArrival = useRef\(searchParams\.get\("draft"\) === "topic"\);/);
});

test("a pack saved on /upload spends it, at both places a save lands", () => {
  assert.match(uploadFlat, /if \(draftCarried && !fromTopic\) clearPendingNotes\(\); clearTryTopic\(\);/);
  assert.match(uploadFlat, /if \(draftCarried && !builtFromTopic\.current\) clearPendingNotes\(\); clearTryTopic\(\);/);
  assert.equal(upload.match(/clearTryTopic\(/g)?.length, 2);
  // Never written from here: the account's own typing has lib/upload-draft.ts.
  assert.doesNotMatch(upload, /saveTryTopic/);
});

test("the subject never rides in an address", () => {
  // The bridge's link is the bare mark, on every page that draws it.
  for (const file of ["app/pack/[id]/page.tsx", "components/TopicStart.tsx", "app/claim/page.tsx", "app/try/page.tsx"]) {
    const text = withoutComments(readFileSync(join(ROOT, file), "utf8"));
    for (const m of text.matchAll(/draft=try[^"'`\s)]*/g)) {
      assert.equal(m[0], "draft=try", `${file}: ${m[0]}`);
    }
  }
});

// ── /try, by source ──────────────────────────────────────────────────────────

const tryPage = withoutComments(readFileSync(join(ROOT, "app/try/page.tsx"), "utf8"));
const tryFlat = tryPage.replace(/\s+/g, " ");

test("/try keeps it at a stranger's topic press, and any other press takes it away", () => {
  // `asked` is the topic the press is for, or null when it is for the notes.
  assert.match(tryFlat, /const asked = topicOpen \? topic\.trim\(\) : null;/);
  // One statement, straight after the press is known to be going ahead: before
  // the sample (a press with notes) returns, and before the route is asked, so
  // a press the demo refuses carries the subject to the signup it answers with.
  assert.match(tryFlat, /attempted\.current = true; if \(!accountId && asked !== null\) saveTryTopic\(asked\); else clearTryTopic\(\); const pastedLocale = /);
  assert.equal(tryPage.match(/saveTryTopic\(/g)?.length, 1);
  assert.ok(tryFlat.indexOf("saveTryTopic(asked)") < tryFlat.indexOf('fetchWithDeadline("/api/try"') || tryFlat.indexOf("saveTryTopic(asked)") < tryFlat.indexOf('"/api/try"'));
});

test("/try forgets it with a pack the visitor turns down", () => {
  assert.match(tryFlat, /clearPendingPack\(\); clearTryTopic\(\); window\.scrollTo\(/);
  // The press above and Try again: the only two.
  assert.equal(tryPage.match(/clearTryTopic\(/g)?.length, 2);
  // /try does not read it back: the topic box there is the visit's own state.
  assert.doesNotMatch(tryPage, /readTryTopic|tryTopicOnArrival/);
});
