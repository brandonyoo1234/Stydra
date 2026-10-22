"use client";

/**
 * The whiteboard under a tutor reply (w67, SPEC67 sections 4, 6-8).
 *
 * The reply's `board` arrives as `unknown` and is checked again here before
 * anything is drawn: validated, each step's `degraded` copied back across (the
 * server already turned those steps into plain text, so a second check cannot
 * see why), then laid out. Anything that is not a board draws nothing, and
 * never throws into the transcript around it.
 *
 * Loaded by `next/dynamic` from the three tutor screens, and only when a reply
 * carries a board, so no first-load chunk grows by the renderer.
 */
import { useMemo } from "react";
import Link from "next/link";
import Whiteboard from "@/components/Whiteboard";
import { useI18n } from "@/app/language-provider";
import { S } from "@/lib/theme-tokens";
import type { BoardSpeech } from "@/lib/board-speech";
import { layoutBoard, validateBoard } from "@/lib/whiteboard";
import type { IssueReason, LaidBoard } from "@/lib/whiteboard/types";

const REASONS: readonly IssueReason[] = [
  "unknown_piece", "missing_field", "bad_number", "too_long", "too_many_pieces",
  "impossible_triangle", "bad_expression", "bad_ref", "second_figure", "too_complex",
];

/** The reply's `board`, ready to draw, or null for anything that is not one. */
export function readBoard(raw: unknown): LaidBoard | null {
  try {
    const checked = validateBoard(raw);
    if (!checked || checked.steps.length === 0) return null;
    const rawSteps = (raw as { steps?: unknown }).steps;
    if (Array.isArray(rawSteps)) {
      checked.steps.forEach((step, i) => {
        const d = (rawSteps[i] as { degraded?: unknown } | null)?.degraded;
        if (!step.degraded && typeof d === "string" && (REASONS as readonly string[]).includes(d)) {
          step.degraded = d as IssueReason;
        }
      });
    }
    return layoutBoard(checked);
  } catch {
    return null;
  }
}

export type TutorBoardProps = {
  raw: unknown;
  /** Free after the first full board: only step 1 came, and the rest is behind Pro. */
  locked?: boolean;
  /** Steps of the full board the student is not shown. */
  more?: number;
  /** The newest reply: an undriven board plays itself; older ones start still. */
  newest: boolean;
  /** Present while this board is being read aloud step by step. */
  speech: BoardSpeech | null;
};

/**
 * A locked board is followed by its step controls and the Unlock link, and on a
 * phone the talk row is pinned over the bottom 168px of the window (the 4.5rem
 * nav and the row's own 96px). A tall board pushed both under it until the page
 * was scrolled, so while locked the picture is held to what is left above the
 * row: 26rem is the page's own header, status, the two lines under the board
 * and that 168px. A wide screen pins the row at the window's bottom and has
 * always fit, so it keeps the board's own size.
 */
export const LOCKED_FIT = "[&_svg]:max-h-[max(12rem,calc(100dvh-26rem-var(--safe-bottom)))] md:[&_svg]:max-h-none";

export default function TutorBoard({ raw, locked, more, newest, speech }: TutorBoardProps) {
  const { t } = useI18n();
  const board = useMemo(() => readBoard(raw), [raw]);
  if (!board) return null;
  const driven = speech && !locked ? speech : null;
  const hidden = Math.max(0, Math.floor(more ?? 0));
  return (
    <div className={`mx-auto mt-3 w-full ${locked ? LOCKED_FIT : ""}`} style={{ maxWidth: 520 }} data-tutor-board="">
      {driven ? (
        <Whiteboard
          key={`run${driven.run}`}
          board={board}
          drive={driven.drive}
          onControl={(c) => driven.control(c)}
        />
      ) : (
        <Whiteboard
          board={board}
          autoPlay={newest}
          initialStep={newest ? 1 : board.steps.length}
        />
      )}
      {locked && (
        <div className="mt-2 text-center">
          {hidden > 0 && (
            <p className="text-xs" style={{ color: S.muted }}>
              {t("whiteboard.moreSteps", { count: hidden })}
            </p>
          )}
          <Link
            href="/upgrade"
            className="tap relative inline-flex items-center justify-center px-3 text-sm font-semibold underline underline-offset-4"
            style={{ color: S.accent, minHeight: 44 }}
            data-board-unlock=""
          >
            {t("whiteboard.unlockPro")}
          </Link>
        </div>
      )}
    </div>
  );
}
