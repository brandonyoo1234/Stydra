/**
 * A blocked microphone on the voice tutor names the permission and offers the
 * typed tutor.
 *
 * Until w58 `rec.onerror` treated every error but `no-speech` alike: "Mic error
 * — tap to retry", orb back to idle. For a microphone that failed that is
 * advice. For one that was refused it is a loop, because a browser that has
 * been told Block never asks again: every press of the orb is answered with
 * the same `not-allowed`, and the screen says to press it. From a pack's
 * "Study with Tutor" it was worse: the lecture auto-started, spent one of a
 * free account's ten replies, spoke a paragraph, then the microphone it needed
 * to go on refused and the screen settled on the mic error with End session
 * as the only button. The sentence for exactly this state was already
 * translated ten times (`live.micDenied`, written for Live Notes), and the
 * typed tutor, which needs no microphone, was offered only to browsers with
 * no recogniser at all.
 *
 * What is held here:
 *  - the decision itself (lib/mic-refusal.ts), run rather than read;
 *  - the two handlers that hear a refusal, lifted out of the screen and run
 *    with stand-ins, so "which sentence, which state" is an outcome and not a
 *    pattern in the source;
 *  - that the offer is drawn under the orb while the microphone is blocked,
 *    is the same control the no-speech panel ends on, and goes when a
 *    microphone opens;
 *  - that a lecture is not started, and no reply spent, when the browser
 *    already says the microphone is blocked.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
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
import { micAlreadyBlocked, micRefused, micRefusedThrow } from "../lib/mic-refusal";
import { block, src, tag } from "./source-scan";
import { withoutComments, withoutCssComments } from "./strip-comments";

const LOCALES = { en, si, es, fr, pt, de, hi, zh, ja, ko };
const PAGE = withoutComments(src("app/voice-tutor/page.tsx"));

// ── The decision ────────────────────────────────────────────────────────────

test("a refusal is the two permission codes and nothing else", () => {
  assert.equal(micRefused("not-allowed"), true, "the student pressed Block");
  assert.equal(micRefused("service-not-allowed"), true, "the browser or the device policy did");
  for (const code of ["no-speech", "audio-capture", "network", "aborted", "language-not-supported", "bad-grammar", "", "NOT-ALLOWED", "not-allowed "]) {
    assert.equal(micRefused(code), false, `"${code}" is a failure a retry may cure`);
  }
  for (const odd of [undefined, null, 0, {}, ["not-allowed"]]) {
    assert.equal(micRefused(odd), false, "an event with no usable code is not a refusal");
  }
});

test("a synchronous throw is a refusal only when it is named NotAllowedError", () => {
  assert.equal(micRefusedThrow(new DOMException("blocked", "NotAllowedError")), true);
  assert.equal(micRefusedThrow({ name: "NotAllowedError" }), true, "by name, whatever class a webview throws");
  assert.equal(micRefusedThrow(new DOMException("already started", "InvalidStateError")), false);
  assert.equal(micRefusedThrow(new Error("not-allowed")), false, "a message is not a name");
  assert.equal(micRefusedThrow(new TypeError("x")), false);
  for (const odd of [undefined, null, "NotAllowedError", 7]) assert.equal(micRefusedThrow(odd), false);
});

test("the Permissions API blocks only on an answer of denied, and a browser that cannot say is unknown", async () => {
  const asked: unknown[] = [];
  const answering = (state: string) => ({
    permissions: { query: async (d: { name: string }) => { asked.push(d); return { state }; } },
  });
  assert.equal(await micAlreadyBlocked(answering("denied")), true);
  assert.deepEqual(asked, [{ name: "microphone" }], "it asks about the microphone and nothing else");
  assert.equal(await micAlreadyBlocked(answering("prompt")), false, "never asked is not blocked");
  assert.equal(await micAlreadyBlocked(answering("granted")), false);
  // Firefox rejects the name; some webviews have no API at all.
  assert.equal(await micAlreadyBlocked({ permissions: { query: async () => { throw new TypeError("not a valid PermissionName"); } } }), false);
  assert.equal(await micAlreadyBlocked({ permissions: { query: () => { throw new Error("sync"); } } }), false);
  assert.equal(await micAlreadyBlocked({ permissions: {} }), false);
  assert.equal(await micAlreadyBlocked({}), false);
  assert.equal(await micAlreadyBlocked(undefined), false, "and so is the server, which has no navigator");
  // `query` reads `this`; handing it over unbound throws "Illegal invocation" in a real browser.
  const bound = { permissions: { state: "denied", query(this: { state: string }) { return Promise.resolve({ state: this.state }); } } };
  assert.equal(await micAlreadyBlocked(bound), true, "query is called on the permissions object");
});

// ── The handlers, run ───────────────────────────────────────────────────────

/** The body of `rec.<name> = (…) => { … }`, as the screen wrote it. */
function handler(name: string): string {
  const at = PAGE.indexOf(`rec.${name} =`);
  assert.ok(at > -1, `rec.${name} moved`);
  return block(PAGE, PAGE.indexOf("{", PAGE.indexOf("=>", at)));
}

/** The `catch` around `rec.start()`: what it binds, and its block. */
function startCatch(): { binding: string; body: string } {
  const attempt = PAGE.indexOf("rec.start()");
  assert.ok(attempt > -1, "the opener no longer asks the recogniser to start");
  const caught = PAGE.indexOf("catch", attempt);
  assert.ok(caught > attempt && caught - attempt < 40, "the start is no longer inside a try");
  const open = PAGE.indexOf("{", caught);
  const binding = /^catch\s*\(\s*([A-Za-z_$][\w$]*)\s*\)/.exec(PAGE.slice(caught, open))?.[1];
  assert.ok(binding, "the catch discards what was thrown, so it cannot tell a refusal from a failure");
  return { binding, body: block(PAGE, open) };
}

type World = {
  phase: string;
  active: boolean;
  status: string[];
  phases: string[];
  blocked: boolean[];
  restarts: number;
  bargeInBroken: boolean;
};

/** Run a lifted body with the screen's names standing in. */
function run(body: string, arg: [string, unknown], start: Pick<World, "phase" | "active">): World {
  const w: World = { ...start, status: [], phases: [], blocked: [], restarts: 0, bargeInBroken: false };
  const bargeInBrokenRef = { get current() { return w.bargeInBroken; }, set current(v: boolean) { w.bargeInBroken = v; } };
  const names: Record<string, unknown> = {
    micLiveRef: { current: true },
    activeRef: { current: w.active },
    phaseRef: { current: w.phase },
    startListeningRef: { current: () => { w.restarts += 1; } },
    bargeInBrokenRef,
    tRef: { current: (key: string) => key },
    setStatusText: (s: string) => { w.status.push(s); },
    setPhase: (p: string) => { w.phases.push(p); },
    setMicBlocked: (b: boolean) => { w.blocked.push(b); },
    setActive: () => {},
    setTranscript: () => {},
    micRefused,
    micRefusedThrow,
    [arg[0]]: arg[1],
  };
  const keys = Object.keys(names);
  // The page's own handler body, lifted so it can be run.
  new Function(...keys, body)(...keys.map((k) => names[k]));
  return w;
}

const onerror = (code: unknown, start: Pick<World, "phase" | "active">) => run(handler("onerror"), ["e", { error: code }], start);

test("a refused microphone says the permission is blocked, not to tap again", () => {
  for (const code of ["not-allowed", "service-not-allowed"]) {
    for (const active of [false, true]) {
      const w = onerror(code, { phase: active ? "listening" : "idle", active });
      assert.deepEqual(w.status, ["live.micDenied"], `${code}: the sentence that names the permission`);
      assert.deepEqual(w.blocked, [true], `${code}: and the state the offer is drawn on`);
      assert.deepEqual(w.phases, ["idle"], `${code}: the orb stops claiming to listen`);
      assert.equal(w.restarts, 0, `${code}: and the microphone is not asked again on its own`);
    }
  }
});

test("a microphone that merely failed keeps the retry line and gets no offer", () => {
  for (const code of ["audio-capture", "network", "aborted", undefined]) {
    const w = onerror(code, { phase: "listening", active: true });
    assert.deepEqual(w.status, ["voiceTutor.micError"], `${String(code)}: the generic line`);
    assert.deepEqual(w.blocked, [], `${String(code)}: nothing says the permission is blocked`);
    assert.deepEqual(w.phases, ["idle"]);
  }
});

test("a quiet stretch inside a session still reopens the microphone", () => {
  const w = onerror("no-speech", { phase: "listening", active: true });
  assert.equal(w.restarts, 1, "no-speech restarts listening");
  assert.deepEqual([w.status, w.phases, w.blocked], [[], [], []], "and changes nothing on the screen");
});

test("a refusal in the middle of a reply leaves the reply alone and has the offer ready", () => {
  const w = onerror("not-allowed", { phase: "speaking", active: true });
  assert.deepEqual(w.blocked, [true], "the offer is on screen when the reply ends");
  assert.deepEqual(w.status, [], "the status under a reply that is still playing is not overwritten");
  assert.deepEqual(w.phases, [], "and the lecture is not cut off");
  assert.equal(w.bargeInBroken, true, "the barge-in mic is not reopened in a loop");
  // A failure there is the same early return without the offer.
  const failed = onerror("network", { phase: "speaking", active: true });
  assert.deepEqual([failed.blocked, failed.status, failed.phases, failed.bargeInBroken], [[], [], [], true]);
});

test("a synchronous refusal is told apart by the exception's name", () => {
  const { binding, body } = startCatch();
  // `return false` is the opener's answer; inside `new Function` it just ends the body.
  const refused = run(body, [binding, new DOMException("blocked", "NotAllowedError")], { phase: "idle", active: false });
  assert.deepEqual(refused.status, ["live.micDenied"]);
  assert.deepEqual(refused.blocked, [true]);
  assert.deepEqual(refused.phases, ["idle"]);
  const failed = run(body, [binding, new DOMException("already started", "InvalidStateError")], { phase: "idle", active: false });
  assert.deepEqual(failed.status, ["voiceTutor.micError"], "any other throw keeps the generic line");
  assert.deepEqual(failed.blocked, []);
  assert.deepEqual(failed.phases, ["idle"]);
  assert.match(body, /return\s+false\s*;/, "and either way the caller is told no microphone opened");
});

test("a microphone that opens clears the block, even one that opens during a reply", () => {
  for (const phase of ["idle", "listening", "speaking", "thinking"]) {
    const w = run(handler("onstart"), ["unused", null], { phase, active: false });
    assert.deepEqual(w.blocked, [false], `${phase}: the offer goes on the next successful start`);
  }
});

// ── The screen ──────────────────────────────────────────────────────────────

/** The component both offers are drawn by. */
function offerComponent(): string {
  const at = PAGE.indexOf("function TextTutorOffer(");
  assert.ok(at > -1, "the offer is no longer one component");
  return block(PAGE, PAGE.indexOf("{", PAGE.indexOf(")", PAGE.indexOf("}: {", at)) + 1));
}

test("the offer under the orb is the control the no-speech panel ends on", () => {
  const uses = [...PAGE.matchAll(/<TextTutorOffer\b/g)];
  assert.equal(uses.length, 2, "drawn in two places: the no-speech panel and under the orb");

  const body = offerComponent();
  assert.match(body, /t\("voiceTutor\.textTutorHere"\)/, "the sentence");
  const at = body.indexOf("data-open-text-tutor");
  assert.ok(at > -1, "the hook the walk and the tutor chrome find it by");
  const control = tag(body, body.lastIndexOf("<", at));
  assert.match(control, /^<button\b/);
  assert.match(control, /onClick=\{\(\) => window\.dispatchEvent\(new CustomEvent\("open-ai-tutor"\)\)\}/, "it opens the sheet where the student stands");
  const cls = /className="([^"]*)"/.exec(control)?.[1].split(/\s+/) ?? [];
  for (const needed of ["relative", "tap", "tap-tall"]) {
    assert.ok(cls.includes(needed), `the one-line button answers a thumb over 44px: className carries ${needed}`);
  }
  // 20px of `text-sm` line plus `.tap-tall::after`'s 12px each way.
  const css = withoutCssComments(src("app/globals.css"));
  const inset = /\.tap-tall::after\s*\{\s*inset:\s*-(\d+)px\s+-\d+px;/.exec(css);
  assert.ok(inset, ".tap-tall::after no longer sets a two-value inset");
  assert.ok(20 + 2 * Number(inset[1]) >= 44, `a ${20 + 2 * Number(inset[1])}px hit area`);
});

test("it is drawn while the microphone is blocked, under the status and outside the live region", () => {
  const status = PAGE.indexOf('<p role="status"');
  assert.ok(status > -1);
  assert.equal(PAGE.indexOf('<p role="status"', status + 1), -1, "one live region on the orb screen");
  const statusEnd = PAGE.indexOf("</p>", status);
  assert.match(PAGE.slice(status, statusEnd), /\{shownStatus\}/, "the live region announces the sentence that is shown");

  const offer = PAGE.indexOf("{micBlocked && <TextTutorOffer");
  assert.ok(offer > -1, "the offer is on the blocked state and nothing else");
  assert.ok(offer > statusEnd, "after the status, so it is read on from the reason");
  const toggle = PAGE.indexOf("onClick={toggleSession}", status);
  assert.ok(toggle > offer, "and above Start talking, which cannot work until the permission changes");

  // Whatever wrote the idle prompt last (End session, the idle effect on a
  // language change, the lecture that was not started), a blocked microphone
  // at rest is said as blocked, in the reader's language.
  assert.match(
    PAGE,
    /const shownStatus = micBlocked && phase === "idle" \? t\("live\.micDenied"\) : statusText;/,
    "the shown status no longer names the permission while the microphone is blocked",
  );
  assert.match(PAGE, /const \[micBlocked, setMicBlocked\] = useState\(false\);/, "and nobody starts out blocked");
});

test("a lecture is not started, and no reply is spent, on a microphone the browser already blocks", () => {
  const at = PAGE.indexOf("lectureStartedRef.current = true;");
  assert.ok(at > -1);
  const effect = PAGE.slice(at, PAGE.indexOf("}, [packs, packsLoaded, speechSupported]", at));
  const guard = effect.indexOf("if (micKnownBlockedRef.current) {");
  assert.ok(guard > -1, "the lecture's start no longer asks whether the microphone is already blocked");
  const arm = block(effect, effect.indexOf("{", guard));
  assert.match(arm, /setMicBlocked\(true\);/, "the permission is named and the typed tutor offered");
  assert.match(arm, /setIdleKey\("voiceTutor\.tapToStart"\);/, "and the screen stops saying a lecture is starting");
  assert.match(arm, /return;\s*\}$/, "then it stops");
  assert.doesNotMatch(arm, /sendToAI|setActive/, "without a session or a request");
  assert.ok(guard < effect.indexOf("setActive(true)"), "before the session is raised");
  assert.ok(guard < effect.indexOf("sendToAI("), "and before the reply is asked for");

  // The answer it reads comes from the Permissions API, once, on arrival.
  assert.match(
    PAGE,
    /void micAlreadyBlocked\(\)\.then\(\(blocked\) => \{ if \(alive\) micKnownBlockedRef\.current = blocked; \}\);/,
    "nothing fills in what the browser already knows",
  );
});

test("both sentences reach the student in every language", () => {
  // `live.micDenied` goes through a ref in the handlers, so the literal `t("…")`
  // scan in tests/i18n.test.ts cannot see those uses.
  for (const [name, dict] of Object.entries(LOCALES)) {
    for (const key of ["live.micDenied", "voiceTutor.textTutorHere", "voiceTutor.openTextTutor", "voiceTutor.micError"]) {
      const value = key.split(".").reduce<unknown>((o, part) => (o as Record<string, unknown>)?.[part], dict);
      assert.equal(typeof value, "string", `${name}: ${key} does not resolve`);
      assert.notEqual((value as string).trim(), "", `${name}: ${key} is empty`);
    }
  }
});
