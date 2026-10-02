/**
 * Text-to-speech through the browser's own engine — the podcast recap, the
 * tutor's spoken replies, and the voice tutor all come through here. Free, and
 * the only reason those features exist at all.
 *
 * The thing this file has to get right is the language. Every AI route is told
 * to write in the student's language, so a Sinhala account gets Sinhala
 * flashcards and a Sinhala recap — and until now every one of them was handed
 * to an English voice, because the picker filtered on `lang.startsWith("en")`
 * and nothing ever set `utterance.lang`. That isn't an accent. An English
 * engine given Sinhala or Japanese text applies English letter-to-sound rules
 * to a script that has none, and produces either silence or noise.
 *
 * So: pick a voice that speaks the language, or admit there isn't one. Saying
 * "your browser has no Sinhala voice" is a feature being honest about a limit.
 * Playing ninety seconds of static is a feature that's broken.
 */

/**
 * English voices ranked by quality, best first. Kept as an explicit name list
 * because English is the one language where every engine ships a dozen voices
 * and the default is usually the worst of them.
 */
const ENGLISH_VOICE_RANK: { match: RegExp; score: number }[] = [
  // Microsoft Edge cloud neural voices — best free quality available anywhere
  { match: /Microsoft.*(Natural|Online)/i, score: 100 },
  { match: /Microsoft (Aria|Jenny|Ava|Emma|Michelle|Andrew|Guy|Brian|Eric)/i, score: 95 },
  // Apple "Enhanced"/"Premium" downloadable voices (macOS / iOS)
  { match: /(Ava|Allison|Samantha|Zoe|Evan|Nathan|Joelle|Susan).*(Enhanced|Premium)/i, score: 92 },
  // Google Chrome / Android neural voices
  { match: /Google US English/i, score: 88 },
  { match: /Google UK English Female/i, score: 84 },
  { match: /Google .*English/i, score: 80 },
  // Standard Apple voices — decent
  { match: /\b(Ava|Allison|Samantha|Susan|Zoe|Evan|Nathan|Joelle)\b/i, score: 70 },
  { match: /\b(Daniel|Karen|Moira|Tessa|Serena|Fiona|Rishi|Veena)\b/i, score: 55 },
];

/**
 * Quality markers that survive translation. Vendors label their good voices
 * the same way in every language — Edge's cloud voices carry "Natural" or
 * "Online", Apple's downloadable ones "Enhanced" or "Premium" — so this is how
 * the eight languages we can't enumerate by name still get the better voice.
 */
const QUALITY_MARKERS: { match: RegExp; score: number }[] = [
  { match: /natural|neural/i, score: 40 },
  { match: /online/i, score: 35 },
  { match: /enhanced|premium/i, score: 30 },
  { match: /google/i, score: 25 },
  { match: /microsoft/i, score: 15 },
];

function normalizeTag(tag: string): string {
  return tag.toLowerCase().replace(/_/g, "-");
}

/** "pt_BR", "pt-br" and "pt-BR" are the same tag; "pt" is its base. */
function baseLang(tag: string): string {
  return normalizeTag(tag).split("-")[0];
}

/**
 * The best voice that actually speaks `lang`, or null if the device has none.
 *
 * Null is a real answer, not a failure to try. A caller that speaks anyway is
 * the bug this function exists to stop.
 */
export function pickBestVoice(
  voices: SpeechSynthesisVoice[],
  lang: string = "en-US"
): SpeechSynthesisVoice | null {
  const want = normalizeTag(lang);
  const base = baseLang(lang);
  const pool = voices.filter((v) => baseLang(v.lang) === base);
  if (!pool.length) return null;

  const english = base === "en";
  let best: SpeechSynthesisVoice | null = null;
  let bestScore = -1;

  for (const v of pool) {
    let score = 0;
    for (const r of QUALITY_MARKERS) if (r.match.test(v.name)) score = Math.max(score, r.score);
    if (english) {
      for (const r of ENGLISH_VOICE_RANK) if (r.match.test(v.name)) score = Math.max(score, r.score);
    }
    // A pt-BR voice reading pt-BR content beats a pt-PT one, but either beats
    // nothing — hence a bonus rather than a filter.
    if (normalizeTag(v.lang) === want) score += 5;
    // localService === false means the voice is synthesised in the cloud,
    // which across every vendor is the higher-quality tier.
    if (v.localService === false) score += 2;
    // Strictly greater, so a tie keeps the browser's own ordering — which puts
    // the system default first.
    if (score > bestScore) {
      best = v;
      bestScore = score;
    }
  }
  return best;
}

/**
 * Whether `speak()` would refuse this language on this device — asked before
 * anything is spent on having something to say.
 *
 * `speak()` answers the same question, but only once it is holding the text,
 * and on /podcast the text is a metered model call: a student whose phone has
 * no Sinhala voice was charged one of the month's recaps to be told it could
 * not be read aloud, and before that was sold the plan that unlocks it.
 *
 * The rule is `speak()`'s own, in the same order, so the two cannot disagree:
 * no engine is "unsupported"; a list that names voices and none for this
 * language is "no-voice"; and an empty list is null — the browser has not
 * enumerated yet, or will not say — because there `speak()` sets `lang` and
 * lets the engine choose, and a guess must not switch a paid feature off.
 *
 * Takes what it judges rather than reading `window`, so it runs in a test.
 */
export function speechPrecheck(
  hasEngine: boolean,
  voices: readonly SpeechSynthesisVoice[],
  lang: string,
): "unsupported" | "no-voice" | null {
  if (!hasEngine) return "unsupported";
  if (voices.length === 0) return null;
  return pickBestVoice([...voices], lang) ? null : "no-voice";
}

// getVoices() populates asynchronously — on first call it's often empty,
// which is why naive code falls back to the robotic default. Wait for it.
export function loadVoices(): Promise<SpeechSynthesisVoice[]> {
  return new Promise((resolve) => {
    if (typeof window === "undefined" || !window.speechSynthesis) { resolve([]); return; }
    const synth = window.speechSynthesis;
    const existing = synth.getVoices();
    if (existing.length) { resolve(existing); return; }
    const handler = () => {
      synth.removeEventListener("voiceschanged", handler);
      resolve(synth.getVoices());
    };
    synth.addEventListener("voiceschanged", handler);
    setTimeout(() => resolve(synth.getVoices()), 1200); // fallback
  });
}

/**
 * Be told every time the device's voice list changes, until the returned
 * function is called.
 *
 * `loadVoices` answers once, and a voice list is not said once. Chrome hands
 * over the voices installed on the machine and then, when they arrive from the
 * network, its Google ones — which are where its Korean, Japanese, Hindi and
 * Chinese come from; Edge does the same with its online voices; and a student
 * can install a language pack with the tab open. A screen that decided from
 * the first answer what the device cannot say went on saying it after the
 * voice had arrived, and only a reload asked again.
 *
 * The list is read from the engine at each event rather than carried in it:
 * `voiceschanged` is a bare Event. No engine, or one that is not an
 * EventTarget (older Safari), is nothing to listen to — the caller keeps the
 * answer it has.
 */
export function watchVoices(onChange: (voices: SpeechSynthesisVoice[]) => void): () => void {
  if (typeof window === "undefined" || !window.speechSynthesis) return () => {};
  const synth = window.speechSynthesis;
  if (typeof synth.addEventListener !== "function") return () => {};
  const handler = () => onChange(synth.getVoices());
  synth.addEventListener("voiceschanged", handler);
  return () => synth.removeEventListener("voiceschanged", handler);
}

/**
 * Sentence terminators in every script Stydra supports: Latin `.!?`, the CJK
 * fullwidth forms, the Devanagari danda, and the ellipsis. The Latin-only set
 * this used to carry never matched a Japanese or Chinese script, so the whole
 * recap became one utterance — and Chrome silently cuts an utterance off after
 * roughly fifteen seconds. A two-minute recap played as fifteen seconds.
 *
 * The leading run is matched too, and that is not decoration: with only the
 * two trailing parts, a chunk had to open on a non-terminator, so `String`'s
 * matcher started at the first one it could and the terminators in front of it
 * were dropped on the floor rather than failing loudly. "…and then" was read
 * aloud as "and then", and a recap that opens mid-thought — which is what an
 * ellipsis is for — opened without the mark that said so.
 */
const SENTENCE = /[.!?。！？।…]*[^.!?。！？।…]+[.!?。！？।…]*/g;

/** Places worth breaking a runaway sentence when there's no terminator. */
const SOFT_BREAKS = [" ", "，", "、", ",", "；", ";", "：", ":"];

/**
 * Split text into utterance-sized pieces.
 *
 * Exported because it's the part worth testing: everything else here needs a
 * browser, and this is where a language gets read wrong.
 */
export function splitForSpeech(text: string, maxChars = 200): string[] {
  const clean = text.replace(/[*_`#>~]/g, "").replace(/\s+/g, " ").trim();
  if (!clean) return [];

  const out: string[] = [];
  for (const sentence of clean.match(SENTENCE) ?? [clean]) {
    let rest = sentence.trim();
    if (!rest) continue;
    // Chinese and Japanese chain clauses without a terminator, so a single
    // "sentence" can run for a paragraph. Break near a comma if there is one,
    // and only cut blind when there isn't — CJK has no spaces to find.
    while (rest.length > maxChars) {
      const window = rest.slice(0, maxChars);
      let at = -1;
      for (const b of SOFT_BREAKS) at = Math.max(at, window.lastIndexOf(b));
      const cut = at > maxChars / 2 ? at + 1 : maxChars;
      const piece = rest.slice(0, cut).trim();
      if (piece) out.push(piece);
      rest = rest.slice(cut).trim();
    }
    if (rest) out.push(rest);
  }
  return out;
}

export type SpeakOptions = {
  /** BCP-47 tag — use speechLang(locale) from lib/i18n. Defaults to en-US. */
  lang?: string;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: () => void;
  /**
   * Fraction spoken, 0–1, after each chunk finishes. Chunk-level rather than
   * character-level on purpose: `onboundary` is the finer signal but Safari
   * never fires it, so a progress bar built on it sits at zero for the whole
   * recap on every iPhone.
   */
  onProgress?: (fraction: number) => void;
  /**
   * The screen that asked, ended when that screen comes off the tree.
   *
   * Speech outlives React. `window.speechSynthesis` belongs to the document,
   * not to the component that reached for it, and every caller here speaks
   * from after an await — so a reply that arrives once the student has tapped
   * away starts reading out loud on whatever screen they are now on, which has
   * no orb and no stop button on it anywhere. Their own unmount cleanups
   * cannot catch that one: they have already run by the time the answer lands.
   *
   * Pass `useLeaveSignal()`'s signal and nothing is said from the moment that
   * screen is gone, and anything already saying it is stopped.
   */
  signal?: AbortSignal;
};

/**
 * Why nothing was said, so a caller can tell the student rather than leave
 * them looking at a play button that did nothing.
 *
 * `superseded` matters more than it sounds: speak() awaits the voice list, so
 * a student who hits play and then stop inside that window would otherwise
 * have the audio start right after they stopped it. A screen that has gone is
 * the same answer and deliberately not a new one — leaving is a stop, every
 * caller already reads `superseded` as "something else owns this now, don't
 * touch the screen", and that is exactly the right thing to do about a screen
 * that isn't there.
 */
export type SpeakOutcome = "ok" | "unsupported" | "empty" | "no-voice" | "superseded";

/** Bumped by every speak() and every stopSpeaking(); an in-flight call that
 *  finds it changed has been overtaken and must not queue anything. */
let generation = 0;

/**
 * Speak `text` in `opts.lang`, or explain why not.
 *
 * `onEnd` fires only on the natural end of the last chunk. A caller that has
 * to react to "the audio is over" — the voice tutor hands the mic back — must
 * also handle a non-"ok" return, because in that case no callback ever runs.
 */
export async function speak(text: string, opts: SpeakOptions = {}): Promise<SpeakOutcome> {
  if (typeof window === "undefined" || !window.speechSynthesis) return "unsupported";
  // Above the cancel, not below it. A call whose screen has already gone must
  // leave the queue exactly as it found it: by the time a stale reply lands the
  // next screen may be speaking already, and silencing that is the same bug
  // pointed the other way.
  if (opts.signal?.aborted) return "superseded";
  const synth = window.speechSynthesis;
  const mine = ++generation;
  synth.cancel();

  const chunks = splitForSpeech(text);
  if (!chunks.length) return "empty";

  const lang = opts.lang || "en-US";
  const voices = await loadVoices();
  if (mine !== generation) return "superseded";
  // The await above is the window this is for. `loadVoices` waits on the
  // browser for up to 1.2 seconds, which is long enough to tap away twice, and
  // a signal that fires inside it reaches no listener yet — there is nothing
  // queued to cancel, only this call to stop before it queues anything.
  if (opts.signal?.aborted) return "superseded";

  const voice = pickBestVoice(voices, lang);
  // Voices enumerated and not one of them speaks this language. An empty list
  // is a different thing — the browser hasn't finished enumerating, or won't
  // say — and there we set `lang` and let it choose its own default.
  if (!voice && voices.length > 0) return "no-voice";

  // Every callback below belongs to *this* playback. cancel() fires `end` on
  // whatever was mid-sentence, so without this a stopped recap would report
  // progress and completion for audio the student already silenced.
  const live = () => mine === generation;

  let started = false;
  let finished = false;
  let done = 0;
  for (const [i, chunk] of chunks.entries()) {
    const utt = new SpeechSynthesisUtterance(chunk);
    if (voice) utt.voice = voice;
    // Set even when a voice is chosen: some engines read `lang` for prosody,
    // and it's the only signal we have when the voice list came back empty.
    utt.lang = voice?.lang ?? lang;
    utt.rate = 1.0;   // natural pace
    utt.pitch = 1.0;
    if (i === 0) {
      utt.onstart = () => {
        if (started || !live()) return;
        started = true;
        opts.onStart?.();
      };
    }
    utt.onend = () => {
      if (finished || !live()) return;
      done++;
      opts.onProgress?.(done / chunks.length);
      if (done === chunks.length) {
        finished = true;
        opts.onEnd?.();
      }
    };
    utt.onerror = () => {
      if (finished || !live()) return;
      finished = true;
      opts.onError?.();
    };
    synth.speak(utt);
  }

  // Queued speech is the browser's now and it talks straight through a
  // navigation, so the screen leaving after this point still has to silence it.
  // Through stopSpeaking rather than a bare cancel, because the queue is only
  // half of it — see there. Guarded on still owning the generation: a screen
  // that left after being superseded would otherwise cut off the speech that
  // superseded it.
  opts.signal?.addEventListener("abort", () => {
    if (mine === generation) stopSpeaking();
  }, { once: true });

  return "ok";
}

/**
 * Stop immediately and cancel anything queued.
 *
 * Bumping the generation is the load-bearing half: cancel() only empties the
 * queue that exists now, and a speak() still waiting on the voice list would
 * fill it again a moment later.
 */
export function stopSpeaking(): void {
  generation++;
  if (typeof window !== "undefined") window.speechSynthesis?.cancel();
}

/**
 * Whether there is a paused narration to pick back up.
 *
 * A ▶ button has to tell "carry on" from "start", and `paused` on its own
 * cannot: it is a property of the document's single synthesiser rather than of
 * anything being said, and emptying the queue does not clear it. Measured in
 * Chrome, one utterance, one tab:
 *
 *     speaking  paused
 *      true     false    speaking
 *      true     true     after pause()
 *      false    true     after cancel()   ← nothing left, still "paused"
 *      false    true     after resume()   ← and resume() will not clear it
 *
 * So pause-then-stop latches the flag for the life of the document, and a ▶
 * that reads it alone calls `resume()` on an empty queue for every press after
 * that — resuming silence, and never reaching the `speak()` that would have
 * worked. Only a fresh `speak()` clears the flag, and that is the branch the
 * flag was keeping it out of.
 *
 * `speaking` is the difference: it is true for a paused utterance that is still
 * there, false once the queue has been emptied. Both, therefore, and in that
 * order — row 2 is the only row this returns true for.
 *
 * Takes the synthesiser rather than reading `window`, so the decision can be
 * checked without a browser, and returns false for the engines that have none.
 */
export function canResume(
  synth: Pick<SpeechSynthesis, "paused" | "speaking"> | null | undefined,
): boolean {
  return !!synth && synth.paused && synth.speaking;
}
