"use client";

import Link from "next/link";
import Image from "next/image";
import { useState, useEffect, useRef } from "react";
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

type Message = {
  role: "user" | "assistant";
  content: string;
};

type Pack = {
  id: number;
  title: string;
  flashcards: { question: string; answer: string }[];
};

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

export default function ChatPage() {
  const [messages, setMessages] = useState<Message[]>([
    {
      role: "assistant",
      content: "Hey! I'm your Stydra AI tutor. I have access to all your study packs. Ask me anything — I can explain concepts, quiz you, or help you understand tricky topics. What would you like to work on?",
    },
  ]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [packs, setPacks] = useState<Pack[]>([]);
  const [selectedPack, setSelectedPack] = useState<string>("all");
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    async function loadPacks() {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) return;
      const { data } = await supabase
        .from("packs")
        .select("id, title, flashcards")
        .eq("user_id", userData.user.id);
      setPacks(data ?? []);
    }
    loadPacks();
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  async function sendMessage() {
    if (!input.trim() || loading) return;
    const userMessage = input.trim();
    setInput("");
    setMessages((prev) => [...prev, { role: "user", content: userMessage }]);
    setLoading(true);

    const contextPacks = selectedPack === "all"
      ? packs
      : packs.filter((p) => p.id.toString() === selectedPack);

    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: userMessage, packs: contextPacks }),
    });

    const data = await res.json();
    setMessages((prev) => [...prev, { role: "assistant", content: data.reply }]);
    setLoading(false);
  }

  return (
    <div className="min-h-screen font-sans flex flex-col" style={{ background: S.bg, color: S.text }}>
      <nav className="mx-auto w-full max-w-3xl flex items-center justify-between px-6 py-6">
        <Link href="/" className="flex items-center gap-2">
          <Image src="/logo.png" alt="Stydra" width={40} height={40} className="rounded-md" />
          <span className="text-xl font-semibold tracking-tight">Stydra</span>
        </Link>
        <Link href="/dashboard" className="rounded-full px-4 py-2 text-sm font-medium transition"
          style={{ border: `1px solid ${S.border}`, color: S.accent }}>
          My packs
        </Link>
      </nav>

      <div className="mx-auto w-full max-w-3xl px-6 flex-1 flex flex-col pb-6">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">AI Tutor</h1>
            <p className="text-sm mt-0.5" style={{ color: S.muted }}>
              {packs.length > 0 ? `${packs.length} pack${packs.length !== 1 ? "s" : ""} loaded` : "Knows all your packs"} · Ask anything
            </p>
          </div>
          <select value={selectedPack} onChange={(e) => setSelectedPack(e.target.value)}
            className="rounded-xl px-3 py-2 text-sm outline-none"
            style={{ background: S.surface, border: `1px solid ${S.border}`, color: S.text }}>
            <option value="all">All packs</option>
            {packs.map((p) => (
              <option key={p.id} value={p.id.toString()}>{p.title}</option>
            ))}
          </select>
        </div>

        <div className="flex-1 rounded-2xl p-4 overflow-y-auto space-y-4 mb-4"
          style={{ background: S.surface, border: `1px solid ${S.border}`, minHeight: "400px", maxHeight: "60vh" }}>
          {messages.map((msg, i) => (
            <div key={i} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
              {msg.role === "assistant" && (
                <div className="h-7 w-7 rounded-full flex items-center justify-center text-sm shrink-0 mr-2 mt-0.5"
                  style={{ background: "#0F2318", border: `1px solid ${S.primary}` }}>
                  🎓
                </div>
              )}
              <div className="max-w-[80%] rounded-2xl px-4 py-3"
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
              <div className="h-7 w-7 rounded-full flex items-center justify-center text-sm shrink-0 mr-2"
                style={{ background: "#0F2318", border: `1px solid ${S.primary}` }}>
                🎓
              </div>
              <div className="rounded-2xl px-4 py-3"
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

        {messages.length === 1 && packs.length > 0 && (
          <div className="mb-4 flex gap-2 flex-wrap">
            {["Quiz me on my weakest topics", "Summarize what I've studied", "What should I focus on?", "Explain my hardest concepts simply"].map((suggestion) => (
              <button key={suggestion} onClick={() => setInput(suggestion)}
                className="rounded-full px-3 py-1.5 text-xs transition"
                style={{ border: `1px solid ${S.border}`, color: S.accent }}>
                {suggestion}
              </button>
            ))}
          </div>
        )}

        <div className="flex gap-3">
          <input type="text" value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && sendMessage()}
            placeholder="Ask anything about your study material..."
            className="flex-1 rounded-2xl px-4 py-3 text-sm outline-none"
            style={{ background: S.surface, border: `1px solid ${S.border}`, color: S.text }} />
          <button onClick={sendMessage} disabled={loading || !input.trim()}
            className="rounded-2xl px-5 py-3 text-sm font-medium transition disabled:opacity-50"
            style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
            Send
          </button>
        </div>
      </div>
    </div>
  );
}