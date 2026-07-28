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
 * The pre-async-clipboard method: put the text in a field, select it, and let
 * the browser copy the selection.
 *
 * The textarea has to be in the document and visible enough to hold a
 * selection, so it can't be `display: none`. Fixed position at the top with
 * zero opacity keeps it off-screen without scrolling the page — a plain
 * off-screen `left: -9999px` scrolls sideways on iOS when it takes focus.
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
  }
}
