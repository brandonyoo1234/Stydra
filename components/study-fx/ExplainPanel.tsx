"use client";

import type { ReactNode } from "react";
import { useI18n } from "@/app/language-provider";
import { Icon } from "@/components/Icon";
import { S } from "@/lib/theme-tokens";

/**
 * What a wrong answer gets: the right answer in words, then why.
 *
 * The answer comes first and does not wait for the model. It is already known
 * the moment the press lands, and it is the half of this panel a student
 * needs if the explanation is slow, fails or was never bought.
 *
 * The "why" is the metered half. While it loads it holds the room a
 * three-sentence answer takes, in grey lines, and keeps that room when the
 * text arrives, so the Next button underneath is where it was. The reserve is
 * taller on a phone because the same sentences wrap into more lines there.
 *
 * Both paragraphs are `wrap-anywhere`: an option or a reply holding one long
 * unbroken word (or Korean with no spaces) otherwise sticks out of the panel.
 *
 * The answer line is `aria-hidden`: this sits inside the quiz's live region,
 * which already says "The correct answer is …" in a sentence a translator
 * wrote, and the region is atomic.
 *
 * A reason that could not be had is `error`, and it is drawn as that: muted,
 * in the room the reason would have taken, with Try again under it when the
 * page hands over `onRetry`. It used to arrive as `explanation` and be printed
 * in the reason's own ink, a sentence about the request standing where the
 * reason for the answer goes, and there was nothing to press. The page leaves
 * `onRetry` out for a refusal that asking again cannot change
 * (lib/explain-failure.ts). The button is 44 px tall and sits inside the
 * reserve, so Next is where it was.
 */
export function ExplainPanel({
  answer,
  loading,
  explanation,
  error,
  onRetry,
  children,
}: {
  answer: string;
  loading: boolean;
  explanation: string | null;
  /** The sentence for a reason that could not be had. Never the reason. */
  error?: string | null;
  /** Ask again. Left out when asking again would get the same refusal. */
  onRetry?: () => void;
  /** The "this stops early" note, when the reply hit its ceiling. */
  children?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <div className="study-fx-reveal">
      <div aria-hidden className="flex items-start gap-2.5">
        <span
          className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full"
          style={{ background: S.primary, color: S.primaryDark }}
        >
          <Icon name="check" size={13} weight={2.75} />
        </span>
        <p className="min-w-0 text-[15px] font-semibold leading-snug wrap-anywhere" style={{ color: S.text }}>
          <span className="label mb-0.5 block" style={{ color: S.primary }}>{t("quiz.theAnswer")}</span>
          {answer}
        </p>
      </div>
      <div className="mt-3 min-h-[12rem] border-t pt-3 sm:min-h-[9rem]" style={{ borderColor: S.border }}>
        <p className="label mb-1.5 flex items-center gap-1.5" style={{ color: S.muted }}>
          <Icon name="bulb" size={13} />
          {loading ? t("quiz.explaining") : t("quiz.why")}
        </p>
        {loading ? (
          <div aria-hidden className="space-y-2 pt-1">
            <div className="skeleton h-3 w-full rounded" />
            <div className="skeleton h-3 w-11/12 rounded" />
            <div className="skeleton h-3 w-3/5 rounded" />
          </div>
        ) : explanation ? (
          <div className="study-fx-reveal">
            {/* `whitespace-pre-wrap`, not `pre-line`: the explanation keeps the
                indent of a fenced block (`plainProse`), and pre-line folded
                it away, which makes Python a different program. Every other
                line arrives trimmed, so only code changes. */}
            <p className="max-w-[var(--measure)] whitespace-pre-wrap text-[15px] leading-relaxed wrap-anywhere" style={{ color: S.text }}>
              {explanation}
            </p>
            {children}
          </div>
        ) : error ? (
          <div className="study-fx-reveal" data-explain-failed>
            <p className="max-w-[var(--measure)] text-[15px] leading-relaxed wrap-anywhere" style={{ color: S.muted }}>
              {error}
            </p>
            {onRetry && (
              <button type="button" onClick={onRetry} data-explain-retry className="btn-ghost mt-3 min-h-11 max-w-full px-4 text-sm wrap-anywhere">
                {t("common.retry")}
              </button>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
