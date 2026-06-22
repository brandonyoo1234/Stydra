// Free, high-quality text-to-speech via the browser's Web Speech API.
// The trick to sounding good for $0 is picking the best *neural* voice the
// browser exposes (Edge "Online (Natural)", Chrome "Google", Apple "Enhanced")
// instead of the robotic default — and dodging Chrome's long-utterance cutoff.

// Ranked by quality. Higher score = better. All are zero-cost.
const VOICE_RANK: { match: RegExp; score: number }[] = [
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

export function pickBestVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  const en = voices.filter((v) => v.lang.toLowerCase().startsWith("en"));
  const pool = en.length ? en : voices;
  let best: SpeechSynthesisVoice | null = null;
  let bestScore = -1;
  for (const v of pool) {
    let score = 0;
    for (const r of VOICE_RANK) if (r.match.test(v.name)) score = Math.max(score, r.score);
    if (score > bestScore) { best = v; bestScore = score; }
  }
  return best ?? pool[0] ?? null;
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

type SpeakOpts = { onStart?: () => void; onEnd?: () => void; onError?: () => void };

// Speak text with the best available voice. Splits into sentence chunks so
// long replies don't hit Chrome's ~15s cutoff. cancel() clears the whole queue.
export async function speak(text: string, opts: SpeakOpts = {}): Promise<void> {
  if (typeof window === "undefined" || !window.speechSynthesis) return;
  const synth = window.speechSynthesis;
  synth.cancel();

  const clean = text.replace(/[*_`#>~]/g, "").replace(/\s+/g, " ").trim();
  if (!clean) return;

  const voices = await loadVoices();
  const voice = pickBestVoice(voices);

  // Sentence-ish chunks keep each utterance short and reliable.
  const chunks = clean.match(/[^.!?]+[.!?]*/g)?.map((s) => s.trim()).filter(Boolean) ?? [clean];

  let started = false;
  chunks.forEach((chunk, i) => {
    const utt = new SpeechSynthesisUtterance(chunk);
    if (voice) utt.voice = voice;
    utt.rate = 1.0;   // natural pace
    utt.pitch = 1.0;
    if (i === 0) utt.onstart = () => { if (!started) { started = true; opts.onStart?.(); } };
    if (i === chunks.length - 1) utt.onend = () => opts.onEnd?.();
    utt.onerror = () => opts.onError?.();
    synth.speak(utt);
  });
}

export function stopSpeaking(): void {
  if (typeof window !== "undefined") window.speechSynthesis?.cancel();
}
