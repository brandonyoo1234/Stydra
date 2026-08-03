/**
 * Speech that outlives the screen that asked for it.
 *
 * `window.speechSynthesis` belongs to the document, not to the component that
 * reached for it, and every caller in this app speaks from after an `await` —
 * a reply, a recap, a failure sentence. So the component can be gone by the
 * time its words are said, and what the student gets is a voice reading out an
 * answer they walked away from on a screen with nothing on it to stop them.
 * Their own unmount cleanups cannot help: those have already run.
 *
 * `stopSpeaking` says the other half of it in its own doc — cancelling the
 * queue is not stopping speech, because a `speak()` still waiting on the voice
 * list fills the queue again a moment later. Which makes a bare
 * `speechSynthesis.cancel()` a stop that speech cannot see, and there were five
 * of those on the one screen made entirely of speech, including the two that
 * are the student pressing stop.
 *
 * Both halves are the same rule: a stop has to reach the call that hasn't
 * started yet. These check the rule rather than the three screens, so a fourth
 * screen that speaks is covered by having been written.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { speak } from "../lib/speech";
import { sources, closeParen, block } from "./source-scan";
import { withoutComments } from "./strip-comments";

/* ── the behaviour ───────────────────────────────────────────────── */

type Spoken = { text: string };

/**
 * A `speechSynthesis` that records instead of speaking, installed on the
 * globals `lib/speech.ts` reads. There is no DOM here, and the two things
 * worth watching — did anything get queued, did anything get cancelled — are
 * exactly the two this counts.
 */
function stubSynth() {
  const state = { spoken: [] as Spoken[], cancels: 0 };
  const synth = {
    getVoices: () => [{ name: "Samantha", lang: "en-US", localService: true, default: false, voiceURI: "Samantha" }],
    speak: (u: Spoken) => { state.spoken.push(u); },
    cancel: () => { state.cancels++; },
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  const g = globalThis as unknown as Record<string, unknown>;
  g.window = { speechSynthesis: synth };
  g.SpeechSynthesisUtterance = class { constructor(public text: string) {} };
  return state;
}

test("a screen that has already gone says nothing — and silences nothing", async () => {
  const seen = stubSynth();
  const gone = new AbortController();
  gone.abort();

  assert.equal(await speak("your pack is ready", { signal: gone.signal }), "superseded");
  assert.equal(seen.spoken.length, 0);
  // The half that is easy to get backwards. By the time a stale reply lands,
  // the screen the student moved to may be speaking already — so a call that
  // is too late has to leave the queue exactly as it found it. Cancelling on
  // the way out is the same bug pointed the other way.
  assert.equal(seen.cancels, 0);
});

test("a screen that goes while the voice list is loading says nothing", async () => {
  const seen = stubSynth();
  const leaving = new AbortController();

  // Not awaited yet: `speak` runs as far as `await loadVoices()` and stops
  // there, which is the window this is about — the browser is allowed 1.2s to
  // answer, and that is long enough to tap away twice.
  const said = speak("your pack is ready", { signal: leaving.signal });
  leaving.abort();

  assert.equal(await said, "superseded");
  assert.equal(seen.spoken.length, 0);
});

test("leaving stops the words already queued", async () => {
  const seen = stubSynth();
  const leaving = new AbortController();

  assert.equal(await speak("your pack is ready", { signal: leaving.signal }), "ok");
  assert.ok(seen.spoken.length > 0);

  const before = seen.cancels;
  leaving.abort();
  // Queued speech is the browser's, and it talks straight through a
  // navigation. Nothing in React reaches it.
  assert.equal(seen.cancels, before + 1);
});

test("a screen leaving does not cut off the screen that replaced it", async () => {
  const seen = stubSynth();
  const first = new AbortController();
  const second = new AbortController();

  await speak("the pack you left", { signal: first.signal });
  await speak("the pack you are on", { signal: second.signal });

  const before = seen.cancels;
  first.abort();
  // The first screen's request can outlive the second screen's arrival, so
  // this fires late and routinely. Unguarded it is a tutor that goes silent
  // mid-sentence whenever the previous screen finishes losing.
  assert.equal(seen.cancels, before);
});

/* ── the wiring ──────────────────────────────────────────────────── */

/** Every file that reaches for `speak` out of lib/speech, however it aliased it. */
function speakCallers(): [string, string, string][] {
  const out: [string, string, string][] = [];
  for (const [rel, raw] of sources()) {
    if (rel === "lib/speech.ts") continue;
    const source = withoutComments(raw);
    const imported = source.match(/import\s*\{([^}]*)\}\s*from\s*["']@?\/?(?:lib\/)?speech["']/)?.[1];
    if (!imported) continue;
    for (const spec of imported.split(",")) {
      const [name, alias] = spec.split(/\s+as\s+/).map((s) => s.trim());
      if (name !== "speak") continue;
      out.push([rel, source, alias || name]);
    }
  }
  return out;
}

test("every screen that speaks tells speech when it has gone", () => {
  const callers = speakCallers();
  // The scan finding nothing is the way a rule like this stops applying while
  // saying nothing, so the count that matters is "more than none".
  assert.ok(callers.length >= 3, `expected the screens that speak, found ${callers.length}`);

  for (const [rel, source, alias] of callers) {
    const call = new RegExp(`\\b${alias}\\s*\\(`, "g");
    let found = 0;
    for (let m = call.exec(source); m; m = call.exec(source)) {
      const args = source.slice(m.index, closeParen(source, m.index + m[0].length - 1));
      found++;
      assert.ok(
        /\bsignal\s*:/.test(args),
        `${rel} speaks without a leave signal, so a reply that arrives after the ` +
        `student tapped away is read out on the screen they moved to:\n${args.slice(0, 200)}`,
      );
    }
    assert.ok(found > 0, `${rel} imports speak as \`${alias}\` and never calls it`);
  }
});

test("every screen that speaks silences itself on the way out", () => {
  // The signal above covers the sentence that hasn't started. This covers the
  // one already playing, which is the browser's rather than React's from the
  // moment it is queued — leaving the page is not an event `speechSynthesis`
  // has ever heard of. Both are needed and neither is the other.
  for (const [rel, source] of speakCallers().map(([r, s]) => [r, s] as const)) {
    const alias = source.match(/import\s*\{[^}]*?\bstopSpeaking(?:\s+as\s+(\w+))?[^}]*\}\s*from\s*["']@?\/?(?:lib\/)?speech["']/);
    assert.ok(alias, `${rel} speaks and never imports stopSpeaking`);
    const stop = alias[1] || "stopSpeaking";
    // Every cleanup this file could return, read to its own end rather than
    // over a lazy span: `return () => {}` followed anywhere below by a Stop
    // button that calls `stopSpeaking()` matches a `[\s\S]*?` between the two,
    // which is a scan that passes on the empty cleanup it exists to catch.
    const cleanups = [...source.matchAll(/(?:return|=>)\s*\(\)\s*=>\s*/g)].map((m) => {
      const at = m.index + m[0].length;
      return source[at] === "{" ? block(source, at) : source.slice(at, source.indexOf("\n", at));
    });
    assert.ok(
      cleanups.some((body) => body.includes(`${stop}(`)),
      `${rel}: nothing silences the voice when the screen goes away`,
    );
  }
});

test("nothing stops speech behind lib/speech's back", () => {
  // A bare cancel empties the queue and leaves the generation counter alone,
  // so a speak() still waiting on the voice list refills it a moment later —
  // which is a Stop button that doesn't stop, and on /voice-tutor the orb the
  // student taps to interrupt the tutor was one of five.
  for (const [rel, raw] of sources()) {
    if (rel === "lib/speech.ts") continue;
    const source = withoutComments(raw);
    assert.ok(
      !/speechSynthesis\s*\??\.\s*cancel\s*\(/.test(source),
      `${rel} cancels speech directly. Use stopSpeaking() from lib/speech — a ` +
      `bare cancel() is a stop that a speak() awaiting the voice list never sees.`,
    );
  }
});
