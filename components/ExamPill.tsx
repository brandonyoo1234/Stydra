"use client";

import { S } from "@/lib/theme-tokens";
import { useI18n } from "@/app/language-provider";
import { examUrgency } from "@/lib/spaced-repetition";
import { Icon } from "@/components/Icon";

/**
 * The exam-date pill: on every dashboard card that has a date set, and again at
 * the top of that pack. One fact, drawn on two screens — and until this file
 * existed it was written out twice, so the two copies disagreed about it.
 *
 * The pack page had a state for the day itself and the dashboard didn't. On the
 * morning of the exam — the one day the whole feature is for — the pack said
 * "Exam is today!" and the card for that same pack said "Exam in 0 days".
 *
 * A date that had gone by was a primary-coloured 📅 on one screen and a red ✓
 * on the other, and the ✓ was the worst of it. A tick means you did well; this
 * pill means the date you set is behind you, the countdown has stopped counting
 * and the study plan built against it is describing a week that has happened.
 * The string under it read "Exam passed", which in English is what you say when
 * somebody got a passing grade — and the nine translations had split down that
 * seam, five of them saying the exam was over and two saying it went well.
 *
 * Which is why the strings live under `exam` now rather than under a screen.
 * There is one pill, so there is one set of words for it.
 */

/**
 * Neither is a page colour and neither is in any theme's palette: a deadline is
 * amber and a missed one is red on all five themes, the same way an error is.
 */
const OVER = "#F87171";
const SOON = "#F59E0B";

export function ExamPill({ daysLeft }: { daysLeft: number | null }) {
  const { t } = useI18n();
  const urgency = examUrgency(daysLeft);
  if (urgency === null || daysLeft === null) return null;

  const accent = urgency === "over" ? OVER : urgency === "soon" ? SOON : S.primary;

  return (
    <div
      className="tnum inline-flex w-fit items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium"
      style={{
        background: `color-mix(in srgb, ${accent} 12%, var(--bg))`,
        border: `1px solid color-mix(in srgb, ${accent} 40%, var(--bg))`,
        color: accent,
      }}
    >
      <Icon name={urgency === "soon" ? "warn" : "calendar"} size={14} />
      {urgency === "over"
        ? t("exam.over")
        : daysLeft === 0
          ? t("exam.today")
          : t("exam.daysLeft", { count: daysLeft })}
    </div>
  );
}
