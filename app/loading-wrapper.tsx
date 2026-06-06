"use client";

import { useState, useEffect, useRef } from "react";
import Image from "next/image";
import { createClient } from "@supabase/supabase-js";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!
);

const S = {
  bg: "#0A1510", surface: "#111D16", border: "#1E3028",
  primary: "#10B981", primaryDark: "#0A1510",
  text: "#F0FDF4", muted: "#4B7A5E", accent: "#86EFAC",
};

type Message = { role: "user" | "assistant"; content: string };
type Pack = { id: number; title: string; flashcards: { question: string; answer: string }[] };

function LoadingScreen() {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ background: S.bg }}>
      <Image src="/logo.png" alt="Stydra" width={160} height={160} className="rounded-2xl animate-pulse" />
    </div>
  );
}

function renderAssistantMessage(content: string) {
  const clean = (str: string) => str.replace(/\*\*/g, "").replace(/\*/g, "");
  return (
    <div className="space-y-1">
      {content.split("\n").map((line, j) => {
        const c = clean(line);
        if (line.startsWith("# "))
          return <p key={j} className="font-bold text-sm mt-1" style={{ color: S.primary }}>{c.replace("# ", "")}</p>;
        if (line.startsWith("## "))
          return <p key={j} className="font-semibold text-sm mt-2" style={{ color: S.accent }}>{c.replace("## ", "")}</p>;
        if (line.startsWith("### "))
          return <p key={j} className="font-semibold text-sm mt-1" style={{ color: S.text }}>{c.replace("### ", "")}</p>;
        if (line.startsWith("- ") || line.startsWith("* "))
          return <p key={j} className="text-sm pl-2" style={{ color: S.text }}>• {c.replace(/^[-*] /, "")}</p>;
        if (line.trim() === "")
          return <div key={j} className="h-1" />;
        return <p key={j} className="text-sm leading-relaxed" style={{ color: S.text }}>{c}</p>;
      })}
    </div>
  );
}

function AISidebar({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [messages, setMessages] = useState<Message[]>([
    { role: "assistant", content: "Hey! I'm your Stydra AI tutor. I have context of all your packs. Ask me anything!" }
  ]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [packs, setPacks] = useState<Pack[]>([]);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    async function loadPacks() {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) return;
      const { data } = await supabase.from("packs").select("id, title, flashcards").eq("user_id", userData.user.id);
      setPacks(data ?? []);
    }
    loadPacks();
  }, [open]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  async function sendMessage() {
    if (!input.trim() || loading) return;
    const userMessage = input.trim();
    setInput("");
    setMessages((prev) => [...prev, { role: "user", content: userMessage }]);
    setLoading(true);

    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: userMessage, packs }),
    });

    const data = await res.json();
    setMessages((prev) => [...prev, { role: "assistant", content: data.reply }]);
    setLoading(false);
  }

  return (
    <>
      {open && (
        <div className="fixed inset-0 z-40 bg-black/40 backdrop-blur-sm" onClick={onClose} />
      )}

      <div className="fixed top-0 right-0 h-full z-50 flex flex-col transition-transform duration-300"
        style={{
          width: "380px",
          background: S.surface,
          borderLeft: `1px solid ${S.border}`,
          transform: open ? "translateX(0)" : "translateX(100%)",
        }}>

        <div className="flex items-center justify-between px-5 py-4"
          style={{ borderBottom: `1px solid ${S.border}` }}>
          <div className="flex items-center gap-2">
            <div className="h-8 w-8 rounded-full flex items-center justify-center text-sm"
              style={{ background: "#0F2318", border: `1px solid ${S.primary}` }}>
              🎓
            </div>
            <div>
              <p className="text-sm font-semibold" style={{ color: S.text }}>AI Tutor</p>
              <p className="text-xs" style={{ color: S.muted }}>
                {packs.length > 0 ? `${packs.length} pack${packs.length !== 1 ? "s" : ""} loaded` : "Knows all your packs"}
              </p>
            </div>
          </div>
          <button onClick={onClose}
            className="rounded-full h-8 w-8 flex items-center justify-center transition"
            style={{ border: `1px solid ${S.border}`, color: S.muted }}>
            ✕
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {messages.map((msg, i) => (
            <div key={i} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
              <div className="max-w-[85%] rounded-2xl px-3 py-2.5"
                style={{
                  background: msg.role === "user" ? S.primary : S.bg,
                  color: msg.role === "user" ? S.primaryDark : S.text,
                  border: msg.role === "assistant" ? `1px solid ${S.border}` : "none",
                }}>
                {msg.role === "assistant"
                  ? renderAssistantMessage(msg.content)
                  : <p className="text-sm">{msg.content}</p>}
              </div>
            </div>
          ))}

          {loading && (
            <div className="flex justify-start">
              <div className="rounded-2xl px-3 py-2.5"
                style={{ background: S.bg, border: `1px solid ${S.border}` }}>
                <div className="flex gap-1 items-center h-4">
                  <div className="h-2 w-2 rounded-full animate-bounce" style={{ background: S.primary, animationDelay: "0ms" }} />
                  <div className="h-2 w-2 rounded-full animate-bounce" style={{ background: S.primary, animationDelay: "150ms" }} />
                  <div className="h-2 w-2 rounded-full animate-bounce" style={{ background: S.primary, animationDelay: "300ms" }} />
                </div>
              </div>
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        {messages.length === 1 && (
          <div className="px-4 pb-3 flex gap-2 flex-wrap">
            {["Quiz me", "Summarize my packs", "What should I focus on?", "Explain my hardest topic"].map((s) => (
              <button key={s} onClick={() => setInput(s)}
                className="rounded-full px-3 py-1 text-xs transition"
                style={{ border: `1px solid ${S.border}`, color: S.accent }}>
                {s}
              </button>
            ))}
          </div>
        )}

        <div className="p-4" style={{ borderTop: `1px solid ${S.border}` }}>
          <div className="flex gap-2">
            <input type="text" value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && sendMessage()}
              placeholder="Ask anything..."
              className="flex-1 rounded-xl px-3 py-2.5 text-sm outline-none"
              style={{ background: S.bg, border: `1px solid ${S.border}`, color: S.text }} />
            <button onClick={sendMessage} disabled={loading || !input.trim()}
              className="rounded-xl px-4 py-2.5 text-sm font-medium disabled:opacity-50 transition"
              style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
              →
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

export default function LoadingWrapper({ children }: { children: React.ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setLoading(false), 600);
    return () => clearTimeout(timer);
  }, []);

  return (
    <>
      {loading && <LoadingScreen />}
      <div style={{ opacity: loading ? 0 : 1, transition: "opacity 0.3s ease" }}>
        {children}
      </div>

      {!loading && (
        <button
          onClick={() => setSidebarOpen(true)}
          className="fixed bottom-6 right-6 z-30 h-14 w-14 rounded-full flex items-center justify-center text-xl shadow-lg transition-transform hover:scale-110"
          style={{ background: S.primary, color: S.primaryDark, border: `2px solid #059669` }}>
          🎓
        </button>
      )}

      <AISidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
    </>
  );
}