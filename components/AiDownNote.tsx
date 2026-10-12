"use client";

import type { ReactNode } from "react";
import { S } from "@/lib/theme-tokens";

/**
 * "This is on our side": the one line a screen adds when /api/health/ai has
 * said the AI is down (lib/use-ai-health.ts).
 *
 * Muted and a `status`, never an alert. The failure it sits under has already
 * been announced in red; this is the part that is not a failure: nothing was
 * counted, nothing was lost, and the cards already saved do not need the AI.
 *
 * `children` follow the sentence. /upload hands in the link to Daily Review,
 * which is the thing a student can still do. The link is the caller's and not
 * written here on purpose: /upgrade draws this component too, a visitor there
 * may not be signed in, and a link to a signed-in screen inside a component a
 * public page renders is a way out that ends at the sign-in form
 * (tests/public-exits.test.ts).
 *
 * `data-ai-down` is what the page walk and the tests find it by.
 */
export function AiDownNote({ text, children, className = "" }: {
  text: string;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <p role="status" data-ai-down className={`text-sm leading-relaxed ${className}`} style={{ color: S.muted }}>
      {text}
      {children && <> {children}</>}
    </p>
  );
}
