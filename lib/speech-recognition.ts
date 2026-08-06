"use client";

import { useSyncExternalStore } from "react";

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
 * all — Firefox, and every non-Safari browser on iOS.
 *
 * Deliberately not exported. Every screen used to call this and assign the
 * result over `recognitionRef.current`, which is the whole of the bug below:
 * the recogniser being replaced was still running, still holding the
 * microphone, and still holding callbacks pointed at the screen. Going through
 * `freshRecognition` is what makes that impossible rather than merely
 * discouraged — a rule the compiler keeps needs no test and no reviewer.
 */
function createRecognition(): SpeechRecognitionLike | null {
  const Ctor = ctor();
  return Ctor ? new Ctor() : null;
}

/**
 * Retire a recogniser, so that it can no longer speak for the screen that made
 * it. Safe to call with null, on one that was never started, and twice.
 *
 * Detaching the handlers is the part that matters, and the part every caller
 * had been leaving out. `stop()` is a request, not an ending: the recogniser
 * still fires `onend` afterwards, and can still deliver a final result before
 * it. So a recogniser that had been replaced went on driving state its
 * replacement had already set. Double-tapping the mic in the shell tutor —
 * which is exactly what a student does when the first tap seems not to have
 * worked — started a second recogniser and then let the first one's `onend`
 * switch the indicator off: a live mic, under a button offering to start
 * listening.
 *
 * `stop()` *and* `abort()`, in that order, because between them they cover the
 * browsers. `abort()` is the one that discards a half-heard utterance rather
 * than finalising and delivering it, which is what retiring means — but Safari
 * doesn't implement it, so a cleanup written on `abort` alone left the mic open
 * there. `stop()` is in the spec's required set and runs everywhere; calling
 * both costs nothing on a recogniser that has already ended.
 */
export function retireRecognition(rec: SpeechRecognitionLike | null | undefined) {
  if (!rec) return;
  // All four, including ones a given caller doesn't set: the point is that a
  // retired recogniser reaches nothing, and the next handler added anywhere
  // shouldn't have to remember to come back here and say so.
  rec.onstart = null;
  rec.onresult = null;
  rec.onend = null;
  rec.onerror = null;
  try {
    rec.stop();
    rec.abort?.();
  } catch {
    // Never started, or already dead. Either way there is nothing to unwind,
    // and this is called from cleanups where a throw has nowhere to go.
  }
}

/** Somewhere a screen keeps the recogniser it is currently using. */
export type RecognitionRef = { current: SpeechRecognitionLike | null };

/**
 * The recogniser a screen should use from now on, with the one it was using
 * retired. Null where the browser can't transcribe — callers must handle it:
 * it's the most common reason the recorder appears to do nothing on a
 * student's phone, and silently ignoring it looks like a broken feature.
 *
 * The ref is written before the caller has configured what comes back, which
 * is the opposite of the order every caller used to use. Nothing reads the ref
 * in between — this returns before any of it can run — and it's the only
 * ordering that can't leave a started recogniser missing from the ref, which
 * is a microphone no cleanup can reach.
 */
export function freshRecognition(ref: RecognitionRef): SpeechRecognitionLike | null {
  retireRecognition(ref.current);
  ref.current = createRecognition();
  return ref.current;
}

/** Whether this browser can transcribe speech at all. Client-side only. */
export function speechRecognitionSupported(): boolean {
  return ctor() !== undefined;
}

// Nothing to subscribe to: a browser does not grow a `SpeechRecognition`
// halfway through a session. The subscribe argument is required, so this is the
// honest version of "never changes" — `useSyncExternalStore` calls it once and
// then only re-reads when told to, which is never.
const never = () => () => {};
const noneOnServer = () => false;

/**
 * `speechRecognitionSupported()`, safe to read during render.
 *
 * The server has no `window`, so it always answers false and the client
 * corrects on hydration — the same swap `useIsMobile` makes, for the same
 * reason and by the same means. The `useState` + mount-effect version costs
 * every caller a second render and trips the compiler's set-state-in-effect
 * rule; reading `ctor()` during render directly would render one thing on the
 * server and another on the client, which is a hydration mismatch.
 *
 * For a control that is *shown* differently where there is no recogniser. Code
 * deciding what to *do* should keep calling `speechRecognitionSupported()` —
 * inside a callback there is no server and no render to be safe for.
 */
export function useSpeechRecognitionSupported(): boolean {
  return useSyncExternalStore(never, speechRecognitionSupported, noneOnServer);
}
