/**
 * A free account at 3 of 3 meets the wall on arrival at /upload, not at the end
 * of the work it was always going to refuse.
 *
 * The screen read the plan and the month's count on mount, drew "3 of 3" on the
 * meter, and said nothing else until Generate. So a student at the cap pasted a
 * lecture, or had a photo or a deck read — an upload off a phone and a model
 * call of ours — and only then was told the pack would not be made. The server
 * (enforcePlanQuota) was deciding that all along; nothing about it changes here.
 *
 * What is pinned: when the screen may say "cap reached" at all
 * (`freeCapReached`), that the mount says it, where it says it (above the fold,
 * not under the notes box), and that neither extraction starts past it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { arrivalWall, freeCapReached } from "../lib/free-cap";
import { loadDictionary, translate, type Locale } from "../lib/i18n";
import type { Allowance } from "../lib/usage-month";
import { src, block } from "./source-scan";
import { withoutComments } from "./strip-comments";

const UPLOAD = withoutComments(src("app/upload/page.tsx"));

test("a free account is at the cap from its last pack onwards, and never before", () => {
  assert.equal(freeCapReached("free", { used: 3, quota: 3 }), 3);
  // Over is still at: a month that ran over (a refund race, a quota lowered
  // under someone) is not a month with packs left.
  assert.equal(freeCapReached("free", { used: 4, quota: 3 }), 3);
  assert.equal(freeCapReached("free", { used: 2, quota: 3 }), null);
  assert.equal(freeCapReached("free", { used: 0, quota: 3 }), null);
});

test("nothing the screen can't vouch for reads as the cap", () => {
  // A subscriber, and a plan nobody has answered for yet: the wall sells an
  // upgrade, and to either of these it would be selling their own plan or a
  // guess. The press-time check asks `=== "free"` for the same reason.
  assert.equal(freeCapReached("pro", { used: 3, quota: 3 }), null);
  assert.equal(freeCapReached("max", { used: 99, quota: 3 }), null);
  assert.equal(freeCapReached(null, { used: 3, quota: 3 }), null);
  // No count came back: no meter is drawn, and no wall either.
  assert.equal(freeCapReached("free", null), null);
  assert.equal(freeCapReached("free", { used: Number.NaN, quota: 3 }), null);
  assert.equal(freeCapReached("free", { used: 3, quota: Number.POSITIVE_INFINITY }), null);
});

test("the page back from a checkout doesn't put the wall up, whatever its plan read said", () => {
  // Its read may land before the webhook does, and say free at 3 of 3 to a
  // student who has just paid: the wall it raised carried a live buy button
  // and "Free packs 3/3", and nothing took it down once the plan turned Pro.
  // The press still re-reads the plan and still refuses at the cap.
  const capped = { used: 3, quota: 3 };
  assert.equal(arrivalWall("free", capped, true), null, "the free wall meets a student back from paying");
  assert.equal(arrivalWall("free", capped, false), 3, "an ordinary arrival at the cap lost its wall");
  assert.equal(arrivalWall("free", { used: 2, quota: 3 }, false), null);
  assert.equal(arrivalWall("pro", capped, false), null);
});

test("the mount puts the wall up from the same read that draws the meter", () => {
  const at = UPLOAD.indexOf("sharedGetUser(supabase).then(");
  assert.ok(at > 0, "the mount's account read moved");
  const mount = block(UPLOAD, UPLOAD.indexOf("{", UPLOAD.indexOf("=>", at)));
  const meter = mount.indexOf("setUsage(now.allowance);");
  const check = mount.indexOf("const capped = arrivalWall(now.plan, now.allowance, backFromCheckout.current);");
  assert.ok(meter > 0, "the meter no longer comes from the mount's read");
  assert.ok(check > meter, "the arrival check is gone, or runs before the read it answers from");
  // The same sentence in the same amber box the Generate press raises, and in
  // the language chosen by the time the read answers.
  assert.match(
    mount,
    /if \(capped !== null\) \{\s*setError\(tRef\.current\("upload\.errQuotaFree", \{ quota: capped \}\), "free"\);\s*setWallAtTop\(true\);\s*\}/,
    "the arrival check doesn't raise the free wall, or raises it below the fold",
  );
});

test("the wall stands where it was raised: under the meter on arrival, under the button on a press", () => {
  // At 390×844 the press's place — after the notes box and Generate — was
  // y≈810, under the tab bar: raised on arrival and not seen until the paste
  // it was there to save had been made.
  const meter = UPLOAD.indexOf("<UsageMeter used={usage.used}");
  const top = UPLOAD.indexOf("{wallAtTop && freeWall}");
  const notesBox = UPLOAD.indexOf('id="upload-notes"');
  const bottom = UPLOAD.indexOf("{!wallAtTop && freeWall}");
  assert.ok(meter > 0 && top > meter, "the arrival wall isn't under the meter");
  assert.ok(notesBox > top, "the arrival wall is below the notes box again");
  assert.ok(bottom > notesBox, "the press's wall isn't after the input any more");
  // One definition, so `upgrade_shown` still has one source on this screen.
  assert.equal([...UPLOAD.matchAll(/<UpgradePrompt /g)].length, 1, "the wall is written twice");
  assert.match(UPLOAD, /const freeWall = error && quota \? \(/);
  // A press that raises it raises it where the press was; nothing else puts it
  // at the top. An Extract press finding it already up leaves it there: moved,
  // the button just pressed would jump up the page by the wall's height.
  const refuse = block(UPLOAD, UPLOAD.indexOf("{", UPLOAD.indexOf("function refuseAtCap(")));
  const keep = refuse.indexOf('if (quota === "free") return true;');
  assert.ok(keep > 0 && keep < refuse.indexOf("setError("), "an Extract press moves a wall that was already up");
  assert.match(refuse, /setError\(t\("upload\.errQuotaFree", \{ quota: capped \}\), "free"\);\s*setWallAtTop\(false\);/, "an Extract press at the cap answers at the top of the page");
  assert.match(UPLOAD, /setError\(null\);\s*setNowPaid\(null\);\s*setWallAtTop\(false\);/, "a Generate press answers at the top of the page");
  assert.equal([...UPLOAD.matchAll(/setWallAtTop\(true\)/g)].length, 1, "something other than the arrival check raises the wall at the top");
});

test("neither extraction starts at the cap", () => {
  for (const name of ["runExtractFromFiles", "runExtractFromYoutube"]) {
    const at = UPLOAD.indexOf(`async function ${name}(`);
    assert.ok(at > 0, `${name} moved`);
    const body = block(UPLOAD, UPLOAD.indexOf("{", at));
    const refuse = body.indexOf("if (refuseAtCap()) return;");
    assert.ok(refuse > 0, `${name} no longer refuses at the cap`);
    // Before anything that counts as starting: the spinner, and the request.
    assert.ok(refuse < body.indexOf("setExtracting(true)"), `${name} starts extracting before it asks`);
    const firstFetch = body.search(/fetch\(|readApi\(|extractPdfInBrowser|await /);
    assert.ok(firstFetch < 0 || refuse < firstFetch, `${name} sends before it asks`);
  }
  const at = UPLOAD.indexOf("function refuseAtCap(");
  assert.ok(at > 0, "refuseAtCap moved");
  const body = block(UPLOAD, UPLOAD.indexOf("{", at));
  assert.match(body, /freeCapReached\(plan, usage\)/);
  assert.match(body, /setError\(t\("upload\.errQuotaFree", \{ quota: capped \}\), "free"\);/);
});

test("a tab, the topic box or a picked file doesn't take the wall down", () => {
  // Each used to clear whatever the screen had said, the wall included, so a
  // student at 3 of 3 who tapped "Photo or file" watched it go and met it again
  // on the next press — as if the tab had been a way round it.
  const at = UPLOAD.indexOf("function clearForNewInput(");
  assert.ok(at > 0, "clearForNewInput moved");
  assert.match(block(UPLOAD, UPLOAD.indexOf("{", at)), /^\{\s*if \(quota !== "free"\) setError\(null\);\s*\}$/);
  for (const move of ['setMode("pdf"); ', "setTopicOpen(true); ", "setTopicOpen(false); "]) {
    assert.ok(UPLOAD.includes(`onClick={() => { ${move}clearForNewInput(); }}`), `${move.trim()} clears the wall again`);
  }
  // The tab row goes through `pressTab` (w41), whose switch is the same move.
  const press = block(UPLOAD, UPLOAD.indexOf("{", UPLOAD.indexOf("function pressTab(")));
  assert.match(press, /setMode\(key\); clearForNewInput\(\);/, "a tab clears the wall again");
  assert.ok(!press.includes("setError("), "a tab clears the wall again");
  const pick = block(UPLOAD, UPLOAD.indexOf("{", UPLOAD.indexOf("async function acceptFiles(")));
  assert.ok(pick.includes("clearForNewInput();"), "a picked file no longer clears the last file's complaint");
  assert.ok(!pick.includes("setError(null)"), "a picked file clears the wall again");
});

test("Generate still asks for itself, against a count it reads at the press", () => {
  // The arrival check is a mount-time count, which a month boundary or a pack
  // made in another tab can make stale. It decides what the screen says first;
  // the press re-reads, and the server decides.
  assert.ok(
    UPLOAD.includes('if (userPlan === "free" && allowance.used >= allowance.quota)'),
    "the press-time check went, leaving a stale arrival read as the only one",
  );
});

/* ------------------------------------------------------------------ *
 * /notes: the same wall, on the screen where the work is a lecture.
 *
 * It read the plan and the month's count on mount, drew "3 of 3" on the meter
 * and said nothing else. A free student at the cap recorded or pasted a
 * lecture, pressed Generate, and met the wall only then — under the
 * transcript, at y≈946 on a 390×844 screen, below the fold.
 * ------------------------------------------------------------------ */

const NOTES = withoutComments(src("app/notes/page.tsx"));

const NOTES_READ = 'readAllowance(supabase, id, "generate", PLAN_PACK_QUOTA).then(';

/** The callback on the mount's allowance read, parameters and all. */
const NOTES_MOUNT_READ = (() => {
  const at = NOTES.indexOf(NOTES_READ);
  assert.ok(at > 0, "/notes' mount allowance read moved");
  const from = at + NOTES_READ.length;
  const brace = NOTES.indexOf("{", NOTES.indexOf("=>", from));
  return NOTES.slice(from, brace) + block(NOTES, brace);
})();

/** `say`, the one writer into the wall's box. */
const NOTES_SAY = (() => {
  const at = NOTES.indexOf("function say(");
  assert.ok(at > 0, "/notes' say moved");
  const brace = NOTES.indexOf("{", NOTES.indexOf(")", at));
  return NOTES.slice(at, brace) + block(NOTES, brace);
})();

/** What the wall's box prints, as the render writes it. */
const NOTES_WALL_TEXT = (() => {
  const m = /<p role="status"[^>]*>\s*\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}\s*<\/p>/.exec(NOTES);
  assert.ok(m, "/notes' wall has no sentence in it");
  return m[1];
})();

type NotesWall = {
  usage: Allowance | null | undefined;
  plan: string | null | undefined;
  error: string | null;
  quota: "free" | null;
  wallAtTop: boolean;
  capQuota: number | null;
};

/**
 * The page's own mount read, `say` and wall sentence — the text in
 * app/notes/page.tsx, compiled and run — over state held here.
 *
 * Reading the wiring was not enough. A mount read that returned before it
 * drew anything kept every sentence these tests looked for and passed all of
 * them with the wall never raised. So the read is called, and what it leaves
 * in state is what is asserted.
 */
const notesScreen = (() => {
  const names = [
    "cancelled", "backFromCheckout", "arrivalWall", "console", "tRef",
    "setUsage", "setPlan", "setError", "setQuota", "setWallAtTop", "setCapQuota",
  ];
  const js = ts.transpileModule(
    `exports.make = (${names.join(", ")}) => {
      ${NOTES_SAY}
      return {
        read: ${NOTES_MOUNT_READ},
        say,
        wallText: (capQuota, error, t) => (${NOTES_WALL_TEXT}),
      };
    };`,
    { fileName: "notes-wall.tsx", compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } },
  ).outputText;
  const exported: Record<string, unknown> = {};
  new Function("exports", "module", js)(exported, { exports: exported });
  assert.equal(typeof exported.make, "function", "/notes' wall didn't compile");
  const make = exported.make as (...v: unknown[]) => {
    read: (answer: { allowance: Allowance | null; plan: string | null; error: unknown }) => void;
    say: (message: string | null, kind?: "free" | null) => void;
    wallText: (capQuota: number | null, error: string | null, t: (k: string, v?: Record<string, string | number>) => string) => string | null;
  };
  return (opts: { cancelled?: boolean; backFromCheckout?: boolean; readIn?: Locale } = {}) => {
    const state: NotesWall = { usage: undefined, plan: undefined, error: null, quota: null, wallAtTop: false, capQuota: null };
    const made = make(
      opts.cancelled ?? false, opts.backFromCheckout ?? false, arrivalWall, { error: () => {} },
      // The language the screen had when the read answered.
      { current: (k: string, v?: Record<string, string | number>) => translate(opts.readIn ?? "en", k, v) },
      (v: NotesWall["usage"]) => { state.usage = v; }, (v: NotesWall["plan"]) => { state.plan = v; },
      (v: string | null) => { state.error = v; }, (v: "free" | null) => { state.quota = v; },
      (v: boolean) => { state.wallAtTop = v; }, (v: number | null) => { state.capQuota = v; },
    );
    /** The sentence in the wall's box when the screen is drawn in `locale`. */
    const sentence = (locale: Locale) =>
      made.wallText(state.capQuota, state.error, (k, v) => translate(locale, k, v));
    /** `{error && quota && (` — whether the box is drawn at all. */
    const wallUp = () => Boolean(state.error) && state.quota !== null;
    return { state, read: made.read, say: made.say, sentence, wallUp };
  };
})();

const AT_CAP = { allowance: { used: 3, quota: 3 }, plan: "free", error: null };

test("/notes' mount read raises the wall at the top for a free account at the cap", () => {
  const s = notesScreen();
  s.read(AT_CAP);
  assert.deepEqual(s.state.usage, { used: 3, quota: 3 }, "the meter isn't drawn from the mount's read");
  assert.equal(s.state.plan, "free");
  assert.ok(s.wallUp(), "a free account at 3 of 3 opens /notes to no wall");
  assert.equal(s.state.quota, "free", "the wall is up without its upgrade offer");
  assert.equal(s.state.wallAtTop, true, "the arrival wall is below the fold, beside Generate");
  assert.equal(s.sentence("en"), translate("en", "upload.errQuotaFree", { quota: 3 }));
});

test("/notes' mount read raises nothing it can't vouch for", () => {
  const quiet = (s: ReturnType<typeof notesScreen>, why: string) => {
    assert.equal(s.wallUp(), false, why);
    assert.equal(s.state.wallAtTop, false, why);
    assert.equal(s.state.quota, null, why);
  };
  // Packs left: the meter, and no wall.
  let s = notesScreen();
  s.read({ allowance: { used: 2, quota: 3 }, plan: "free", error: null });
  assert.deepEqual(s.state.usage, { used: 2, quota: 3 });
  quiet(s, "a free account with a pack left met the wall");
  // A subscriber.
  s = notesScreen();
  s.read({ allowance: null, plan: "pro", error: null });
  assert.equal(s.state.plan, "pro");
  quiet(s, "a subscriber met the free wall");
  // Back from a checkout that may have been paid: the meter, and no wall.
  s = notesScreen({ backFromCheckout: true });
  s.read(AT_CAP);
  assert.deepEqual(s.state.usage, { used: 3, quota: 3 });
  quiet(s, "the free wall meets a student back from paying");
  // The count didn't come back: nothing is drawn from a guess.
  s = notesScreen();
  s.read({ allowance: null, plan: null, error: new Error("offline") });
  assert.equal(s.state.usage, undefined, "a failed read drew a meter");
  quiet(s, "a failed read raised the wall");
  // The screen has gone: nothing is written to it.
  s = notesScreen({ cancelled: true });
  s.read(AT_CAP);
  assert.equal(s.state.usage, undefined, "a read that answered after the screen left still wrote to it");
  quiet(s, "a read that answered after the screen left raised the wall");
});

test("/notes' arrival wall is in the language the screen is in now, not the one its read answered in", async () => {
  // The read answers from the stored session; the account's saved language
  // arrives a fifth of a second later, from the network. Kept as a sentence,
  // the wall stayed in the first language under a screen in the second: a
  // Korean page around an English wall, or the reverse, until the tab closed.
  await Promise.all([loadDictionary("ko"), loadDictionary("si")]);
  const s = notesScreen({ readIn: "en" });
  s.read(AT_CAP);
  assert.equal(s.state.capQuota, 3, "the mount keeps only a sentence, not the number the sentence quotes");
  const en = s.sentence("en");
  for (const locale of ["ko", "si"] as const) {
    const now = s.sentence(locale);
    assert.equal(now, translate(locale, "upload.errQuotaFree", { quota: 3 }), `the wall isn't in ${locale} on a ${locale} screen`);
    assert.notEqual(now, en, `${locale} has no sentence of its own for the wall`);
  }
  // And the reverse: a browser in Korean, an account that says English.
  const back = notesScreen({ readIn: "ko" });
  back.read(AT_CAP);
  assert.equal(back.sentence("en"), en, "an English screen is left with the wall its read wrote in Korean");
  // The press's own count is said the same way: every write of this sentence
  // leaves its number, straight after `say`, which would otherwise clear it.
  const writes = [...NOTES.matchAll(/say\(t\("upload\.errQuotaFree", \{ quota: ([\w.]+) \}\), "free"\);\s*(setCapQuota\(([\w.]+)\);)?/g)];
  assert.equal(writes.length, 2, "the arrival check and the press are no longer the two places this screen counts for itself");
  for (const w of writes) assert.equal(w[3], w[1], `a wall quoting ${w[1]} keeps only the sentence it was raised in`);
});

test("/notes' next sentence takes the wall's number with it", () => {
  // Otherwise the number outlives its refusal: a denied microphone would be
  // printed as "you've used this month's 3 free packs".
  const s = notesScreen();
  s.read(AT_CAP);
  s.say("Microphone access denied");
  assert.equal(s.state.capQuota, null, "the wall's number outlives the wall");
  assert.equal(s.sentence("en"), "Microphone access denied");
  assert.equal(s.state.quota, null, "an upgrade offer under a sentence that isn't a quota");
  assert.equal(s.state.wallAtTop, false);
  // The server's own refusal still arrives as a sentence, with the offer.
  s.say("refused", "free");
  assert.equal(s.sentence("ko"), "refused", "the route's refusal is replaced by this screen's own sentence");
  assert.ok(s.wallUp());
  s.say(null);
  assert.equal(s.wallUp(), false, "clearing the box left the wall up");
});

test("/notes asks whether this is the tab back from a checkout without spending the mark", () => {
  // usePlanRefresh waits on the same sessionStorage mark for a paid plan to
  // land; a screen that took it would stop that wait on the one tab a student
  // who has just paid is looking at.
  const effect = NOTES.indexOf("supabase.auth.getSession().then(");
  const back = NOTES.indexOf(
    "const backFromCheckout = upgradeStartedAt() !== null || arrivedFromCheckout(window.location.search);",
  );
  assert.ok(back > 0, "the checkout-return check is gone or reads something else");
  assert.ok(back < effect, "the checkout-return check runs after the await it has to precede");
  assert.doesNotMatch(NOTES, /\btakeUpgradeStarted\b/, "/notes consumes the upgrade mark");
  assert.doesNotMatch(NOTES, /\bclearUpgradeStarted\b/, "/notes clears the upgrade mark");
});

test("reading the mark leaves it where usePlanRefresh can still find it", async () => {
  const { markUpgradeStarted, upgradeStartedAt, UPGRADE_KEY } = await import("../lib/plan-refresh");
  const store = new Map<string, string>();
  const g = globalThis as { sessionStorage?: unknown };
  const had = Object.prototype.hasOwnProperty.call(g, "sessionStorage");
  const before = g.sessionStorage;
  g.sessionStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  };
  try {
    const now = Date.now();
    markUpgradeStarted(now);
    assert.notEqual(upgradeStartedAt(now + 1000), null, "a fresh mark doesn't read as a checkout");
    assert.ok(store.has(UPGRADE_KEY), "reading the mark removed it");
    assert.notEqual(upgradeStartedAt(now + 2000), null, "the second read found nothing");
  } finally {
    if (had) g.sessionStorage = before;
    else delete g.sessionStorage;
  }
});

test("/notes draws the arrival wall above the recorder and the transcript, the press's beside Generate", () => {
  const meter = NOTES.indexOf("<UsageMeter used={usage.used}");
  const top = NOTES.indexOf('{wallAtTop && showsFreeWall(plan) && <div className="mt-4">{freeWall}</div>}');
  const recorder = NOTES.indexOf("onClick={startRecording}");
  const box = NOTES.indexOf('id="notes-transcript"');
  const bottom = NOTES.indexOf('{!wallAtTop && showsFreeWall(plan) && freeWall}');
  const generate = NOTES.indexOf("onClick={generateFromTranscript}");
  assert.ok(meter > 0 && top > meter, "the arrival wall isn't under the meter");
  assert.ok(recorder > top && box > top, "the arrival wall is below the recorder or the transcript box");
  assert.ok(bottom > box && generate > bottom, "the press's wall isn't beside Generate any more");
  // One definition, so `upgrade_shown` still has one source on this screen.
  assert.equal([...NOTES.matchAll(/<UpgradePrompt /g)].length, 1, "the wall is written twice");
  assert.match(NOTES, /const freeWall = \(\s*<>\s*(?:\{\s*\}\s*)?\{error && quota && \(/);
  // Every write puts it back beside the button; only the arrival check lifts it.
  const say = block(NOTES, NOTES.indexOf("{", NOTES.indexOf("function say(")));
  assert.match(say, /setError\(message\);\s*setQuota\(kind\);\s*setWallAtTop\(false\);\s*setCapQuota\(null\);/);
  assert.equal(
    [...NOTES.matchAll(/setWallAtTop\(true\)/g)].length,
    1,
    "something other than the arrival check raises the wall at the top",
  );
});

test("/notes' Start recording doesn't take the free wall down", () => {
  // A student at the cap may still record — the draft keeps the lecture — but
  // the wall has to stay in front of them while they do, not come back fifty
  // minutes later as the answer to Generate.
  const body = block(NOTES, NOTES.indexOf("{", NOTES.indexOf("function startRecording(")));
  assert.match(body, /if \(quota !== "free"\) say\(null\);/);
  assert.equal([...body.matchAll(/say\(null\)/g)].length, 1, "Start recording clears the wall on another path");
});

test("/notes' Generate still asks for itself, against a count it reads at the press", () => {
  assert.ok(
    NOTES.includes('if (userPlan === "free" && allowance.used >= allowance.quota)'),
    "the press-time check went, leaving a stale arrival read as the only one",
  );
});
