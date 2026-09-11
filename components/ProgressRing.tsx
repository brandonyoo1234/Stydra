"use client";

import type { ReactNode } from "react";

/**
 * Theme-aware circular progress ring. Track + fill use CSS theme vars.
 *
 * A ring is a fraction, and `null` is a fraction whose denominator nobody
 * counted. Drawn as a number it is not merely wrong, it is wrong in the
 * flattering direction: both screens here divide today's work by today's queue,
 * and a queue that failed to load arrives as zero left to do — a full ring, a
 * tick and a party emoji over a day the student has not had. So an unknown
 * progress draws nothing at all, including the children, which are the same
 * fraction written out ("12/20") and have no honest denominator either.
 *
 * Not only `null`. `NaN` is what a division whose denominator went missing
 * actually produces, and it is the flattering answer twice over: it reaches
 * the DOM as `stroke-dashoffset="NaN"`, which an SVG engine reads as 0 — no
 * offset, the whole circumference drawn, a completely full ring. A fraction is
 * a finite number or it is not a fraction.
 *
 * The rule lives here rather than at each call site for the reason
 * components/UsageMeter gives about its own — one place per caller is one place
 * to forget, and the next screen to draw a ring inherits nothing — and it is
 * the same rule `isFinite` is doing there.
 */
export function ProgressRing({
  progress,
  size = 120,
  stroke = 10,
  children,
  trackColor = "var(--border)",
  fillColor = "var(--primary)",
}: {
  /** 0–100, or `null`/`undefined` for a fraction nobody could compute. */
  progress: number | null | undefined;
  size?: number;
  stroke?: number;
  children?: ReactNode;
  trackColor?: string;
  fillColor?: string;
}) {
  if (typeof progress !== "number" || !Number.isFinite(progress)) return null;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(100, progress));
  const offset = c - (clamped / 100) * c;

  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      {/* The ring draws a number its own children already say — "12/20" and
          the label under it, on both screens that render this. Unhidden it
          reached the accessibility tree as an unnamed graphic, which is
          announced as nothing at all: a stop on the way through with no
          content. `focusable="false"` because a bare `<svg>` is a tab stop in
          some engines, and a hidden tab stop is worse than a named one. */}
      <svg width={size} height={size} className="-rotate-90" aria-hidden focusable="false">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={trackColor} strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={fillColor}
          strokeWidth={stroke}
          strokeDasharray={c}
          strokeDashoffset={offset}
          strokeLinecap="round"
          style={{ transition: "stroke-dashoffset var(--dur-base) var(--ease-out)" }}
        />
      </svg>
      <div className="tnum absolute inset-0 flex flex-col items-center justify-center text-center">{children}</div>
    </div>
  );
}
