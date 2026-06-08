"use client";

import { useState, useEffect, useRef } from "react";
import Image from "next/image";
import { createClient } from "@supabase/supabase-js";
import { getAuthHeaders } from "@/lib/supabase";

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
        if (line.startsWith("# "))
          return <p key={j} className="font-bold text-sm mt-1" style={{ color: S.primary }}>{clean(line.replace("# ", ""))}</p>;
        if (line.startsWith("## "))
          return <p key={j} className="font-semibold text-sm mt-2" style={{ color: S.accent }}>{clean(line.replace("## ", ""))}</p>;
        if (line.startsWith("### "))
          return <p key={j} className="font-semibold text-sm mt-1" style={{ color: S.text }}>{clean(line.replace("### ", ""))}</p>;
        if (line.startsWith("- ") || line.startsWith("* "))
          return <p key={j} className="text-sm pl-2" style={{ color: S.text }}>• {clean(line.replace(/^[-*] /, ""))}</p>;
        if (line.trim() === "")
          return <div key={j} className="h-1" />;
        const fullBold = line.match(/^\*\*(.*)\*\*$/);
        if (fullBold)
          return <p key={j} className="font-semibold text-sm mt-2" style={{ color: S.primary }}>{fullBold[1]}</p>;
        return <p key={j} className="text-sm leading-relaxed" style={{ color: S.text }}>{clean(line)}</p>;
      })}
    </div>
  );
}

function AISidebar({ collapsed, setCollapsed }: { collapsed: boolean; setCollapsed: (v: boolean) => void }) {
  const [messages, setMessages] = useState<Message[]>([
    { role: "assistant", content: "Hey! I'm your Stydra AI tutor. Ask me anything about your study material!" }
  ]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [packs, setPacks] = useState<Pack[]>([]);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    async function loadPacks() {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) return;

      const { data: profile } = await supabase
        .from("profiles")
        .select("plan")
        .eq("user_id", userData.user.id)
        .single();

      const userPlan = profile?.plan ?? "free";
      if (userPlan === "free") return;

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
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(await getAuthHeaders()) },
      body: JSON.stringify({ message: userMessage, packs }),
    });
    const data = await res.json();
    setMessages((prev) => [...prev, { role: "assistant", content: data.reply }]);
    setLoading(false);
  }

  return (
    <div className="fixed top-0 right-0 h-full z-30 flex flex-col transition-all duration-300"
      style={{
        width: collapsed ? "48px" : "320px",
        background: S.surface,
        borderLeft: `1px solid ${S.border}`,
      }}>

      <button
        onClick={() => setCollapsed(!collapsed)}
        className="absolute -left-3 top-1/2 -translate-y-1/2 h-6 w-6 rounded-full flex items-center justify-center z-10 text-xs transition"
        style={{ background: S.primary, color: S.primaryDark, border: `1px solid ${S.primaryDark}` }}>
        {collapsed ? "◀" : "▶"}
      </button>

      {!collapsed && (
        <>
          <div className="flex items-center gap-2 px-4 py-3 shrink-0"
            style={{ borderBottom: `1px solid ${S.border}` }}>
            <div className="h-7 w-7 rounded-full flex items-center justify-center text-sm shrink-0"
              style={{ background: "#0F2318", border: `1px solid ${S.primary}` }}>
              🎓
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-xs font-semibold truncate" style={{ color: S.text }}>AI Tutor</p>
              <p className="text-xs truncate" style={{ color: S.muted }}>
                {packs.length > 0 ? `${packs.length} pack${packs.length !== 1 ? "s" : ""} loaded` : "Ask me anything"}
              </p>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            {messages.map((msg, i) => (
              <div key={i} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
                <div className="max-w-[90%] rounded-2xl px-3 py-2"
                  style={{
                    background: msg.role === "user" ? S.primary : S.bg,
                    color: msg.role === "user" ? S.primaryDark : S.text,
                    border: msg.role === "assistant" ? `1px solid ${S.border}` : "none",
                  }}>
                  {msg.role === "assistant"
                    ? renderAssistantMessage(msg.content)
                    : <p className="text-xs">{msg.content}</p>}
                </div>
              </div>
            ))}
            {loading && (
              <div className="flex justify-start">
                <div className="rounded-2xl px-3 py-2" style={{ background: S.bg, border: `1px solid ${S.border}` }}>
                  <div className="flex gap-1 items-center h-3">
                    <div className="h-1.5 w-1.5 rounded-full animate-bounce" style={{ background: S.primary, animationDelay: "0ms" }} />
                    <div className="h-1.5 w-1.5 rounded-full animate-bounce" style={{ background: S.primary, animationDelay: "150ms" }} />
                    <div className="h-1.5 w-1.5 rounded-full animate-bounce" style={{ background: S.primary, animationDelay: "300ms" }} />
                  </div>
                </div>
              </div>
            )}
            <div ref={bottomRef} />
          </div>

          {messages.length === 1 && (
            <div className="px-3 pb-2 flex gap-1.5 flex-wrap">
              {["Quiz me", "Summarize my packs", "What should I focus on?"].map((s) => (
                <button key={s} onClick={() => setInput(s)}
                  className="rounded-full px-2.5 py-1 text-xs transition"
                  style={{ border: `1px solid ${S.border}`, color: S.accent }}>
                  {s}
                </button>
              ))}
            </div>
          )}

          <div className="p-3 shrink-0" style={{ borderTop: `1px solid ${S.border}` }}>
            <div className="flex gap-2">
              <input type="text" value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && sendMessage()}
                placeholder="Ask anything..."
                className="flex-1 rounded-xl px-3 py-2 text-xs outline-none"
                style={{ background: S.bg, border: `1px solid ${S.border}`, color: S.text }} />
              <button onClick={sendMessage} disabled={loading || !input.trim()}
                className="rounded-xl px-3 py-2 text-xs font-medium disabled:opacity-50 transition"
                style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                →
              </button>
            </div>
          </div>
        </>
      )}

      {collapsed && (
        <div className="flex flex-col items-center justify-center h-full">
          <span className="text-lg">🎓</span>
        </div>
      )}
    </div>
  );
}

export default function LoadingWrapper({ children }: { children: React.ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [loggedIn, setLoggedIn] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [plan, setPlan] = useState("free");

  useEffect(() => {
    const timer = setTimeout(() => setLoading(false), 600);
    supabase.auth.getUser().then(async ({ data }) => {
      setLoggedIn(!!data.user);
      if (data.user) {
        const { data: profile } = await supabase
          .from("profiles")
          .select("plan")
          .eq("user_id", data.user.id)
          .single();
        setPlan(profile?.plan ?? "free");
      }
    });
    const handleOpen = () => setCollapsed(false);
    window.addEventListener("open-ai-tutor", handleOpen);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("open-ai-tutor", handleOpen);
    };
  }, []);

  const showSidebar = loggedIn && plan !== "free";

  return (
    <>
      {loading && <LoadingScreen />}
      <div style={{
        opacity: loading ? 0 : 1,
        transition: "opacity 0.3s ease",
        marginRight: showSidebar ? (collapsed ? "48px" : "320px") : "0px",
      }}>
        {children}
      </div>
      {!loading && showSidebar && <AISidebar collapsed={collapsed} setCollapsed={setCollapsed} />}
    </>
  );
}