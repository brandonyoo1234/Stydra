"use client";

/**
 * The tutor's whiteboard (w66): a laid-out board drawn stroke by stroke, with
 * previous, play/pause, next and replay. Not mounted on any route yet; w67
 * gives the tutor's reply its steps and drives this from speech.
 *
 * It takes a `LaidBoard` (lib/whiteboard/types.ts) and nothing else: every
 * coordinate comes from lib/whiteboard/layout.ts, never from the model.
 * components/whiteboard/WhiteboardView.tsx is the board itself.
 */
import { useI18n } from "@/app/language-provider";
import type { WhiteboardProps } from "@/lib/whiteboard/types";
import { WhiteboardView } from "./whiteboard/WhiteboardView";

export default function Whiteboard(props: WhiteboardProps) {
  const { t } = useI18n();
  return <WhiteboardView {...props} t={t} />;
}
