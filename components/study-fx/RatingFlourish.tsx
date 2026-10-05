"use client";

import { useState } from "react";
import { Icon } from "@/components/Icon";
import { ratingFlourish, type RatingCounts } from "@/lib/study-fx";

/**
 * The small mark that lifts off the end of the review's progress bar when a
 * card is rated Got it (a check) or Easy (a gold star).
 *
 * It reads the session's counters and works out what was pressed from how they
 * moved, so the review's `rate` is not asked to say. The comparison is done
 * while rendering, React's "derive from the previous props" shape, so there is
 * no effect and no frame in which the old flourish is still up.
 *
 * It rests invisible. The stylesheet moves and shows it only for a reader who
 * has not asked for less motion; nobody else sees anything here at all.
 */
export function RatingFlourish({ rated, easy, hard, at }: RatingCounts & { at: number }) {
  const [seen, setSeen] = useState<RatingCounts>({ rated, easy, hard });
  const [kind, setKind] = useState<"good" | "easy" | null>(null);
  if (seen.rated !== rated || seen.easy !== easy || seen.hard !== hard) {
    setSeen({ rated, easy, hard });
    setKind(ratingFlourish(seen, { rated, easy, hard }));
  }
  if (!kind) return null;
  return (
    <span
      key={rated}
      aria-hidden
      data-kind={kind}
      className="study-fx-flourish"
      style={{ left: `${Math.min(Math.max(at, 4), 96)}%` }}
    >
      <Icon name={kind === "easy" ? "star" : "check"} size={14} weight={2.5} />
    </span>
  );
}
