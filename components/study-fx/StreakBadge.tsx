"use client";

import type { CSSProperties } from "react";
import { useI18n } from "@/app/language-provider";
import { Icon } from "@/components/Icon";
import { isRunMilestone, showsRun } from "@/lib/study-fx";

/** Eight directions for the sparks, in px, as the stylesheet's --dx / --dy. */
const SPARKS: readonly [number, number, string][] = [
  [-34, -22, "var(--primary)"], [-14, -34, "#FBBF24"], [12, -36, "#60A5FA"], [34, -20, "var(--primary)"],
  [38, 8, "#F472B6"], [16, 26, "#FBBF24"], [-18, 26, "#60A5FA"], [-38, 6, "#F472B6"],
];

/**
 * "3 in a row", top right of the question.
 *
 * Positioned over the panel's own padding, so it arriving and leaving moves
 * nothing. It bumps when the run grows and throws eight sparks at 3, 5 and 10;
 * both are CSS, inside the reduced-motion query, and neither holds up the Next
 * button. `live` is false for a quiz picked back up mid-question: the count is
 * still true and still shown, it just does not act out a press from earlier.
 */
export function StreakBadge({ run, live }: { run: number; live: boolean }) {
  const { t } = useI18n();
  if (!showsRun(run)) return null;
  return (
    <span key={run} className={`study-fx-streak tnum${live ? " study-fx-bump" : ""}`}>
      <Icon name="flame" size={13} weight={2} />
      {t("quiz.inARow", { count: run })}
      {live && isRunMilestone(run) && SPARKS.map(([dx, dy, color], i) => (
        <span
          key={i}
          aria-hidden
          className="study-fx-spark"
          style={{ background: color, "--dx": `${dx}px`, "--dy": `${dy}px` } as CSSProperties}
        />
      ))}
    </span>
  );
}
