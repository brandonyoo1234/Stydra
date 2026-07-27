/**
 * Minimal typings for the recognition half of the Web Speech API.
 *
 * TypeScript's DOM lib ships `SpeechSynthesis` but not `SpeechRecognition` —
 * it's still a draft spec, and Chrome-family browsers only expose it under a
 * `webkit` prefix. Both callers (the lecture recorder in /notes and the voice
 * tutor) had reached for `any` to get around that, which meant a typo in an
 * event handler was a silent runtime failure in the one part of the app you
 * can only test by talking to it.
 *
 * Only the members we actually call are declared. Widening this is fine;
 * declaring members we don't call is not — an untested guess at the shape of a
 * prefixed API is worse than no type at all.
 */

export type SpeechRecognitionAlternative = {
  readonly transcript: string;
  readonly confidence: number;
};

export type SpeechRecognitionResult = {
  readonly isFinal: boolean;
  readonly length: number;
  readonly [index: number]: SpeechRecognitionAlternative;
};

export type SpeechRecognitionResultList = {
  readonly length: number;
  readonly [index: number]: SpeechRecognitionResult;
};

export type SpeechRecognitionEvent = {
  readonly resultIndex: number;
  readonly results: SpeechRecognitionResultList;
};

/**
 * `error` is a string enum in the spec ("no-speech", "aborted", "network",
 * "not-allowed", "service-not-allowed", …) but browsers ship values outside
 * it, so callers compare against strings rather than switch exhaustively.
 */
export type SpeechRecognitionErrorEvent = {
  readonly error: string;
  readonly message?: string;
};

export interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onresult: ((event: SpeechRecognitionEvent) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEvent) => void) | null;
  start(): void;
  stop(): void;
  /** Safari doesn't implement this; call it optionally. */
  abort?(): void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function ctor(): SpeechRecognitionCtor | undefined {
  if (typeof window === "undefined") return undefined;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}

/**
 * A fresh recogniser, or null where the browser has no speech recognition at
 * all — Firefox, and every non-Safari browser on iOS. Callers must handle
 * null: it's the most common reason the recorder appears to do nothing on a
 * student's phone, and silently ignoring it looks like a broken feature.
 */
export function createRecognition(): SpeechRecognitionLike | null {
  const Ctor = ctor();
  return Ctor ? new Ctor() : null;
}

/** Whether this browser can transcribe speech at all. Client-side only. */
export function speechRecognitionSupported(): boolean {
  return ctor() !== undefined;
}
