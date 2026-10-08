"use client";

import { useState } from "react";
import { Confetti } from "@/components/Confetti";
import { celebratesQuiz } from "@/lib/study-fx";

/**
 * The burst for a perfect quiz, or one that beat the last score by two or
 * more, fired once, when the last answer lands.
 *
 * Mounted for the whole page so it can see the quiz end: it compares this
 * render with the last one and fires on the step from "answering, here" to
 * "finished". Results a reload put back never took that step, so they stay
 * quiet. Confetti itself declines for a reader who asked for less motion.
 */
export function QuizCelebration({
  finished,
  live,
  score,
  total,
  prev,
}: {
  finished: boolean;
  /** The question on screen was answered on this visit. */
  live: boolean;
  score: number;
  total: number;
  /** The last score on the same number of questions, or null. */
  prev: number | null;
}) {
  const [was, setWas] = useState({ finished, live });
  const [fire, setFire] = useState(false);
  if (was.finished !== finished || was.live !== live) {
    setWas({ finished, live });
    if (celebratesQuiz(was, { finished, score, total, prev })) setFire(true);
  }
  return <Confetti fire={fire} onDone={() => setFire(false)} />;
}
