/**
 * Which voice reads the student's material, and in what pieces.
 *
 * Both halves used to be English-only: the picker filtered voices down to
 * `lang.startsWith("en")` and the sentence splitter only knew Latin `.!?`. A
 * Sinhala account therefore got Sinhala content read by an English engine, as
 * a single unsplit utterance that Chrome cut off after fifteen seconds.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { pickBestVoice, splitForSpeech, speechPrecheck, watchVoices } from "../lib/speech";

/** A voice-shaped object. The real type is a DOM interface we can't construct. */
function voice(name: string, lang: string, localService = true): SpeechSynthesisVoice {
  return { name, lang, localService, default: false, voiceURI: name } as SpeechSynthesisVoice;
}

const VOICES = [
  voice("Samantha", "en-US"),
  voice("Microsoft Aria Online (Natural) - English (United States)", "en-US", false),
  voice("Google 日本語", "ja-JP", false),
  voice("Kyoko", "ja-JP"),
  voice("Luciana", "pt-BR"),
  voice("Joana", "pt-PT"),
  voice("Microsoft Thalita Online (Natural)", "pt-BR", false),
];

test("a language with no voice on the device gets null, not an English one", () => {
  // The bug. Sinhala text handed to an English engine isn't accented — English
  // letter-to-sound rules applied to a script that has none is noise.
  assert.equal(pickBestVoice(VOICES, "si-LK"), null);
  assert.equal(pickBestVoice(VOICES, "hi-IN"), null);
  assert.equal(pickBestVoice([], "en-US"), null);
});

test("the voice speaks the requested language", () => {
  assert.equal(pickBestVoice(VOICES, "ja-JP")?.lang, "ja-JP");
  assert.equal(pickBestVoice(VOICES, "pt-BR")?.lang, "pt-BR");
});

test("a region we have no voice for still gets one for the language", () => {
  // pt-PT beats silence when only European Portuguese is installed.
  const onlyPT = [voice("Joana", "pt-PT")];
  assert.equal(pickBestVoice(onlyPT, "pt-BR")?.name, "Joana");
});

test("the exact region wins when both are installed", () => {
  const plain = [voice("Luciana", "pt-BR"), voice("Joana", "pt-PT")];
  assert.equal(pickBestVoice(plain, "pt-PT")?.name, "Joana");
  assert.equal(pickBestVoice(plain, "pt-BR")?.name, "Luciana");
});

test("English still prefers the neural voice over the default", () => {
  assert.match(pickBestVoice(VOICES, "en-US")?.name ?? "", /Aria/);
});

test("quality markers rank non-English voices too", () => {
  // The whole point of the generic tier: we can't enumerate good voice names
  // in eight languages, but every vendor labels its cloud tier the same way.
  assert.match(pickBestVoice(VOICES, "pt-BR")?.name ?? "", /Thalita/);
  assert.match(pickBestVoice(VOICES, "ja-JP")?.name ?? "", /Google/);
});

test("tags are compared case- and separator-insensitively", () => {
  const odd = [voice("X", "PT_br")];
  assert.equal(pickBestVoice(odd, "pt-BR")?.name, "X");
});

test("Latin sentences split on their terminators", () => {
  assert.deepEqual(splitForSpeech("One. Two! Three?"), ["One.", "Two!", "Three?"]);
});

test("CJK and Devanagari terminators split too", () => {
  // The bug: none of these matched, so a whole recap was one utterance and
  // Chrome cut it off after about fifteen seconds.
  assert.deepEqual(splitForSpeech("これは一つ。これは二つ。"), ["これは一つ。", "これは二つ。"]);
  assert.deepEqual(splitForSpeech("第一句。第二句！第三句？"), ["第一句。", "第二句！", "第三句？"]);
  assert.deepEqual(splitForSpeech("पहला वाक्य। दूसरा वाक्य।"), ["पहला वाक्य।", "दूसरा वाक्य।"]);
});

test("markdown and runs of whitespace are stripped before speaking", () => {
  assert.deepEqual(splitForSpeech("**Bold**   and\n\n`code`."), ["Bold and code."]);
});

test("nothing to say is an empty list, not one empty utterance", () => {
  assert.deepEqual(splitForSpeech(""), []);
  assert.deepEqual(splitForSpeech("   \n\t "), []);
  assert.deepEqual(splitForSpeech("***"), []);
});

test("a sentence longer than the cutoff is broken up anyway", () => {
  const long = "word ".repeat(100).trim() + ".";
  const parts = splitForSpeech(long, 60);
  assert.ok(parts.length > 1);
  for (const p of parts) assert.ok(p.length <= 60, `${p.length} > 60`);
  // Every word survives the break — nothing is dropped between chunks.
  assert.equal(parts.join(" ").replace(/\s+/g, " "), long);
});

test("a runaway sentence breaks on a comma rather than mid-word", () => {
  const parts = splitForSpeech("aaaa bbbb cccc, dddd eeee ffff gggg", 20);
  assert.equal(parts[0], "aaaa bbbb cccc,");
});

test("CJK with no spaces still breaks, since there is nothing to break on", () => {
  const parts = splitForSpeech("字".repeat(50), 20);
  assert.equal(parts.length, 3);
  assert.equal(parts.join(""), "字".repeat(50));
});

test("a recap that opens on an ellipsis is still read with it", () => {
  // The split used to require a chunk to open on a non-terminator, so a
  // leading run of them was not split off — it was skipped, silently.
  assert.deepEqual(splitForSpeech("…and then it stopped. Really?"), [
    "…and then it stopped.",
    "Really?",
  ]);
  assert.deepEqual(splitForSpeech("！？だから"), ["！？だから"]);
  // Nothing is ever dropped, whatever the mix.
  for (const text of ["…", ".!?", "。。x", "a…b", "…a. …b."]) {
    assert.equal(splitForSpeech(text).join(""), text.replace(/\s+/g, ""));
  }
});

/* ------------------------------------------------ before anything is spent */

test("no speech engine is said before a recap is asked for", () => {
  assert.equal(speechPrecheck(false, VOICES, "en-US"), "unsupported");
  // Whatever the list says: without an engine there is nothing to hand it to.
  assert.equal(speechPrecheck(false, [], "en-US"), "unsupported");
});

test("a device whose voices are all in another language cannot read this one", () => {
  assert.equal(speechPrecheck(true, [voice("Samantha", "en-US")], "si-LK"), "no-voice");
  assert.equal(speechPrecheck(true, VOICES, "hi-IN"), "no-voice");
});

test("an empty list is not a verdict: the engine may not have enumerated yet", () => {
  // Chrome answers [] until `voiceschanged`. Refusing here would close the
  // feature on a device that can read the recap perfectly well.
  assert.equal(speechPrecheck(true, [], "si-LK"), null);
  assert.equal(speechPrecheck(true, [], "en-US"), null);
});

test("the pre-check passes exactly the devices speak() would find a voice on", () => {
  // Same language, other region — pickBestVoice matches on the primary subtag.
  assert.equal(speechPrecheck(true, [voice("Samantha", "en-US")], "en-GB"), null);
  // Android reports tags with an underscore.
  assert.equal(speechPrecheck(true, [voice("සිංහල", "si_LK")], "si-LK"), null);
  for (const lang of ["en-US", "ja-JP", "pt-BR", "si-LK", "ko-KR"]) {
    assert.equal(speechPrecheck(true, VOICES, lang) === null, pickBestVoice(VOICES, lang) !== null, lang);
  }
});

/* ------------------------------------------- the list is not said just once */

/**
 * A speech engine with a voice list that can change, standing in for
 * `window.speechSynthesis` for the length of `run`.
 */
function withEngine(
  initial: SpeechSynthesisVoice[],
  run: (engine: { set(v: SpeechSynthesisVoice[]): void; change(): void; listeners(): number }) => void,
  { eventTarget = true } = {},
) {
  let list = initial;
  const target = new EventTarget();
  let listening = 0;
  const synth: Record<string, unknown> = { getVoices: () => list };
  if (eventTarget) {
    synth.addEventListener = (type: string, h: EventListener) => { listening++; target.addEventListener(type, h); };
    synth.removeEventListener = (type: string, h: EventListener) => { listening--; target.removeEventListener(type, h); };
  }
  const g = globalThis as { window?: unknown };
  const had = "window" in g, before = g.window;
  g.window = { speechSynthesis: synth };
  try {
    run({
      set: (v) => { list = v; },
      change: () => { target.dispatchEvent(new Event("voiceschanged")); },
      listeners: () => listening,
    });
  } finally {
    if (had) g.window = before; else delete g.window;
  }
}

test("a voice that arrives after the first list is heard about, every time the list changes", () => {
  const en = voice("Samantha", "en-US"), si = voice("Microsoft Thilini Online (Natural)", "si-LK", false);
  withEngine([en], (engine) => {
    const seen: SpeechSynthesisVoice[][] = [];
    const unwatch = watchVoices((v) => seen.push(v));
    assert.equal(seen.length, 0, "nothing is reported until something changes");
    assert.equal(speechPrecheck(true, [en], "si-LK"), "no-voice");

    // The network voices land. The list is read from the engine at the event.
    engine.set([en, si]);
    engine.change();
    assert.deepEqual(seen, [[en, si]]);
    assert.equal(speechPrecheck(true, seen[0], "si-LK"), null, "the verdict taken at mount is no longer true");

    // Not a one-shot, which is what loadVoices is: a second change is heard too.
    engine.set([en]);
    engine.change();
    assert.deepEqual(seen, [[en, si], [en]]);

    // And it stops when asked to, leaving no listener on the engine.
    unwatch();
    assert.equal(engine.listeners(), 0);
    engine.set([en, si]);
    engine.change();
    assert.equal(seen.length, 2);
  });
});

test("with no engine to listen to, watching is a no-op that can still be undone", () => {
  // No window at all: the server render.
  assert.doesNotThrow(() => watchVoices(() => assert.fail("nothing can have changed"))());
  // An engine that is not an EventTarget, as speechSynthesis was on older Safari.
  withEngine([voice("Samantha", "en-US")], () => {
    assert.doesNotThrow(() => watchVoices(() => assert.fail("nothing can have changed"))());
  }, { eventTarget: false });
});
