"use client";
import { useState, useEffect } from "react";

const EMAIL = "brandonyoo3147@gmail.com";

// For pages that render their body as an HTML string (dangerouslySetInnerHTML),
// where a React <CopyEmail> can't be embedded. Mount this once; it delegates
// clicks on any `.copy-email` element to copy the address with "Copied!" feedback.
export function CopyEmailDelegate() {
  useEffect(() => {
    function onClick(e: MouseEvent) {
      const el = (e.target as HTMLElement)?.closest?.(".copy-email") as HTMLElement | null;
      if (!el) return;
      navigator.clipboard.writeText(EMAIL);
      const original = el.textContent;
      el.textContent = "✓ Copied!";
      setTimeout(() => { if (original) el.textContent = original; }, 2000);
    }
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);
  return null;
}

export function CopyEmail({ className, style }: { className?: string; style?: React.CSSProperties }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(EMAIL);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <button
      onClick={handleCopy}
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
      {copied ? "✓ Copied!" : EMAIL}
    </button>
  );
}
