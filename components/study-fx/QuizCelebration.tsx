"use client";

import { useState } from "react";
import { Confetti } from "@/components/Confetti";
import { celebratesQuiz } from "@/lib/study-fx";

/**
 * The burst for a perfect quiz, fired once, when the last answer lands.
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
}: {
  finished: boolean;
  /** The question on screen was answered on this visit. */
  live: boolean;
  score: number;
  total: number;
}) {
  const [was, setWas] = useState({ finished, live });
  const [fire, setFire] = useState(false);
  if (was.finished !== finished || was.live !== live) {
    setWas({ finished, live });
    if (celebratesQuiz(was, { finished, score, total })) setFire(true);
  }
  return <Confetti fire={fire} onDone={() => setFire(false)} />;
}
