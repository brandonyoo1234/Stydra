"use client";
import { useState, useEffect, useRef } from "react";
import { copyText, reportCopy, type CopyState } from "@/lib/clipboard";

const EMAIL = "brandonyoo3147@gmail.com";

// Deliberately in English, unlike the rest of the app: the only two pages that
// render these are /terms and /privacy, whose bodies are untranslated legal
// text. One Spanish word in the middle of an English contract would read
// stranger than the English one does.
const OK = "copied";
const FAILED = "copy failed — select it and press Ctrl/Cmd+C";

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
 */
export function copyLabel(rest: string, state: CopyState): string {
  if (state === "idle") return rest;
  return `${rest} — ${state === "ok" ? OK : FAILED}`;
}

// For pages that render their body as an HTML string (dangerouslySetInnerHTML),
// where a React <CopyEmail> can't be embedded. Mount this once; it delegates
// clicks on any `.copy-email` element to copy the address with feedback.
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

export function CopyEmail({ className, style }: { className?: string; style?: React.CSSProperties }) {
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
    <button
      onClick={() => void handleCopy()}
      className={className}
      style={{
        background: "none",
        border: "none",
        padding: 0,
        cursor: "pointer",
        textDecoration: "underline",
        textUnderlineOffset: 4,
        ...style,
      }}
    >
      {copyLabel(EMAIL, state)}
    </button>
  );
}
