"use client";
import { useState, useEffect, useRef } from "react";
import { copyText, reportCopy, type CopyState } from "@/lib/clipboard";
import { SUPPORT_EMAIL, SUPPORT_MAILTO } from "@/lib/support";

const EMAIL = SUPPORT_EMAIL;

// The English fallback, for the two pages that have no translator to ask:
// /terms and /privacy render untranslated legal text, and one Spanish word in
// the middle of an English contract would read stranger than the English one
// does. Every surface that *does* have a translator hands the words in — see
// `words` below — so the money pages no longer report a copy in English.
const OK = "copied";
// No keyboard instruction any more. It used to read "select it and press
// Ctrl/Cmd+C", which was written when /terms and /privacy were the only two
// pages rendering this control. They are not: this is now under the price on
// ten landing pages and on /upgrade, most of whose readers are on a phone with
// neither key, in a language that is not this sentence's. The address is its
// own label and stays selectable in every state, which is the whole of what
// the instruction was for — and it is what every other copy button in the app
// already says (`pack.copyFailed`, "Copy failed", in ten languages).
const FAILED = "copy failed";

/** The two words a copy can end in, resolved by whoever has a translator. */
export type CopyWords = { ok: string; failed: string };

/**
 * What the control reads while it reports `state`, given the label it reads at
 * rest — which here is the support address itself.
 *
 * The address is in all three, which is the whole of this function. Every other
 * copy button in the app is a button *beside* what it copies, labelled "Copy
 * link", and swapping that label for "Copied!" costs the reader nothing. This
 * one is not beside anything: on /terms and /privacy it is the address, sitting
 * inside a sentence of legal text, and it is the only route those pages offer
 * to a refund, a data request or closing an account.
 *
 * So the failure was the worst of the three. `copyText` returns false exactly
 * where there is no clipboard to write to — a plain-http origin, a school
 * network terminating TLS at a proxy, a Safari write outside a gesture — and
 * the answer to that was to replace the address with the words "Select and
 * copy". An instruction printed in place of the thing it is an instruction
 * about, on the reader who has just been told the app cannot do it for them.
 *
 * `words` is optional and defaulted *inside* this function rather than at the
 * call sites: the two English strings can then only reach a screen through the
 * one expression that keeps the address beside them, which is the rule
 * tests/copy-address-stays.test.ts holds this file to.
 */
export function copyLabel(rest: string, state: CopyState, words?: CopyWords): string {
  if (state === "idle") return rest;
  const said = state === "ok" ? words?.ok ?? OK : words?.failed ?? FAILED;
  return `${rest} — ${said}`;
}

// For pages that render their body as an HTML string (dangerouslySetInnerHTML),
// where a React <CopyEmail> can't be embedded. Mount this once; it delegates
// clicks on any `.copy-email` element to copy the address with feedback.
//
// Those elements are `<a href="mailto:…">` now rather than `<button>`, so the
// tap that copies also opens a mail composer where there is one — see the note
// on the anchor in `CopyEmail` below. Nothing here changes for that: the
// listener is on the document, the delegate does not call `preventDefault`,
// and the copy is started from inside the same gesture that follows the link.
export function CopyEmailDelegate() {
  useEffect(() => {
    // What each button said before we started swapping its label, plus the
    // timer that will put it back. Without this the label was read straight
    // off the element on every click — so a second click inside the two-second
    // window captured "Copied!" as the original, and its later timer wrote
    // that back for good. The contact address on the page became the word
    // "Copied" until a reload, and on /privacy that address is the only route
    // to a refund or a data request. Clicking twice at a button that gave no
    // feedback for its first frame is not unusual behaviour.
    const labels = new WeakMap<HTMLElement, { original: string; timer: number }>();

    function onClick(e: MouseEvent) {
      const el = (e.target as HTMLElement)?.closest?.(".copy-email") as HTMLElement | null;
      if (!el) return;

      const pending = labels.get(el);
      if (pending) window.clearTimeout(pending.timer);
      const original = pending?.original ?? el.textContent ?? EMAIL;

      // The label waits for the copy to resolve. Claiming success before the
      // write has happened — or at all, when there is no clipboard to write
      // to — is what this replaces.
      void copyText(EMAIL).then((ok) => {
        el.textContent = copyLabel(original, ok ? "ok" : "failed");
        const timer = window.setTimeout(() => {
          el.textContent = original;
          labels.delete(el);
        }, 2000);
        labels.set(el, { original, timer });
      });
    }

    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);
  return null;
}

/**
 * The support address: one tap, two routes.
 *
 * It was a copy-only `<button>`. The promise it answers — "email us within 7
 * days of your first payment for a full refund" — asks the reader to send a
 * message, and a clipboard write is not that: it is the first of three steps
 * (copy, leave, find a mail app, paste) that a reader has to already know are
 * coming. So the control is an anchor now, and a tap opens the composer with
 * the address already in the To: field.
 *
 * The copy did not go away, and that is the point rather than a hedge. The
 * large majority of this product's paid traffic arrives inside Instagram's
 * in-app browser, where `mailto:` frequently does nothing at all and does it
 * silently — a reader who taps and sees no composer has been given nothing by
 * a bare `mailto:`. Here the same tap has already written the address to the
 * clipboard and the label says so, so the nothing that happens is a nothing
 * with the address in hand. Both routes, on one gesture, in the order that
 * costs a working mail client nothing.
 *
 * `words` is how a page with a translator hands in its own "copied" and "copy
 * failed"; /terms and /privacy have none and get the English above.
 */
export function CopyEmail({
  className,
  style,
  words,
}: {
  className?: string;
  style?: React.CSSProperties;
  words?: CopyWords;
}) {
  const [state, setState] = useState<CopyState>("idle");
  const timer = useRef<number | null>(null);

  useEffect(() => () => { if (timer.current !== null) window.clearTimeout(timer.current); }, []);

  async function handleCopy() {
    // Through `reportCopy` rather than a timeout written out here, which is the
    // same window every other copy button in the app shows — see
    // lib/clipboard.ts for what an unowned countdown does to a second press.
    reportCopy(timer, setState, (await copyText(EMAIL)) ? "ok" : "failed");
  }

  return (
    <a
      href={SUPPORT_MAILTO}
      // No `preventDefault`: the composer is the primary route and the copy is
      // what survives its absence. The write is started from inside the click
      // handler, so it is still part of the user gesture Safari requires.
      onClick={() => void handleCopy()}
      className={className}
      style={{
        textDecoration: "underline",
        textUnderlineOffset: 4,
        ...style,
      }}
    >
      {copyLabel(EMAIL, state, words)}
    </a>
  );
}
