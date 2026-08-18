/**
 * A play button is a claim that there is something to play.
 *
 * The podcast player asks the browser to read the recap and the browser can
 * refuse in ways that are about the device rather than about the attempt: no
 * speech engine at all, or an engine with no voice for the language the recap
 * is written in. `speak()` answers `unsupported` or `no-voice`, the page puts
 * the matching sentence on screen — "your browser has no voice for this
 * language, so the recap can't be read aloud" — and then, an inch below it,
 * drew a runtime, a progress bar at 0%, a ▶, a ⏹ and a ↩ Restart. Two
 * contradictory claims on one screen, and the buttons were inert into the
 * bargain: on a device with no `speechSynthesis`, ▶ returns without doing
 * anything, and where there is an engine but no voice, pressing it re-runs the
 * same check against the same enumerated voice list and gets the same answer.
 *
 * Those two outcomes are verdicts, which is the fact the rule rests on and the
 * first half of this file measures: over generated devices and languages, the
 * answer is a property of the pair, it repeats, and nothing is queued when it
 * is a refusal — so there is no press of ▶ that could have worked.
 *
 * The rule: once the page has said the recap cannot be read aloud, nothing on
 * that screen may offer to read it aloud or describe it as audio. The script
 * stays — it is the recap, and it is readable.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { LOCALES, speechLang, type Locale } from "../lib/i18n/config";
import { speak, stopSpeaking, type SpeakOutcome } from "../lib/speech";
import { guardsAt, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

/** Deterministic, so this is the same set of devices on every machine. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x1_0000_0000;
  };
}

type Voice = { name: string; lang: string; localService: boolean };

/** The base language of a BCP-47 tag, in whichever spelling an engine uses. */
const base = (tag: string) => tag.toLowerCase().replace(/_/g, "-").split("-")[0];

/** Regional spellings a real engine hands back for a language. */
const REGIONS: Record<string, string[]> = {
  en: ["en-US", "en-GB", "en_AU"],
  es: ["es-ES", "es-MX"],
  fr: ["fr-FR", "fr-CA"],
  pt: ["pt-BR", "pt-PT"],
  de: ["de-DE", "de-AT"],
  hi: ["hi-IN"],
  zh: ["zh-CN", "zh-TW", "zh_HK"],
  ja: ["ja-JP"],
  ko: ["ko-KR"],
  si: ["si-LK"],
};

type Case = {
  /** Null when the device has no speech engine at all. */
  voices: Voice[] | null;
  locale: Locale;
  text: string;
  expected: SpeakOutcome;
};

function corpus(): Case[] {
  const r = rng(20260818);
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];
  const out: Case[] = [];

  for (const locale of LOCALES) {
    for (let i = 0; i < 6; i++) {
      const engine = r() > 0.15;
      // Which languages this device happens to ship. English-heavy, because
      // that is what a device in the wild looks like, and it is exactly the
      // shape that leaves a Sinhala or Korean recap with nothing to read it.
      const covered = LOCALES.filter((l) => (l === "en" ? r() > 0.2 : r() > 0.75));
      const voices: Voice[] = covered.flatMap((l) =>
        REGIONS[l].filter(() => r() > 0.4).map((tag) => ({
          name: `${l.toUpperCase()} ${pick(["Natural", "Enhanced", "Compact", "Online"])}`,
          lang: tag,
          localService: r() > 0.5,
        })),
      );
      // A recap that strips to nothing is the third refusal, and it is a
      // verdict about the script rather than about the device.
      const blank = r() > 0.9;
      const text = blank ? "*** ~~~ ###" : "The mitochondrion makes ATP. Ribosomes read mRNA.";
      const want = speechLang(locale);
      const expected: SpeakOutcome = !engine
        ? "unsupported"
        : blank
          ? "empty"
          : voices.length === 0 || voices.some((v) => base(v.lang) === base(want))
            ? "ok"
            : "no-voice";
      out.push({ voices: engine ? voices : null, locale, text, expected });
    }
  }
  return out;
}

const CASES = corpus();

/** Run `body` against a device that has exactly `voices`, or no engine at all. */
async function onDevice(voices: Voice[] | null, body: (queued: unknown[]) => Promise<void>) {
  const queued: unknown[] = [];
  const globals = globalThis as unknown as Record<string, unknown>;
  const oldWindow = globals.window;
  const oldUtterance = globals.SpeechSynthesisUtterance;
  globals.window = voices === null
    ? {}
    : {
        speechSynthesis: {
          getVoices: () => voices,
          speak: (utterance: unknown) => queued.push(utterance),
          cancel: () => {},
          // An engine with nothing to enumerate answers the event straight
          // away rather than making every case here wait out the 1.2s floor.
          addEventListener: (type: string, handler: () => void) => {
            if (type === "voiceschanged") queueMicrotask(handler);
          },
          removeEventListener: () => {},
        },
      };
  globals.SpeechSynthesisUtterance = class {};
  try {
    await body(queued);
  } finally {
    stopSpeaking();
    globals.window = oldWindow;
    globals.SpeechSynthesisUtterance = oldUtterance;
  }
}

test("the corpus contains the devices the rule is about", () => {
  const tally = new Map<SpeakOutcome, number>();
  for (const c of CASES) tally.set(c.expected, (tally.get(c.expected) ?? 0) + 1);

  assert.ok(CASES.length >= 50, `only ${CASES.length} devices generated`);
  for (const outcome of ["ok", "no-voice", "unsupported", "empty"] as const) {
    assert.ok((tally.get(outcome) ?? 0) >= 4, `only ${tally.get(outcome) ?? 0} ${outcome} devices`);
  }
  assert.equal(new Set(CASES.map((c) => c.locale)).size, LOCALES.length, "a language is never asked for");
  assert.ok(
    CASES.some((c) => c.expected === "no-voice" && c.voices!.some((v) => base(v.lang) === "en")),
    "no case has an engine that speaks English and not the recap — the shape this is about",
  );
  assert.ok(
    CASES.some((c) => c.expected === "ok" && c.voices!.length === 0),
    "no case has an engine that enumerated nothing, which is not the same as having no voice",
  );
});

test("a refusal is a verdict on the device and the language, not on the attempt", async () => {
  for (const c of CASES) {
    await onDevice(c.voices, async (queued) => {
      const first = await speak(c.text, { lang: speechLang(c.locale) });
      assert.equal(first, c.expected, `${c.locale} on ${JSON.stringify(c.voices)}`);

      // Pressing ▶ again is this call. A refusal that a retry could clear
      // would make the control worth keeping; it does not clear.
      const second = await speak(c.text, { lang: speechLang(c.locale) });
      assert.equal(second, first, `${c.locale}: a second press answered differently`);

      if (first === "ok") {
        assert.ok(queued.length > 0, `${c.locale}: reported ok and queued nothing`);
      } else {
        assert.equal(queued.length, 0, `${c.locale}: refused with ${first} but queued speech anyway`);
      }
    });
  }
});

const code = withoutComments(src("app/podcast/page.tsx"));

/** Every position in the page where `text` is written. */
function sitesOf(text: string): number[] {
  const needle = new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g");
  return [...code.matchAll(needle)].map((m) => m.index);
}

/** Whether the thing at `at` is drawn only while the recap can be read aloud. */
function gatedOnAudio(at: number): boolean {
  return guardsAt(code, at).some((guard) => /!\s*audioBlocked/.test(guard));
}

test("everything that claims audio is drawn only while audio is possible", () => {
  // Every control that acts on a narration, every readout that describes the
  // position in one, and every line that sells the voice. Each is written once,
  // so a second copy outside the gate is a failure rather than a second player
  // nobody notices.
  const CLAIMS = [
    'aria-label={t("podcast.play")}',
    'aria-label={t("podcast.pause")}',
    'aria-label={t("podcast.stop")}',
    'aria-label={t("podcast.restart")}',
    "<span>{progress}%</span>",
    't("podcast.minRange")',
    't("podcast.betaVoiceChip")',
    't("podcast.betaVoiceMeta")',
    't("podcast.betaBody")',
  ];
  for (const claim of CLAIMS) {
    const at = sitesOf(claim);
    assert.equal(at.length, 1, `${claim} appears ${at.length} times; the rule can only place one`);
    assert.ok(
      gatedOnAudio(at[0]),
      `${claim} is drawn beside the notice saying the recap cannot be read aloud`,
    );
  }

  // Both the readout and the bar it fills: a position in a narration that is
  // not going to happen is not a position in anything.
  const bars = sitesOf("progress}%");
  assert.equal(bars.length, 2, `${bars.length} progress readouts; the player draws a bar and a figure`);
  for (const at of bars) assert.ok(gatedOnAudio(at), "a progress readout is drawn outside the gate");

  // The handlers too: a control wired to the transport claims a narration
  // wherever it happens to be drawn, and `restart` is a lambda rather than a
  // named one, so this reads the wiring rather than the label.
  for (const handler of [...code.matchAll(/onClick=\{[^}]*(?:playScript|pauseScript)[^}]*\}/g)]) {
    assert.ok(gatedOnAudio(handler.index), `${handler[0]} is offered outside the gate`);
  }
  assert.ok(
    [...code.matchAll(/onClick=\{[^}]*(?:playScript|pauseScript)[^}]*\}/g)].length >= 3,
    "the transport wiring moved out of onClick, so this scan is reading nothing",
  );

  // And the guard has to be the verdict itself, not a stand-in that goes up for
  // other reasons — `playing`, `error`, `generating` all move without the
  // engine having refused anything.
  const gates = [...code.matchAll(/\{!\s*audioBlocked && \(/g)];
  assert.ok(gates.length >= 3, `only ${gates.length} audio gates; the transport is drawn in more places`);
});

test("only the engine's own answer takes the recap's audio off the screen", () => {
  const raised = [...code.matchAll(/setAudioBlocked\(([^)]*)\)/g)].map((m) => m[1]);
  assert.deepEqual(
    raised,
    ["null", "outcome", '"unsupported"'],
    "the audio verdict is set somewhere other than by the outcome of the attempt",
  );
  // Cleared before the attempt, never after it: a device that refused one
  // recap has not refused the next one until it says so.
  assert.match(
    code,
    /setAudioBlocked\(null\)[\s\S]{0,900}?await speakText\(/,
    "a new narration inherits the last one's refusal, so the player never comes back",
  );
  assert.match(
    code,
    /if \(outcome !== "ok"\) \{[\s\S]{0,400}?setAudioBlocked\(outcome\)/,
    "a refused narration leaves the transport on screen",
  );
  assert.match(
    code,
    /catch \([^)]*\) \{[\s\S]{0,500}?setAudioBlocked\("unsupported"\)[\s\S]{0,200}?setError\(t\("podcast\.noAudio"\)\)/,
    "an engine that threw leaves a play button under the sentence saying there is no audio",
  );
  // The notice and the gate are raised by the same answer, so the screen
  // cannot end up with one without the other.
  assert.match(
    code,
    /setAudioBlocked\(outcome\);[\s\S]{0,400}?setError\(outcome === "no-voice" \? t\("podcast\.noVoice"\) : t\("podcast\.noAudio"\)\)/,
    "the sentence explaining the silence no longer goes up with the verdict that caused it",
  );
});
