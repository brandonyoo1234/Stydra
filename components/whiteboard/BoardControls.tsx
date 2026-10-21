/**
 * The whiteboard's controls (w66): previous, play/pause, next, replay and
 * where the student is, in one row that fits a 320px screen.
 *
 * Every button is 44 x 44 with its name from `t()`, because the glyphs are
 * drawn rather than written: Icon.tsx has no play or pause, and a triangle
 * character is an emoji on some phones (tests/decorative-emoji.test.ts). The
 * glyphs follow Icon.tsx's construction (24 grid, square caps, mitre joins,
 * currentColor) so they read as the app's own marks.
 */
import type { ReactNode } from "react";
import type { Control } from "./timeline";

type Glyph = "previous" | "next" | "play" | "pause" | "replay";

const GLYPHS: Record<Glyph, ReactNode> = {
  previous: <><path d="M6 5v14" /><path d="M18 5 9 12l9 7z" /></>,
  next: <><path d="M18 5v14" /><path d="M6 5l9 7-9 7z" /></>,
  play: <path d="M7 4.5v15l12-7.5z" />,
  pause: <><path d="M8 5v14" /><path d="M16 5v14" /></>,
  replay: <><path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3" /><path d="M4.5 3.5v4h4" /></>,
};

function ControlGlyph({ name }: { name: Glyph }) {
  return (
    <svg
      width={20}
      height={20}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden="true"
      focusable="false"
    >
      {GLYPHS[name]}
    </svg>
  );
}

export type BoardControlsProps = {
  t: (key: string, vars?: Record<string, string | number>) => string;
  step: number;
  total: number;
  playing: boolean;
  onPress: (control: Control) => void;
};

const BUTTON =
  "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border disabled:opacity-40 disabled:cursor-not-allowed";

export function BoardControls({ t, step, total, playing, onPress }: BoardControlsProps) {
  const ink = { color: "var(--text)", borderColor: "var(--border)" };
  // Worked out here rather than inside the tags: a bare `<` in an attribute
  // reads as the start of a tag to tests/clickable-elements.test.ts.
  const atFirst = step <= 1;
  const atLast = step >= total;
  return (
    <div className="mt-2 flex w-full flex-wrap items-center gap-2" data-board-controls="">
      <button
        type="button"
        className={BUTTON}
        style={ink}
        aria-label={t("whiteboard.previous")}
        disabled={atFirst}
        onClick={() => onPress("previous")}
      >
        <ControlGlyph name="previous" />
      </button>
      <button
        type="button"
        className={BUTTON}
        style={{ color: "var(--accent)", borderColor: "var(--accent)" }}
        aria-label={playing ? t("whiteboard.pause") : t("whiteboard.play")}
        aria-pressed={playing}
        onClick={() => onPress(playing ? "pause" : "play")}
      >
        <ControlGlyph name={playing ? "pause" : "play"} />
      </button>
      <button
        type="button"
        className={BUTTON}
        style={ink}
        aria-label={t("whiteboard.next")}
        disabled={atLast}
        onClick={() => onPress("next")}
      >
        <ControlGlyph name="next" />
      </button>
      <button
        type="button"
        className={BUTTON}
        style={ink}
        aria-label={t("whiteboard.replay")}
        onClick={() => onPress("replay")}
      >
        <ControlGlyph name="replay" />
      </button>
      <p className="flex-1 whitespace-nowrap text-right text-sm" style={{ color: "var(--muted)" }} aria-live="polite">
        {t("whiteboard.stepOf", { n: step, total })}
      </p>
    </div>
  );
}
