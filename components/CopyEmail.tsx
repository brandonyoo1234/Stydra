"use client";
import { useState } from "react";

const EMAIL = "brandonyoo3147@gmail.com";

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
