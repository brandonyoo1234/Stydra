"use client";

import type { CSSProperties } from "react";
import { useI18n } from "@/app/language-provider";
import { Icon } from "@/components/Icon";
import { isRunMilestone, showsRun, sparkStart, SPARKS } from "@/lib/study-fx";

/**
 * "3 in a row", top right of the question.
 *
 * Positioned over the panel's own padding, so it arriving and leaving moves
 * nothing. It bumps when the run grows and throws eight sparks at 3, 5 and 10,
 * which start outside its edge and move away from it, so none crosses the
 * words (`SPARKS` in lib/study-fx.ts). Both are CSS, inside the reduced-motion query, and neither holds up the Next
 * button. `live` is false for a quiz picked back up mid-question: the count is
 * still true and still shown, it just does not act out a press from earlier.
 *
 * `labelKey` is the sentence, for a screen whose run is not of answers: the
 * daily review counts cards the student knew, and in Korean or Japanese the
 * quiz's label says "questions answered correctly". The quiz passes none.
 */
export type RunLabelKey = "quiz.inARow" | "review.inARow";

export function StreakBadge({ run, live, labelKey = "quiz.inARow" }: {
  run: number;
  live: boolean;
  labelKey?: RunLabelKey;
}) {
  const { t } = useI18n();
  if (!showsRun(run)) return null;
  return (
    <span key={run} className={`study-fx-streak tnum${live ? " study-fx-bump" : ""}`}>
      <Icon name="flame" size={13} weight={2} />
      {t(labelKey, { count: run })}
      {live && isRunMilestone(run) && SPARKS.map((spark, i) => (
        <span
          key={i}
          aria-hidden
          className="study-fx-spark"
          style={{ ...sparkStart(spark), background: spark.color, "--dx": `${spark.dx}px`, "--dy": `${spark.dy}px` } as CSSProperties}
        />
      ))}
    </span>
  );
}
