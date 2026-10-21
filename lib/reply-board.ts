/**
 * The three optional board fields of a tutor reply (SPEC67 section 4), read
 * off the response and kept on the message in memory only.
 *
 * Nothing here checks the board itself: that is components/TutorBoard.tsx's
 * `readBoard`, which is loaded with the board, so the tutor screens' own chunks
 * do not carry the validator. `recentHistory` (lib/tutor-history.ts) and the
 * stored transcript (lib/tutor-store.ts) keep `role` and `content` and drop
 * every field here.
 */

export type ReplyBoard = {
  /** The reply's board, unchecked. */
  board?: unknown;
  /** Unique per reply on this page: which board is being read aloud. */
  boardId?: string;
  /** Free after the first full board: only step 1 came. */
  boardLocked?: true;
  /** Steps of the full board the student was not sent. */
  boardMore?: number;
};

let made = 0;

export function replyBoard(data: { board?: unknown; boardLocked?: unknown; boardSteps?: unknown }): ReplyBoard {
  const raw = data.board;
  if (typeof raw !== "object" || raw === null) return {};
  const steps = (raw as { steps?: unknown }).steps;
  const shown = Array.isArray(steps) ? steps.length : 0;
  if (shown === 0) return {};
  const total = typeof data.boardSteps === "number" && Number.isFinite(data.boardSteps) ? Math.floor(data.boardSteps) : shown;
  const locked = data.boardLocked === true;
  return {
    board: raw,
    boardId: `board${++made}`,
    ...(locked && { boardLocked: true as const, boardMore: Math.max(0, total - shown) }),
  };
}
