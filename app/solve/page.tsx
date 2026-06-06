"use client";

import Link from "next/link";
import Image from "next/image";
import { useState, useRef } from "react";

const S = {
  bg: "#0A1510", surface: "#111D16", border: "#1E3028",
  primary: "#10B981", primaryDark: "#0A1510",
  text: "#F0FDF4", muted: "#4B7A5E", accent: "#86EFAC",
};

function renderText(content: string) {
  const clean = (str: string) => str.replace(/\*\*/g, "").replace(/\*/g, "");
  return (
    <div className="space-y-1.5">
      {content.split("\n").map((line, j) => {
        if (line.startsWith("# "))
          return <p key={j} className="font-bold text-sm mt-2" style={{ color: S.primary }}>{clean(line.replace("# ", ""))}</p>;
        if (line.startsWith("## "))
          return <p key={j} className="font-semibold text-sm mt-2" style={{ color: S.accent }}>{clean(line.replace("## ", ""))}</p>;
        if (line.match(/^\d+\./))
          return <p key={j} className="text-sm pl-2 mt-1" style={{ color: S.text }}>{clean(line)}</p>;
        if (line.startsWith("- ") || line.startsWith("* "))
          return <p key={j} className="text-sm pl-2" style={{ color: S.text }}>• {clean(line.replace(/^[-*] /, ""))}</p>;
        if (line.trim() === "")
          return <div key={j} className="h-1" />;
        const fullBold = line.match(/^\*\*(.*)\*\*$/);
        if (fullBold)
          return <p key={j} className="font-semibold text-sm mt-1" style={{ color: S.primary }}>{fullBold[1]}</p>;
        return <p key={j} className="text-sm leading-relaxed" style={{ color: S.text }}>{clean(line)}</p>;
      })}
    </div>
  );
}

export default function SolvePage() {
  const [image, setImage] = useState<string | null>(null);
  const [mimeType, setMimeType] = useState<string>("image/jpeg");
  const [loading, setLoading] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const [solution, setSolution] = useState<string | null>(null);
  const [showSolution, setShowSolution] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [subject, setSubject] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);

  function handleFile(file: File) {
    setMimeType(file.type as string);
    const reader = new FileReader();
    reader.onload = (e) => {
      const result = e.target?.result as string;
      const base64 = result.split(",")[1];
      setImage(base64);
      setHint(null);
      setSolution(null);
      setShowSolution(false);
      setError(null);
      setSubject(null);
      setProblem(null);
    };
    reader.readAsDataURL(file);
  }

  async function analyze() {
    if (!image) return;
    setLoading(true);
    setError(null);
    setHint(null);
    setSolution(null);
    setShowSolution(false);

    try {
      const res = await fetch("/api/solve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageBase64: image, mimeType }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to analyze");

      // Parse hint response
      const hintLines = data.hint.split("\n");
      let subjectLine = "";
      let problemLine = "";
      let hintLine = "";

      for (const line of hintLines) {
        if (line.startsWith("SUBJECT:")) subjectLine = line.replace("SUBJECT:", "").trim();
        else if (line.startsWith("PROBLEM:")) problemLine = line.replace("PROBLEM:", "").trim();
        else if (line.startsWith("HINT:")) hintLine = line.replace("HINT:", "").trim();
      }

      setSubject(subjectLine || null);
      setProblem(problemLine || null);
      setHint(hintLine || data.hint);
      setSolution(data.solution);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    }

    setLoading(false);
  }

  function reset() {
    setImage(null);
    setHint(null);
    setSolution(null);
    setShowSolution(false);
    setError(null);
    setSubject(null);
    setProblem(null);
  }

  return (
    <div className="min-h-screen font-sans" style={{ background: S.bg, color: S.text }}>
      <nav className="mx-auto flex max-w-3xl items-center justify-between px-6 py-6">
        <Link href="/" className="flex items-center gap-2">
          <Image src="/logo.png" alt="Stydra" width={40} height={40} className="rounded-md" />
          <span className="text-xl font-semibold tracking-tight">Stydra</span>
        </Link>
        <Link href="/dashboard" className="rounded-full px-4 py-2 text-sm font-medium transition"
          style={{ border: `1px solid ${S.border}`, color: S.accent }}>
          My packs
        </Link>
      </nav>

      <main className="mx-auto max-w-3xl px-6 pb-24 pt-8">
        <div className="mb-8">
          <h1 className="text-3xl font-semibold tracking-tight">Problem Solver</h1>
          <p className="mt-2" style={{ color: S.muted }}>
            Upload a photo of any problem. Get a hint first — then reveal the full solution when you're ready.
          </p>
        </div>

        {/* Upload area */}
        {!image && (
          <div className="space-y-4">
            <div
              onClick={() => fileRef.current?.click()}
              className="rounded-2xl p-12 text-center cursor-pointer transition"
              style={{ background: S.surface, border: `2px dashed ${S.border}` }}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const file = e.dataTransfer.files[0];
                if (file) handleFile(file);
              }}
              onMouseEnter={(e) => (e.currentTarget.style.borderColor = S.primary)}
              onMouseLeave={(e) => (e.currentTarget.style.borderColor = S.border)}>
              <div className="text-5xl mb-4">📸</div>
              <p className="font-medium text-lg" style={{ color: S.text }}>Drop your photo here</p>
              <p className="text-sm mt-1" style={{ color: S.muted }}>or click to browse your files</p>
              <p className="text-xs mt-3" style={{ color: S.muted }}>Supports JPG, PNG, WEBP</p>
            </div>

            <input ref={fileRef} type="file" accept="image/*" className="hidden"
              onChange={(e) => { const file = e.target.files?.[0]; if (file) handleFile(file); }} />
            <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden"
              onChange={(e) => { const file = e.target.files?.[0]; if (file) handleFile(file); }} />

            <button
                onClick={() => cameraRef.current?.click()}
                className="w-full rounded-2xl py-4 text-sm font-medium transition sm:hidden"
                style={{ border: `1px solid ${S.border}`, color: S.accent }}>
                📷 Take a photo with camera
            </button>

            <div className="rounded-2xl p-4" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
              <p className="text-sm font-medium mb-2" style={{ color: S.accent }}>Works with:</p>
              <div className="grid grid-cols-2 gap-2">
                {["Math equations", "Science problems", "History questions", "Biology diagrams", "Chemistry formulas", "Essay prompts", "Physics problems", "Any subject"].map((s) => (
                  <div key={s} className="flex items-center gap-2 text-sm" style={{ color: S.muted }}>
                    <span style={{ color: S.primary }}>✓</span> {s}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Image preview */}
        {image && !hint && (
          <div className="space-y-4">
            <div className="rounded-2xl overflow-hidden" style={{ border: `1px solid ${S.border}` }}>
              <img src={`data:${mimeType};base64,${image}`} alt="Problem" className="w-full object-contain max-h-96" />
            </div>
            <div className="flex gap-3">
              <button onClick={analyze} disabled={loading}
                className="flex-1 rounded-full py-3.5 text-sm font-medium transition disabled:opacity-60"
                style={{ background: S.primary, color: S.primaryDark, fontWeight: 700 }}>
                {loading ? (
                  <span className="flex items-center justify-center gap-2">
                    <span className="h-4 w-4 rounded-full border-2 border-t-transparent animate-spin"
                      style={{ borderColor: S.primaryDark, borderTopColor: "transparent" }} />
                    Analyzing...
                  </span>
                ) : "Analyze problem →"}
              </button>
              <button onClick={reset}
                className="rounded-full px-5 py-3.5 text-sm font-medium transition"
                style={{ border: `1px solid ${S.border}`, color: S.muted }}>
                ✕ Clear
              </button>
            </div>
          </div>
        )}

        {error && (
          <div className="mt-4 rounded-2xl px-4 py-3"
            style={{ background: "#1A0F0F", border: "1px solid #3B1A1A" }}>
            <p className="text-sm" style={{ color: "#F87171" }}>{error}</p>
          </div>
        )}

        {/* Results */}
        {hint && (
          <div className="space-y-4">
            {/* Image thumbnail */}
            <div className="rounded-2xl overflow-hidden h-32" style={{ border: `1px solid ${S.border}` }}>
              <img src={`data:${mimeType};base64,${image}`} alt="Problem" className="w-full h-full object-cover" />
            </div>

            {/* Subject + problem */}
            {subject && (
              <div className="flex items-center gap-2 flex-wrap">
                <span className="rounded-full px-3 py-1 text-xs font-medium"
                  style={{ background: "#0F2318", border: `1px solid ${S.primary}`, color: S.primary }}>
                  {subject}
                </span>
                {problem && <p className="text-sm" style={{ color: S.muted }}>{problem}</p>}
              </div>
            )}

            {/* Hint */}
            <div className="rounded-2xl p-6" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
              <div className="flex items-center gap-2 mb-3">
                <span className="text-xl">💡</span>
                <h2 className="font-semibold" style={{ color: S.text }}>Your hint</h2>
              </div>
              <p className="text-sm leading-relaxed" style={{ color: S.accent }}>{hint}</p>
              <p className="text-xs mt-3" style={{ color: S.muted }}>
                Think about this first before revealing the solution.
              </p>
            </div>

            {/* See solution */}
            {!showSolution ? (
              <button
                onClick={() => setShowSolution(true)}
                className="w-full rounded-2xl py-4 text-sm font-medium transition"
                style={{ border: `1px solid ${S.border}`, color: S.muted }}
                onMouseEnter={(e) => { e.currentTarget.style.borderColor = S.primary; e.currentTarget.style.color = S.accent; }}
                onMouseLeave={(e) => { e.currentTarget.style.borderColor = S.border; e.currentTarget.style.color = S.muted; }}>
                👁 See full solution
              </button>
            ) : (
              <div className="rounded-2xl p-6" style={{ background: "#0F2318", border: `1px solid ${S.primary}` }}>
                <div className="flex items-center gap-2 mb-4">
                  <span className="text-xl">✅</span>
                  <h2 className="font-semibold" style={{ color: S.text }}>Full solution</h2>
                </div>
                {renderText(solution ?? "")}
              </div>
            )}

            {/* Try another */}
            <button onClick={reset}
              className="w-full rounded-2xl py-3 text-sm font-medium transition"
              style={{ border: `1px solid ${S.border}`, color: S.muted }}>
              ↩ Try another problem
            </button>
          </div>
        )}
      </main>
    </div>
  );
}