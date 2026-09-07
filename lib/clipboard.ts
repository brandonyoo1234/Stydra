/**
 * Copy text, and say whether it actually worked.
 *
 * Every copy button in the app used to be written as
 * `navigator.clipboard.writeText(x); setCopied(true)` — a fire-and-forget call
 * followed by an unconditional "Copied!". Both halves of that are wrong:
 *
 *  - `navigator.clipboard` is undefined outside a secure context, so the call
 *    throws a TypeError before the promise exists at all. That is every
 *    plain-http origin: a phone testing against a laptop's LAN address, a
 *    school network that terminates TLS at a proxy.
 *  - Even where it exists, `writeText` rejects. "Document is not focused" is
 *    the common one (a click that lands while a devtools pane or another
 *    window holds focus), and Safari rejects a write it doesn't consider part
 *    of a user gesture.
 *
 * In both cases the old code showed a green "✓ Copied!" and the student
 * pasted whatever was in their clipboard before. For a share or invite link
 * that means a friend gets nothing; for the support address on /privacy it
 * means the one route to a refund quietly fails.
 *
 * The fallback is `document.execCommand("copy")`, which is deprecated and
 * still the only thing that works in an insecure context. It only runs after
 * the modern API has already failed, so nothing is lost by trying it. It is
 * not a guarantee either — hence the boolean, which is the actual point of
 * this module. A caller that gets `false` has to say so.
 */
/**
 * What a copy button is showing. Three states, because "idle" and "copied" —
 * the two the buttons used to have — leave nowhere to put a failure, and a
 * button with nowhere to put a failure reports success instead.
 */
export type CopyState = "idle" | "ok" | "failed";

/**
 * Put a copy report on the screen, and take it off again two seconds later —
 * cancelling whatever countdown an earlier press left running.
 *
 * The cancelling is the whole of this. Every button wrote the window itself, as
 * `setState(ok ? "ok" : "failed")` followed by a bare
 * `setTimeout(() => setState("idle"), 2000)`, and a bare timeout belongs to
 * nobody: it fires two seconds after *its own* press and clears whatever the
 * control happens to be saying by then, including an answer a later press put
 * there.
 *
 * That is not a race that needs bad luck. `copyText` returns false every single
 * time on an origin with no clipboard — plain http, a school network
 * terminating TLS at a proxy — and pressing again is exactly what somebody does
 * when a button tells them a copy failed. So: press, read "Copy failed", press
 * again a second and a half later, read "Copy failed" for a hundred
 * milliseconds, and then watch the first press's countdown put the button back
 * to "Copy link" while the clipboard still holds whatever was in it this
 * morning. The screen stops saying the one thing it knows, at the moment it has
 * just been told again, and the student pastes the wrong thing into the chat.
 *
 * The same erasure runs the other way on a working origin: copy, copy again,
 * and the tick vanishes half a second after the second press.
 *
 * Passing `"idle"` withdraws a report rather than raising one — for the screens
 * that change the URL under a button that has just claimed to have copied it.
 * It cancels the countdown too, which a bare `setState("idle")` did not: the
 * orphan then fired over whatever the next press had said.
 */

/** Where the countdown lives between presses — a `useRef`, or a plain object in a test. */
export type Pending = { current: number | null };

/** The two timer calls, named so a test can drive the window without waiting on it. */
export type Clock = {
  setTimeout: (fn: () => void, ms: number) => number;
  clearTimeout: (id: number) => void;
};

/** How long a copy report stays readable. */
export const COPY_REPORT_MS = 2000;

const browserClock: Clock = {
  setTimeout: (fn, ms) => window.setTimeout(fn, ms),
  clearTimeout: (id) => window.clearTimeout(id),
};

export function reportCopy(
  pending: Pending,
  show: (state: CopyState) => void,
  state: CopyState,
  clock: Clock = browserClock,
): void {
  // Before anything is shown, so the press that is speaking owns the only
  // countdown running against the control.
  if (pending.current !== null) {
    clock.clearTimeout(pending.current);
    pending.current = null;
  }

  show(state);

  // Nothing to take back down, and scheduling here would hand the next press an
  // orphan to inherit.
  if (state === "idle") return;

  pending.current = clock.setTimeout(() => {
    pending.current = null;
    show("idle");
  }, COPY_REPORT_MS);
}

export async function copyText(text: string): Promise<boolean> {
  if (!text) return false;

  // The try covers both shapes of failure, which is the point: on an insecure
  // origin `navigator.clipboard` is undefined and reading `.writeText` off it
  // throws synchronously, while a real clipboard rejects asynchronously. The
  // optional chaining just keeps the ordinary "no clipboard here" case from
  // being routed through an exception.
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Rejected — fall through and try the old way.
  }

  return legacyCopy(text);
}

/**
 * As much of the focused element as this needs to put it back — every one of
 * them optional, because `document.activeElement` is an `Element` and only some
 * of those are fields with a caret.
 */
type Focusable = Element & {
  focus?: () => void;
  selectionStart?: number | null;
  selectionEnd?: number | null;
  setSelectionRange?: (start: number, end: number) => void;
};

/**
 * The pre-async-clipboard method: put the text in a field, select it, and let
 * the browser copy the selection.
 *
 * The textarea has to be in the document and visible enough to hold a
 * selection, so it can't be `display: none`. Fixed position at the top with
 * zero opacity keeps it off-screen without scrolling the page — a plain
 * off-screen `left: -9999px` scrolls sideways on iOS when it takes focus.
 *
 * And it puts back what it took. `select()` moves focus, and the browser does
 * not give it back: focus lands on `<body>`, a phone's keyboard closes, and the
 * caret in whatever field somebody was in is gone. That matters most in the one
 * place this function is the fallback *for* — /pack/[id] and /upgrade draw the
 * link in a read-only field on a refusal and select it, so the student can copy
 * it by hand, and pressing the button once more used to clear the selection
 * they were about to act on.
 */
function legacyCopy(text: string): boolean {
  if (typeof document === "undefined") return false;

  const field = document.createElement("textarea");
  field.value = text;
  field.setAttribute("readonly", "");
  field.setAttribute("aria-hidden", "true");
  field.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;padding:0;border:none;opacity:0;";
  document.body.appendChild(field);

  // Whatever the student had selected is theirs; put it back afterwards.
  const previous = document.getSelection()?.rangeCount ? document.getSelection()!.getRangeAt(0) : null;
  // And whatever had focus, with its caret where they left it. `document.body`
  // is "nothing was focused", which is not a thing to focus back.
  const focused = document.activeElement as Focusable | null;
  const restoreFocus = focused && focused !== document.body ? focused : null;
  const caret: [number, number] | null =
    restoreFocus && typeof restoreFocus.selectionStart === "number"
      ? [restoreFocus.selectionStart, restoreFocus.selectionEnd ?? restoreFocus.selectionStart]
      : null;

  try {
    field.select();
    field.setSelectionRange(0, text.length); // iOS ignores select() on a readonly field
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    field.remove();
    if (previous) {
      const sel = document.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(previous);
    }
    if (typeof restoreFocus?.focus === "function") {
      restoreFocus.focus();
      // `setSelectionRange` throws on an input whose type has no selection —
      // email, number — but those never reported one above either.
      if (caret && typeof restoreFocus.setSelectionRange === "function") {
        try {
          restoreFocus.setSelectionRange(caret[0], caret[1]);
        } catch {
          /* a field with no caret to put back */
        }
      }
    }
  }
}
