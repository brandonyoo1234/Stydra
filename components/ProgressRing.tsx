"use client";

import type { ReactNode } from "react";

/** Theme-aware circular progress ring. Track + fill use CSS theme vars. */
export function ProgressRing({
  progress,
  size = 120,
  stroke = 10,
  children,
  trackColor = "var(--border)",
  fillColor = "var(--primary)",
}: {
  progress: number; // 0–100
  size?: number;
  stroke?: number;
  children?: ReactNode;
  trackColor?: string;
  fillColor?: string;
}) {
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
          style={{ transition: "stroke-dashoffset 0.9s cubic-bezier(0.22,1,0.36,1)" }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">{children}</div>
    </div>
  );
}
