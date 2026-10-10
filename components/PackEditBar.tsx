"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { S } from "@/lib/theme-tokens";
import { bottomReserved } from "@/lib/bottom-reserve";
import { watchEditBar } from "@/lib/edit-bar";
import { Icon } from "@/components/Icon";

/**
 * Cancel and Save for the pack editor, on the screen from any card.
 *
 * Sticky rather than fixed, and placed after the last card, for the reason
 * components/StartStudyingBar.tsx gives: at the foot of the page it is in the
 * flow under the last card, so it can never sit over it for good, and above
 * that it rides the bottom edge, over the phone tab bar. lib/edit-bar.ts has
 * the numbers this replaced.
 *
 * The two buttons are the page's, passed as children, so the presses and the
 * labels stay beside `cancelEdits` and `saveEdits` where the tests that hold
 * them read. The row wraps: Cancel's label becomes a question once it has been
 * pressed over a change, and that question is a sentence, so on a phone the
 * page gives it a row of its own instead of squeezing Save.
 *
 * `error` is the failed save, said here because here is where Save was pressed.
 * It can be put away, like the same sentence outside the editor: it sat over
 * the last card until the next Save or a Cancel, and Cancel costs the rewrite.
 * `onDismiss` only clears the sentence. Save stays where it was.
 */
export function PackEditBar({ error, onDismiss, closeLabel, children }: {
  error: string | null;
  onDismiss: () => void;
  /** The X's name in the reader's language: the page's `common.close`. */
  closeLabel: string;
  children: ReactNode;
}) {
  const bar = useRef<HTMLDivElement>(null);
  const [below, setBelow] = useState(0);

  useLayoutEffect(() => {
    // Placed before the first paint and kept placed. lib/edit-bar.ts has what
    // it listens to, and why the first placing is no event's to do.
    return watchEditBar({
      win: window,
      doc: document,
      Observer: MutationObserver,
      reserved: bottomReserved,
      bar: () => bar.current,
      setBelow: (px) => setBelow((was) => (was === px ? was : px)),
    });
  }, []);

  return (
    <div ref={bar} data-edit-bar=""
      className="sticky z-20 -mx-4 sm:-mx-6 mt-8 px-4 sm:px-6 pt-3"
      style={{
        bottom: `${below}px`,
        // The tab bar pads itself for the home indicator; with nothing under
        // the bar, the bar does.
        paddingBottom: below ? "0.75rem" : "calc(0.75rem + var(--safe-bottom))",
        background: S.bg,
        borderTop: `1px solid ${S.border}`,
      }}>
      {error && (
        <div role="alert" data-edit-error="" className="mb-2 flex items-start gap-2 text-sm" style={{ color: "#F87171" }}>
          <p className="min-w-0 flex-1 py-3">{error}</p>
          <button type="button" onClick={onDismiss} aria-label={closeLabel}
            className="flex h-11 w-11 shrink-0 items-center justify-center"><Icon name="x" size={16} weight={2} /></button>
        </div>
      )}
      <div className="flex flex-wrap gap-2 sm:justify-end">{children}</div>
    </div>
  );
}
