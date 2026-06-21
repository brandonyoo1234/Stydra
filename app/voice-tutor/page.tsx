"use client";

import { useState, useEffect, useRef, useCallback, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { createClient } from "@supabase/supabase-js";
import { getAuthHeaders } from "@/lib/supabase";
import { S } from "@/lib/theme-tokens";
import { NavLogo } from "@/components/NavLogo";

type Pack = { id: number; title: string; flashcards: { question: string; answer: string }[] };
type Phase = "idle" | "listening" | "thinking" | "speaking";

function getSupabase() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!
  );
}

// ---------------------------------------------------------------------------
// Animated orb — reacts to phase
// ---------------------------------------------------------------------------
function TutorOrb({ phase }: { phase: Phase }) {
  const rings = phase === "speaking" ? [0, 0.3, 0.6, 0.9] : phase === "listening" ? [0, 0.5] : [0];
  return (
    <div className="relative flex items-center justify-center" style={{ width: 180, height: 180 }}>
      {/* Outer pulse rings */}
      {rings.map((delay, i) => (
        <span
          key={i}
          className="absolute inset-0 rounded-full"
          style={{
            border: `1.5px solid color-mix(in srgb, var(--primary) ${phase === "speaking" ? 60 : 40}%, transparent)`,
            animation: `orbRing 1.8s cubic-bezier(0.22,1,0.36,1) ${delay}s infinite`,
            borderRadius: "50%",
          }}
        />
      ))}

      {/* Core orb */}
      <div
        className="relative rounded-full flex items-center justify-center"
        style={{
          width: 120,
          height: 120,
          background: phase === "thinking"
            ? `conic-gradient(from 0deg, var(--primary), var(--accent), var(--primary))`
            : `radial-gradient(circle at 35% 35%, color-mix(in srgb, var(--primary) 80%, white), color-mix(in srgb, var(--primary) 30%, var(--bg)))`,
          boxShadow: phase === "idle"
            ? `0 0 30px color-mix(in srgb, var(--primary) 20%, transparent)`
            : phase === "listening"
            ? `0 0 60px color-mix(in srgb, var(--primary) 50%, transparent), 0 0 120px color-mix(in srgb, var(--primary) 20%, transparent)`
            : phase === "thinking"
            ? `0 0 40px color-mix(in srgb, var(--accent) 40%, transparent)`
            : `0 0 80px color-mix(in srgb, var(--primary) 60%, transparent), 0 0 160px color-mix(in srgb, var(--primary) 25%, transparent)`,
          animation: phase === "thinking" ? "orbSpin 1.2s linear infinite" : phase === "speaking" ? "orbPulse 0.8s ease-in-out infinite" : "none",
          transition: "box-shadow 0.4s ease, background 0.4s ease",
        }}
      >
        {/* Inner icon */}
        <span style={{ fontSize: 36, filter: "drop-shadow(0 2px 4px rgba(0,0,0,0.4))" }}>
          {phase === "idle" ? "🎓" : phase === "listening" ? "👂" : phase === "thinking" ? "💭" : "🔊"}
        </span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Sound wave bars shown when AI is speaking
// ---------------------------------------------------------------------------
function SoundWave({ active }: { active: boolean }) {
  const bars = [3, 6, 9, 5, 8, 10, 4, 7, 6, 9, 3, 8, 5];
  return (
    <div className="flex items-center justify-center gap-0.5" style={{ height: 24 }}>
      {bars.map((h, i) => (
        <div
          key={i}
          className="rounded-full"
          style={{
            width: 3,
            height: active ? `${h * 2}px` : "4px",
            background: `color-mix(in srgb, var(--primary) ${active ? 80 : 30}%, transparent)`,
            transition: "height 0.15s ease",
            animation: active ? `soundBar 0.6s ease-in-out ${i * 0.05}s infinite alternate` : "none",
          }}
        />
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Aurora animated background
// ---------------------------------------------------------------------------
function AuroraBackground() {
  return (
    <div className="fixed inset-0 pointer-events-none overflow-hidden" style={{ zIndex: 0 }}>
      {/* Base gradient */}
      <div className="absolute inset-0" style={{
        background: `radial-gradient(ellipse 80% 60% at 20% 20%, color-mix(in srgb, var(--primary) 8%, transparent), transparent 60%),
                     radial-gradient(ellipse 60% 50% at 80% 80%, color-mix(in srgb, var(--accent) 6%, transparent), transparent 60%),
                     radial-gradient(ellipse 50% 70% at 50% 50%, color-mix(in srgb, var(--primary) 4%, transparent), transparent 80%)`,
        animation: "auroraShift 8s ease-in-out infinite",
      }} />
      {/* Floating orbs */}
      {[
        { x: "10%", y: "20%", size: 300, delay: 0 },
        { x: "75%", y: "60%", size: 400, delay: 2 },
        { x: "40%", y: "80%", size: 250, delay: 4 },
        { x: "85%", y: "15%", size: 200, delay: 1 },
      ].map((orb, i) => (
        <div
          key={i}
          className="absolute rounded-full"
          style={{
            left: orb.x,
            top: orb.y,
            width: orb.size,
            height: orb.size,
            background: `radial-gradient(circle, color-mix(in srgb, var(--primary) 6%, transparent), transparent 70%)`,
            animation: `floatOrb 6s ease-in-out ${orb.delay}s infinite alternate`,
            transform: "translate(-50%, -50%)",
          }}
        />
      ))}
      {/* Dotted grid */}
      <div className="absolute inset-0" style={{
        backgroundImage: `radial-gradient(circle, color-mix(in srgb, var(--primary) 15%, transparent) 1px, transparent 1px)`,
        backgroundSize: "40px 40px",
        opacity: 0.3,
      }} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main page
// ---------------------------------------------------------------------------
function VoiceTutorInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlPackId = searchParams.get("pack");
  const isLectureMode = searchParams.get("mode") === "lecture";

  const [packs, setPacks] = useState<Pack[]>([]);
  const [selectedPackId, setSelectedPackId] = useState<number | null>(urlPackId ? Number(urlPackId) : null);
  const [plan, setPlan] = useState("free");
  const [phase, setPhase] = useState<Phase>("idle");
  const [transcript, setTranscript] = useState("");
  const [lastReply, setLastReply] = useState("");
  const [statusText, setStatusText] = useState(isLectureMode ? "Starting lecture…" : "Tap the orb to start");
  const [active, setActive] = useState(false);
  const [messages, setMessages] = useState<{ role: "user" | "assistant"; content: string }[]>([]);
  const lectureStartedRef = useRef(false);

  const recognitionRef = useRef<any>(null);
  const synthRef = useRef<SpeechSynthesisUtterance | null>(null);
  const activeRef = useRef(false);
  const phaseRef = useRef<Phase>("idle");

  // Keep phaseRef in sync
  useEffect(() => { phaseRef.current = phase; }, [phase]);
  useEffect(() => { activeRef.current = active; }, [active]);

  // Auth + data load
  useEffect(() => {
    const sb = getSupabase();
    sb.auth.getUser().then(async ({ data }) => {
      if (!data.user) { router.replace("/auth"); return; }
      const { data: profile } = await sb.from("profiles").select("plan").eq("user_id", data.user.id).single();
      const p = profile?.plan ?? "free";
      setPlan(p);
      if (p === "free") return;
      const { data: packsData } = await sb.from("packs").select("id, title, flashcards").eq("user_id", data.user.id).order("created_at", { ascending: false });
      setPacks(packsData ?? []);
    });
  }, [router]);

  // Auto-start lecture when pack loads
  useEffect(() => {
    if (!isLectureMode || lectureStartedRef.current || packs.length === 0) return;
    const pack = packs.find((p) => p.id === Number(urlPackId));
    if (!pack) return;
    lectureStartedRef.current = true;
    setActive(true);
    // Build lecture intro message
    const topics = pack.flashcards.slice(0, 8).map((c) => c.question).join(", ");
    const lecturePrompt = `You are giving a friendly, conversational voice lecture on "${pack.title}".
Start the lecture now. Introduce the topic warmly, then teach the first concept clearly.
After each concept, pause with "Go ahead and ask me anything, or say 'next' to continue."
Keep each section short — 3-4 sentences max — since this is a real-time voice conversation.
Topics to cover: ${topics}. Begin the lecture now.`;
    sendToAI(lecturePrompt);
  }, [packs]); // eslint-disable-line react-hooks/exhaustive-deps

  const selectedPack = packs.find((p) => p.id === selectedPackId) ?? null;

  // Stop AI speaking + restart listening
  const stopSpeaking = useCallback(() => {
    window.speechSynthesis?.cancel();
    setPhase("idle");
  }, []);

  // Speak AI reply
  const speak = useCallback((text: string) => {
    if (!window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const clean = text.replace(/[*_`#>~]/g, "").replace(/\n+/g, " ").trim();
    const utt = new SpeechSynthesisUtterance(clean);
    utt.rate = 1.05;
    utt.pitch = 1;
    const voices = window.speechSynthesis.getVoices();
    const preferred = voices.find((v) => /Samantha|Daniel|Karen|Moira/.test(v.name))
      ?? voices.find((v) => v.lang.startsWith("en") && v.localService)
      ?? voices[0];
    if (preferred) utt.voice = preferred;
    synthRef.current = utt;

    utt.onstart = () => { setPhase("speaking"); setStatusText(isLectureMode ? "Speak anytime to ask a question or say 'next'" : "Tap orb or speak to interrupt"); };
    utt.onend = () => {
      if (activeRef.current) { startListening(); }
    };
    utt.onerror = () => {
      if (activeRef.current) { startListening(); }
    };
    setPhase("speaking");
    window.speechSynthesis.speak(utt);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Send message to AI
  const sendToAI = useCallback(async (userText: string) => {
    setPhase("thinking");
    setStatusText("Thinking…");
    setMessages((prev) => [...prev, { role: "user", content: userText }]);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify({
          message: userText,
          packs: selectedPack ? [selectedPack] : [],
          voiceMode: true,
          lectureMode: isLectureMode,
        }),
      });
      const data = await res.json();
      const reply = data.reply ?? "Sorry, I couldn't get a response.";
      setLastReply(reply);
      setMessages((prev) => [...prev, { role: "assistant", content: reply }]);
      speak(reply);
    } catch {
      setPhase("idle");
      setStatusText("Something went wrong. Tap to try again.");
    }
  }, [selectedPack, speak]);

  // Start continuous listening
  const startListening = useCallback(() => {
    const w = window as any;
    const SR = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!SR) { setStatusText("Speech recognition not supported in this browser"); return; }

    const rec = new SR();
    rec.lang = "en-US";
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onstart = () => {
      setPhase("listening");
      setStatusText("Listening…");
      setTranscript("");
    };

    rec.onresult = (e: any) => {
      const isFinal = e.results[e.results.length - 1].isFinal;
      const text = e.results[e.results.length - 1][0].transcript;
      setTranscript(text);

      // Interrupt AI if it's speaking
      if (phaseRef.current === "speaking") {
        window.speechSynthesis?.cancel();
      }

      if (isFinal && text.trim()) {
        rec.stop();
        setTranscript("");
        sendToAI(text.trim());
      }
    };

    rec.onend = () => {
      if (activeRef.current && phaseRef.current === "listening") {
        // Restart if no result came in
        startListening();
      }
    };

    rec.onerror = (e: any) => {
      if (e.error === "no-speech" && activeRef.current) {
        startListening();
      } else {
        setStatusText("Mic error — tap to retry");
        setPhase("idle");
      }
    };

    recognitionRef.current = rec;
    try { rec.start(); } catch { /* already started */ }
  }, [sendToAI]);

  // Toggle session on/off
  const toggleSession = useCallback(() => {
    if (active) {
      // Stop everything
      recognitionRef.current?.stop();
      window.speechSynthesis?.cancel();
      setActive(false);
      setPhase("idle");
      setStatusText("Tap the orb to start");
      setTranscript("");
    } else {
      setActive(true);
      startListening();
    }
  }, [active, startListening]);

  // Interrupt when user taps orb during speaking
  const handleOrbClick = useCallback(() => {
    if (!active) { toggleSession(); return; }
    if (phase === "speaking") {
      window.speechSynthesis?.cancel();
      startListening();
    } else if (phase === "listening" || phase === "idle") {
      toggleSession();
    }
  }, [active, phase, toggleSession, startListening]);

  if (plan === "free") {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: S.bg }}>
        <AuroraBackground />
        <div className="relative z-10 text-center space-y-4 px-6">
          <div style={{ fontSize: 48 }}>🎓</div>
          <h1 className="text-2xl font-bold font-display" style={{ color: S.text }}>Voice Tutor</h1>
          <p style={{ color: S.muted }}>Voice Tutor is a Pro & Max feature.</p>
          <Link href="/settings" className="inline-block rounded-full px-6 py-2.5 text-sm font-semibold btn-glow">Upgrade to Pro</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col" style={{ background: S.bg, position: "relative" }}>
      <AuroraBackground />

      {/* Keyframes */}
      <style>{`
        @keyframes orbRing {
          0% { transform: scale(1); opacity: 0.7; }
          100% { transform: scale(2.2); opacity: 0; }
        }
        @keyframes orbSpin {
          from { filter: hue-rotate(0deg); }
          to { filter: hue-rotate(360deg); }
        }
        @keyframes orbPulse {
          0%, 100% { transform: scale(1); }
          50% { transform: scale(1.06); }
        }
        @keyframes soundBar {
          from { transform: scaleY(0.3); }
          to { transform: scaleY(1); }
        }
        @keyframes auroraShift {
          0%, 100% { opacity: 1; transform: scale(1) rotate(0deg); }
          50% { opacity: 0.7; transform: scale(1.05) rotate(1deg); }
        }
        @keyframes floatOrb {
          from { transform: translate(-50%, -50%) scale(1); opacity: 0.6; }
          to { transform: translate(-50%, -48%) scale(1.1); opacity: 1; }
        }
        @keyframes fadeUp {
          from { opacity: 0; transform: translateY(8px); }
          to { opacity: 1; transform: translateY(0); }
        }
      `}</style>

      {/* Nav */}
      <nav className="relative z-10 flex items-center justify-between px-6 py-4">
        <Link href="/dashboard" className="flex items-center gap-2">
          <NavLogo size={32} />
        </Link>
        <h1 className="text-sm font-semibold font-display" style={{ color: S.muted }}>
        {isLectureMode ? "📖 Lecture Mode" : "Voice Tutor"}
      </h1>
        <div style={{ width: 32 }} />
      </nav>

      {/* Pack picker */}
      <div className="relative z-10 flex justify-center px-6 pt-2 pb-6">
        <div className="flex gap-2 flex-wrap justify-center max-w-lg">
          <button
            onClick={() => setSelectedPackId(null)}
            className="rounded-full px-4 py-1.5 text-xs font-medium transition-all"
            style={{
              background: selectedPackId === null ? S.primary : "color-mix(in srgb, var(--primary) 8%, var(--bg))",
              color: selectedPackId === null ? S.primaryDark : S.muted,
              border: `1px solid ${selectedPackId === null ? S.primary : S.border}`,
            }}>
            General
          </button>
          {packs.map((p) => (
            <button
              key={p.id}
              onClick={() => setSelectedPackId(p.id)}
              className="rounded-full px-4 py-1.5 text-xs font-medium transition-all"
              style={{
                background: selectedPackId === p.id ? S.primary : "color-mix(in srgb, var(--primary) 8%, var(--bg))",
                color: selectedPackId === p.id ? S.primaryDark : S.muted,
                border: `1px solid ${selectedPackId === p.id ? S.primary : S.border}`,
                maxWidth: 160,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}>
              {p.title}
            </button>
          ))}
        </div>
      </div>

      {/* Main area */}
      <div className="relative z-10 flex-1 flex flex-col items-center justify-center gap-8 px-6 pb-16">

        {/* Orb */}
        <button onClick={handleOrbClick} className="focus:outline-none" style={{ touchAction: "manipulation" }}>
          <TutorOrb phase={phase} />
        </button>

        {/* Sound wave */}
        <SoundWave active={phase === "speaking"} />

        {/* Status */}
        <div className="text-center space-y-2 max-w-xs">
          <p className="text-sm font-medium" style={{ color: phase === "listening" ? S.primary : S.muted, transition: "color 0.3s" }}>
            {statusText}
          </p>
          {transcript && (
            <p className="text-xs italic" style={{ color: S.muted, animation: "fadeUp 0.2s ease" }}>
              "{transcript}"
            </p>
          )}
        </div>

        {/* Session toggle label */}
        <button
          onClick={toggleSession}
          className="rounded-full px-6 py-2.5 text-sm font-semibold transition-all"
          style={{
            background: active ? "color-mix(in srgb, #F87171 15%, var(--bg))" : S.primary,
            color: active ? "#F87171" : S.primaryDark,
            border: active ? "1px solid color-mix(in srgb, #F87171 40%, transparent)" : "none",
          }}>
          {active ? "End session" : "Start talking"}
        </button>

        {/* Last exchange */}
        {messages.length > 0 && (
          <div className="w-full max-w-md space-y-3 mt-4">
            {messages.slice(-4).map((m, i) => (
              <div
                key={i}
                className="rounded-2xl px-4 py-3"
                style={{
                  background: m.role === "user"
                    ? "color-mix(in srgb, var(--primary) 10%, var(--bg))"
                    : S.surface,
                  border: `1px solid ${m.role === "user" ? "color-mix(in srgb, var(--primary) 25%, transparent)" : S.border}`,
                  animation: "fadeUp 0.3s ease",
                  textAlign: m.role === "user" ? "right" : "left",
                }}>
                <p className="text-xs" style={{ color: S.muted, marginBottom: 2 }}>
                  {m.role === "user" ? "You" : "Tutor"}
                </p>
                <p className="text-sm" style={{ color: S.text, lineHeight: 1.5 }}>{m.content}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export default function VoiceTutorPage() {
  return (
    <Suspense>
      <VoiceTutorInner />
    </Suspense>
  );
}
