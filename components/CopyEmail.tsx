"use client";
import { useState, useEffect, useRef } from "react";
import { copyText } from "@/lib/clipboard";

const EMAIL = "brandonyoo3147@gmail.com";

// Deliberately in English, unlike the rest of the app: the only two pages that
// render these are /terms and /privacy, whose bodies are untranslated legal
// text. One Spanish word in the middle of an English contract would read
// stranger than the English one does.
const OK = "✓ Copied!";
const FAILED = "Select and copy — press Ctrl/Cmd+C";

// For pages that render their body as an HTML string (dangerouslySetInnerHTML),
// where a React <CopyEmail> can't be embedded. Mount this once; it delegates
// clicks on any `.copy-email` element to copy the address with feedback.
export function CopyEmailDelegate() {
  useEffect(() => {
    // What each button said before we started swapping its label, plus the
    // timer that will put it back. Without this the label was read straight
    // off the element on every click — so a second click inside the two-second
    // window captured "✓ Copied!" as the original, and its later timer wrote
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
        el.textContent = ok ? OK : FAILED;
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
  const [state, setState] = useState<"idle" | "ok" | "failed">("idle");
  const timer = useRef<number | null>(null);

  useEffect(() => () => { if (timer.current !== null) window.clearTimeout(timer.current); }, []);

  async function handleCopy() {
    const ok = await copyText(EMAIL);
    setState(ok ? "ok" : "failed");
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState("idle"), 2000);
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
        textUnderlineOffset: 3,
        ...style,
      }}
    >
      {state === "ok" ? OK : state === "failed" ? FAILED : EMAIL}
    </button>
  );
}
