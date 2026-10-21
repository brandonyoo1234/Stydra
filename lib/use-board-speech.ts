"use client";

/**
 * The React side of lib/board-speech.ts: one board read aloud per screen.
 *
 * `start` begins reading a reply's board (and stops any board before it),
 * `hold` stops the voice and keeps the shown step (the typed tutor's stop
 * button, the voice tutor's talk-over), `abort` ends it (a new turn, leaving).
 * `speechFor(owner)` is what the reply with that key hands its TutorBoard.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { stopSpeaking } from "@/lib/speech";
import {
  speakBoard,
  type BoardControl,
  type BoardSequence,
  type BoardSpeech,
  type BoardSpeechDeps,
} from "@/lib/board-speech";
import type { BoardDrive } from "@/lib/whiteboard/types";

export type StartBoard = {
  speak: BoardSpeechDeps["speak"];
  onDone: () => void;
  onFallback: BoardSpeechDeps["onFallback"];
  onStepStart?: (n: number) => void;
  /** The student pressed one of the board's buttons (after the board has acted on it). */
  onControl?: (c: BoardControl) => void;
};

export function useBoardSpeech() {
  const [state, setState] = useState<{ owner: string; drive: BoardDrive; run: number } | null>(null);
  const seq = useRef<BoardSequence | null>(null);
  const onControlRef = useRef<StartBoard["onControl"]>(undefined);

  const abort = useCallback(() => {
    seq.current?.abort();
    seq.current = null;
    // Nothing is reading this board any more, so it goes back to its own
    // buttons rather than staying wired to a sequence that has ended.
    setState(null);
  }, []);

  const hold = useCallback(() => {
    if (seq.current?.playing) seq.current.control("pause");
  }, []);

  const start = useCallback((owner: string, steps: readonly { say: string }[], opts: StartBoard) => {
    seq.current?.abort();
    onControlRef.current = opts.onControl;
    let mine: BoardSequence | null = null;
    const s = speakBoard(steps, {
      speak: opts.speak,
      stopSpeaking,
      onDrive: (drive, run) => setState({ owner, drive, run }),
      onStepStart: opts.onStepStart,
      onDone: opts.onDone,
      onFallback: (outcome) => {
        if (seq.current === mine) seq.current = null;
        setState((st) => (st?.owner === owner ? null : st));
        opts.onFallback(outcome);
      },
      onSuperseded: () => {
        if (seq.current === mine) seq.current = null;
        setState((st) => (st?.owner === owner ? null : st));
      },
      setTimeout: (fn, ms) => window.setTimeout(fn, ms),
      clearTimeout: (h) => window.clearTimeout(h as number),
    });
    mine = s;
    // The fallback only ever comes from a resolved speak(), so after this line.
    seq.current = s;
  }, []);

  const control = useCallback((c: BoardControl) => {
    seq.current?.control(c);
    onControlRef.current?.(c);
  }, []);

  useEffect(() => () => { seq.current?.abort(); seq.current = null; }, []);

  const speechFor = useCallback(
    (owner: string): BoardSpeech | null =>
      state && state.owner === owner ? { drive: state.drive, run: state.run, control } : null,
    [state, control],
  );

  return { start, hold, abort, speechFor };
}
