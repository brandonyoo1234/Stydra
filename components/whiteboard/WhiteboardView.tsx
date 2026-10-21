"use client";

/**
 * The whiteboard with its clock (w66), given its words as `t`.
 *
 * components/Whiteboard.tsx is this with the app's own `t`; taking it as a
 * prop is what lets a test render any locale without a provider.
 *
 * One requestAnimationFrame loop per board, running only while a step is
 * drawing and the board is playing. The first render, on the server and in
 * the hydrating client alike, is the shown step whole: no drawing has started,
 * nothing is invisible without JavaScript, and the two renders agree. Reduced
 * motion is read in an effect (lib/reduced-motion.ts says why never during
 * render), and from then on every step is drawn whole.
 *
 * Driven (w67), the board shows `drive.step`, draws it over `durationMs`
 * (clamped) and never behind `fraction`, freezes while `playing` is false, and
 * a button press is only reported: the screen answers by changing `drive`.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { prefersReducedMotion } from "@/lib/reduced-motion";
import { TIMING, type WhiteboardProps } from "@/lib/whiteboard/types";
import { BoardSvg } from "./BoardSvg";
import { BoardControls } from "./BoardControls";
import {
  clampStep,
  drawnMs,
  driveScale,
  frameOf,
  press,
  stepEndMs,
  stepTimeline,
  stillAt,
  type Clock,
  type Control,
} from "./timeline";

type T = (key: string, vars?: Record<string, string | number>) => string;

/** What a screen reader is read for one step: what is said, then what is written. */
export function stepTranscript(step: WhiteboardProps["board"]["steps"][number]): string {
  const written = step.pieces
    .filter((p) => p.kind === "write" || p.kind === "note")
    .map((p) => p.strokes.map((s) => (s.t === "text" ? s.text : "")).filter(Boolean).join(" "))
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  return written ? `${step.say} ${written}` : step.say;
}

export function WhiteboardView({
  board,
  drive,
  initialStep = 1,
  autoPlay = false,
  onStepEnd,
  onControl,
  t,
}: WhiteboardProps & { t: T }) {
  const total = Math.max(1, board.steps.length);
  const driven = drive !== undefined;
  const driveStep = driven ? clampStep(drive.step, total) : null;
  const drivePlaying = driven ? drive.playing : false;

  const [clock, setClock] = useState<Clock>(() => stillAt(driveStep ?? initialStep, total));
  const [ownPlaying, setOwnPlaying] = useState(false);
  const [reduced, setReduced] = useState(false);
  const playing = driven ? drivePlaying : ownPlaying;

  const uid = `wb${useId().replace(/[^A-Za-z0-9_-]/g, "")}`;
  const shown = board.steps[clock.step - 1] ?? board.steps[0];
  const timeline = useMemo(() => (shown ? stepTimeline(shown) : { pieces: [], total: 0 }), [shown]);
  const scale = driven ? driveScale(timeline.total, drive.durationMs) : 1;
  const fraction = driven ? drive.fraction : undefined;

  // The loop reads the latest of these without restarting on every prop.
  const live = useRef({ timeline, scale, fraction, reduced, driven, total, onStepEnd, playing });
  useEffect(() => {
    live.current = { timeline, scale, fraction, reduced, driven, total, onStepEnd, playing };
  });
  const pending = useRef<number | null>(null);
  const clearPending = () => {
    if (pending.current !== null) window.clearTimeout(pending.current);
    pending.current = null;
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read once after hydration; the server has no media query (lib/reduced-motion.ts)
    setReduced(prefersReducedMotion());
  }, []);

  // A driven board follows the screen: a new step draws from its start when
  // the screen is playing and is shown whole when it is not; the first play
  // of a step shown whole draws it. Started a frame later, so the hydrating
  // render stays the server's.
  useEffect(() => {
    if (driveStep === null) return;
    const moved = driveStep !== clock.step;
    const startHere = !moved && clock.phase === "still" && drivePlaying;
    if (!moved && !startHere) return;
    const raf = requestAnimationFrame(() => {
      clearPending();
      setClock((c) =>
        drivePlaying || !moved
          ? { step: driveStep, phase: "drawing", elapsed: 0, run: c.run + 1 }
          : { ...c, step: driveStep, phase: "still", elapsed: 0 },
      );
    });
    return () => cancelAnimationFrame(raf);
  }, [driveStep, drivePlaying, clock.step, clock.phase]);

  useEffect(() => {
    if (driven || !autoPlay) return;
    const raf = requestAnimationFrame(() => {
      setOwnPlaying(true);
      setClock((c) => ({ step: c.step, phase: "drawing", elapsed: 0, run: c.run + 1 }));
    });
    return () => cancelAnimationFrame(raf);
    // On mount only: autoPlay is a starting instruction, not a mode.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The clock.
  const running = clock.phase === "drawing" && playing;
  const startElapsed = useRef(0);
  useEffect(() => {
    startElapsed.current = clock.elapsed;
  });
  useEffect(() => {
    if (!running) return;
    let elapsed = startElapsed.current;
    let last: number | null = null;
    let raf = 0;
    const step = clock.step;
    const tick = (now: number) => {
      const dt = last === null ? 0 : Math.min(now - last, 100);
      last = now;
      elapsed += dt;
      const l = live.current;
      const base = l.timeline.total;
      const end = stepEndMs(base, l.scale, l.reduced && !l.driven);
      const spoken = l.driven && l.fraction !== undefined && l.fraction >= 1;
      if (elapsed >= end || spoken) {
        setClock((c) => (c.step === step && c.phase === "drawing" ? { ...c, phase: "ended", elapsed } : c));
        l.onStepEnd?.(step);
        if (!l.driven) {
          if (step < l.total) {
            pending.current = window.setTimeout(
              () => {
                pending.current = null;
                if (!live.current.playing) return;
                setClock((c) =>
                  c.step === step && c.phase === "ended"
                    ? { step: step + 1, phase: "drawing", elapsed: 0, run: c.run + 1 }
                    : c,
                );
              },
              l.reduced ? 0 : TIMING.pieceGapMs,
            );
          } else {
            setOwnPlaying(false);
          }
        }
        return;
      }
      setClock((c) => (c.step === step && c.phase === "drawing" ? { ...c, elapsed } : c));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [running, clock.step, clock.run]);

  useEffect(() => () => clearPending(), []);

  const onPress = useCallback(
    (control: Control) => {
      onControl?.(control, clock.step);
      if (driven) return;
      clearPending();
      const next = press(clock, ownPlaying, control, total, false);
      setClock(next.clock);
      setOwnPlaying(next.playing);
    },
    [onControl, driven, clock, ownPlaying, total],
  );

  const frame =
    clock.phase === "drawing"
      ? frameOf(timeline, drawnMs(timeline.total, clock.elapsed, scale, fraction), { reduced })
      : null;

  return (
    <div className="mx-auto w-full" style={{ maxWidth: 520 }} data-whiteboard="">
      <div
        className="w-full"
        style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 16, overflow: "hidden" }}
      >
        <BoardSvg
          board={board}
          current={clock.step}
          frame={frame}
          reduced={reduced}
          uid={uid}
          label={t("whiteboard.label")}
        />
      </div>
      {board.notToScale ? (
        <p className="mt-1 text-xs" style={{ color: "var(--muted)" }} data-not-to-scale="">
          {t("whiteboard.notToScale")}
        </p>
      ) : null}
      <BoardControls t={t} step={clock.step} total={total} playing={playing} onPress={onPress} />
      <ol className="sr-only">
        {board.steps.map((s) => (
          <li key={s.n}>{stepTranscript(s)}</li>
        ))}
      </ol>
    </div>
  );
}
