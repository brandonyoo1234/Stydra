"use client";

import Link from "next/link";
import { useEffect, useState, useRef, useCallback } from "react";
import { createClient } from "@supabase/supabase-js";
import Image from "next/image";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!
);

const S = {
  bg: "#0A1510", surface: "#111D16", border: "#1E3028",
  primary: "#10B981", primaryDark: "#0A1510",
  text: "#F0FDF4", muted: "#4B7A5E", accent: "#86EFAC",
};

// ── 1. TYPING EFFECT HOOK ──────────────────────────────────────────
function useTypingEffect(text: string, speed = 40) {
  const [displayed, setDisplayed] = useState("");
  const [done, setDone] = useState(false);
  useEffect(() => {
    setDisplayed("");
    setDone(false);
    let i = 0;
    const interval = setInterval(() => {
      i++;
      setDisplayed(text.slice(0, i));
      if (i >= text.length) { clearInterval(interval); setDone(true); }
    }, speed);
    return () => clearInterval(interval);
  }, [text, speed]);
  return { displayed, done };
}

// ── 2. SCROLL REVEAL HOOK ─────────────────────────────────────────
function useScrollReveal() {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => { if (entry.isIntersecting) { setVisible(true); observer.disconnect(); } },
      { threshold: 0.1 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return { ref, visible };
}

// ── 3. COUNTER HOOK ───────────────────────────────────────────────
function useCounter(target: number, duration = 1500, active = false) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!active) return;
    let start = 0;
    const step = target / (duration / 16);
    const timer = setInterval(() => {
      start += step;
      if (start >= target) { setCount(target); clearInterval(timer); }
      else setCount(Math.floor(start));
    }, 16);
    return () => clearInterval(timer);
  }, [active, target, duration]);
  return count;
}

// ── REVEAL WRAPPER ────────────────────────────────────────────────
function Reveal({ children, delay = 0 }: { children: React.ReactNode; delay?: number }) {
  const { ref, visible } = useScrollReveal();
  return (
    <div ref={ref} style={{
      opacity: visible ? 1 : 0,
      transform: visible ? "translateY(0)" : "translateY(32px)",
      transition: `opacity 0.6s ease ${delay}ms, transform 0.6s ease ${delay}ms`,
    }}>
      {children}
    </div>
  );
}

// ── 4. PARTICLES BACKGROUND ───────────────────────────────────────
function Particles() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    canvas.width = canvas.offsetWidth;
    canvas.height = canvas.offsetHeight;
    const dots = Array.from({ length: 60 }, () => ({
      x: Math.random() * canvas.width,
      y: Math.random() * canvas.height,
      vx: (Math.random() - 0.5) * 0.3,
      vy: (Math.random() - 0.5) * 0.3,
      r: Math.random() * 1.5 + 0.5,
    }));
    let raf: number;
    function draw() {
      if (!ctx || !canvas) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      dots.forEach(d => {
        d.x += d.vx; d.y += d.vy;
        if (d.x < 0 || d.x > canvas.width) d.vx *= -1;
        if (d.y < 0 || d.y > canvas.height) d.vy *= -1;
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(16,185,129,0.5)";
        ctx.fill();
      });
      dots.forEach((a, i) => dots.slice(i + 1).forEach(b => {
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        if (dist < 100) {
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.strokeStyle = `rgba(16,185,129,${0.15 * (1 - dist / 100)})`;
          ctx.lineWidth = 0.5;
          ctx.stroke();
        }
      }));
      raf = requestAnimationFrame(draw);
    }
    draw();
    return () => cancelAnimationFrame(raf);
  }, []);
  return (
    <canvas ref={canvasRef} className="absolute inset-0 w-full h-full pointer-events-none" />
  );
}

// ── 5. ANIMATED APP PREVIEW ───────────────────────────────────────
function AppPreview() {
  const [phase, setPhase] = useState(0);
  const [cardCount, setCardCount] = useState(0);
  const [xp, setXp] = useState(0);

  useEffect(() => {
    const timers: NodeJS.Timeout[] = [];
    function loop() {
      setPhase(0); setCardCount(0); setXp(0);
      timers.push(setTimeout(() => setPhase(1), 800));
      timers.push(setTimeout(() => setPhase(2), 2000));
      timers.push(setTimeout(() => {
        let c = 0;
        const iv = setInterval(() => { c++; setCardCount(c); if (c >= 4) clearInterval(iv); }, 300);
        timers.push(iv as unknown as NodeJS.Timeout);
      }, 2500));
      timers.push(setTimeout(() => setPhase(3), 4000));
      timers.push(setTimeout(() => {
        let x = 0;
        const iv = setInterval(() => { x += 8; setXp(x); if (x >= 120) clearInterval(iv); }, 30);
        timers.push(iv as unknown as NodeJS.Timeout);
      }, 4200));
      timers.push(setTimeout(loop, 8000));
    }
    const t = setTimeout(loop, 300);
    return () => { clearTimeout(t); timers.forEach(clearTimeout); };
  }, []);

  const cards = [
    { q: "What triggered the Revolution?", a: "Financial crisis + inequality" },
    { q: "When was the Bastille stormed?", a: "July 14, 1789" },
    { q: "Who was Louis XVI?", a: "The last French king" },
    { q: "What is the Tennis Court Oath?", a: "A pledge by the Third Estate" },
  ];

  return (
    <div className="rounded-2xl p-6 relative overflow-hidden"
      style={{ background: S.surface, border: `1px solid ${S.border}` }}>
      <div className="flex items-center gap-2 mb-4 pb-4" style={{ borderBottom: `1px solid ${S.border}` }}>
        <div className="h-6 w-6 rounded-md" style={{ background: S.primary, opacity: 0.8 }} />
        <span className="text-sm font-semibold" style={{ color: S.text }}>Stydra</span>
        <span className="ml-auto text-xs px-2 py-1 rounded-full transition-all"
          style={{ background: "#0F2318", color: phase >= 2 ? S.primary : S.muted }}>
          {phase === 0 ? "Ready" : phase === 1 ? "Reading notes..." : phase >= 2 ? "✓ Pack generated!" : ""}
        </span>
      </div>

      <div className="space-y-3">
        {/* Notes input phase */}
        <div className="rounded-xl p-3 transition-all duration-500"
          style={{ background: S.bg, border: `1px solid ${phase >= 1 ? S.primary : S.border}`, opacity: phase >= 1 ? 0.5 : 1 }}>
          <p className="text-xs font-medium mb-1" style={{ color: S.muted }}>Your notes</p>
          <p className="text-xs" style={{ color: S.text }}>
            {phase === 0 ? "The French Revolution began in 1789..." : "✓ Notes processed"}
          </p>
        </div>

        {phase >= 2 && (
          <>
            <p className="text-xs font-medium uppercase tracking-wide" style={{ color: S.primary }}>📖 Step by step breakdown</p>
            {[
              { step: "01", title: "The causes of the French Revolution", w: "90%" },
              { step: "02", title: "Key events: 1789-1799", w: "75%" },
              { step: "03", title: "Impact on modern democracy", w: "85%" },
            ].map((item, i) => (
              <div key={i} className="rounded-xl p-3 flex gap-3 items-start"
                style={{
                  background: S.bg, border: `1px solid ${S.border}`,
                  opacity: phase >= 2 ? 1 : 0,
                  transform: phase >= 2 ? "translateY(0)" : "translateY(8px)",
                  transition: `all 0.4s ease ${i * 150}ms`,
                }}>
                <span className="text-xs font-bold shrink-0" style={{ color: S.primary }}>{item.step}</span>
                <div className="flex-1">
                  <div className="h-2 rounded-full mb-1" style={{ background: S.border, width: item.w }}>
                    <div className="h-2 rounded-full" style={{ width: "100%", background: S.primary, opacity: 0.5 }} />
                  </div>
                  <p className="text-xs" style={{ color: S.muted }}>{item.title}</p>
                </div>
              </div>
            ))}
          </>
        )}

        {cardCount > 0 && (
          <>
            <p className="text-xs font-medium uppercase tracking-wide" style={{ color: S.primary }}>🃏 Flashcards ({cardCount}/4)</p>
            <div className="grid grid-cols-2 gap-2">
              {cards.slice(0, cardCount).map((card, i) => (
                <div key={i} className="rounded-xl p-3"
                  style={{
                    background: S.bg, border: `1px solid ${S.border}`,
                    animation: "popIn 0.3s ease both",
                  }}>
                  <p className="text-xs font-medium mb-1" style={{ color: S.text }}>{card.q}</p>
                  <p className="text-xs" style={{ color: S.primary }}>{card.a}</p>
                </div>
              ))}
            </div>
          </>
        )}

        {phase >= 3 && (
          <div className="rounded-xl p-3 flex items-center gap-3"
            style={{ background: "#0F2318", border: `1px solid ${S.primary}`, animation: "popIn 0.4s ease both" }}>
            <span style={{ color: S.primary }}>✓</span>
            <p className="text-xs" style={{ color: S.accent }}>
              Pack saved · 18 flashcards · Quiz ready · +{xp} XP earned
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

// ── 6. COMPARISON TABLE WITH HIGHLIGHTS ───────────────────────────
function ComparisonTable() {
  const { ref, visible } = useScrollReveal();
  const [highlighted, setHighlighted] = useState(-1);
  const rows = [
    ["AI study guide generation","✓","✗","✗","✗"],
    ["Photo problem solver","✓","✗","✗","✓"],
    ["Live lecture notes","✓","✗","✗","✓"],
    ["Podcast recap (human voice)","✓","✗","✗","✗"],
    ["Hint before solution","✓","✗","✗","✗"],
    ["Quiz mode","✓","✓","✗","✗"],
    ["Spaced repetition","✓","✗","✓","✗"],
    ["Gamification (XP, streaks)","✓","✗","✗","✗"],
    ["Friend leaderboard","✓","✗","✗","✗"],
    ["AI tutor with your context","✓","✗","✗","✗"],
    ["Free to start","✓","✓","✓","✓"],
  ];

  useEffect(() => {
    if (!visible) return;
    let i = 0;
    const iv = setInterval(() => {
      setHighlighted(i);
      i++;
      if (i >= rows.length) clearInterval(iv);
    }, 200);
    return () => clearInterval(iv);
  }, [visible]);

  return (
    <div ref={ref} className="rounded-2xl overflow-hidden" style={{ border: `1px solid ${S.border}` }}>
      <table className="w-full">
        <thead>
          <tr style={{ background: S.surface }}>
            <th className="text-left px-6 py-4 text-sm font-medium" style={{ color: S.muted }}>Feature</th>
            <th className="px-6 py-4 text-sm font-semibold" style={{ color: S.primary }}>Stydra</th>
            <th className="px-6 py-4 text-sm font-medium" style={{ color: S.muted }}>Quizlet</th>
            <th className="px-6 py-4 text-sm font-medium" style={{ color: S.muted }}>Anki</th>
            <th className="px-6 py-4 text-sm font-medium" style={{ color: S.muted }}>Solvely</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([feature, stydra, quizlet, anki, solvely], i) => (
            <tr key={feature}
              style={{
                background: i === highlighted ? "#0F2318" : i % 2 === 0 ? S.bg : S.surface,
                borderTop: `1px solid ${S.border}`,
                transition: "background 0.3s ease",
              }}>
              <td className="px-6 py-4 text-sm" style={{ color: S.text }}>{feature}</td>
              <td className="px-6 py-4 text-center text-lg" style={{
                color: S.primary,
                transform: i === highlighted ? "scale(1.3)" : "scale(1)",
                display: "table-cell",
                transition: "transform 0.2s ease",
              }}>{stydra}</td>
              <td className="px-6 py-4 text-center text-sm" style={{ color: quizlet === "✓" ? S.accent : S.muted }}>{quizlet}</td>
              <td className="px-6 py-4 text-center text-sm" style={{ color: anki === "✓" ? S.accent : S.muted }}>{anki}</td>
              <td className="px-6 py-4 text-center text-sm" style={{ color: solvely === "✓" ? S.accent : S.muted }}>{solvely}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ── 7. STATS WITH COUNTERS ────────────────────────────────────────
function AnimatedStats() {
  const { ref, visible } = useScrollReveal();
  const c1 = useCounter(10, 1000, visible);
  const c2 = useCounter(6, 800, visible);
  const c3 = useCounter(100, 1200, visible);
  return (
    <div ref={ref} className="mt-10 grid grid-cols-3 gap-6 pt-10" style={{ borderTop: `1px solid ${S.border}` }}>
      {[
        { value: `${c1}x`, label: "faster than manual studying" },
        { value: `${c2}`, label: "tools in one app" },
        { value: `${c3}%`, label: "AI powered" },
      ].map((stat) => (
        <div key={stat.label}>
          <p className="text-2xl font-semibold" style={{ color: S.primary }}>{stat.value}</p>
          <p className="text-xs mt-1" style={{ color: S.muted }}>{stat.label}</p>
        </div>
      ))}
    </div>
  );
}

const plans = [
  {
    name: "Free", price: "$0", period: "forever", desc: "Try Stydra risk free", href: "/auth",
    features: ["3 packs total", "10 flashcards per pack", "Study guide + key concepts", "Knowledge map", "XP and levels"],
    cta: "Get started free", highlight: false, trial: null,
  },
  {
    name: "Pro", price: "$7.99", period: "per month", desc: "For serious students",
    href: "https://stydra.lemonsqueezy.com/checkout/buy/8cc7d7d1-a62b-4882-9ef5-c354ed1a53ac",
    features: ["10 packs per month", "25 flashcards per pack", "Everything in Free", "Deep dive articles", "Friends and leaderboard", "Quiz mode", "Share packs publicly"],
    cta: "Start Pro", highlight: true, trial: "5 day free trial",
  },
  {
    name: "Max", price: "$24.99", period: "per month", desc: "For those who want everything",
    href: "https://stydra.lemonsqueezy.com/checkout/buy/d2baf7bb-636e-421c-85bc-7b2b77ba881e",
    features: ["Unlimited packs", "Unlimited flashcards", "Everything in Pro", "Podcast recaps", "Priority AI (faster)", "Early access to new features", "Premium support"],
    cta: "Start Max", highlight: false, trial: "3 day free trial",
  },
];

type Plan = "free" | "pro" | "max";

export default function Home() {
  const [loggedIn, setLoggedIn] = useState<boolean | null>(null);
  const [plan, setPlan] = useState<Plan>("free");
  const { displayed: typedLine1, done: line1Done } = useTypingEffect("The last study app", 50);
  const { displayed: typedLine2 } = useTypingEffect(line1Done ? "you'll ever need." : "", 50);

  useEffect(() => {
    supabase.auth.getUser().then(async ({ data }) => {
      setLoggedIn(!!data.user);
      if (data.user) {
        const { data: profile } = await supabase.from("profiles").select("plan").eq("user_id", data.user.id).single();
        setPlan((profile?.plan as Plan) ?? "free");
      }
    });
  }, []);

  if (loggedIn === null) return null;

  const allFeatures = [
    { href: "/upload", icon: "📝", title: "New study pack", desc: "Paste your notes and generate flashcards instantly with AI.", access: "free" },
    { href: "/dashboard", icon: "📚", title: "My packs", desc: "Review your saved flashcard packs and keep studying.", access: "free" },
    { href: "/solve", icon: "📸", title: "Problem Solver", desc: "Photo any problem and get a hint first, then the full solution.", access: "free" },
    { href: "/notes", icon: "🎙️", title: "Live Notes", desc: "Record your lecture and get flashcards generated automatically.", access: "free" },
    { href: "/knowledge", icon: "🗺️", title: "Knowledge map", desc: "See everything you've ever learned across all your subjects.", access: "free" },
    { href: "#ai-tutor", icon: "🤖", title: "AI Tutor", desc: "Your AI tutor is always visible on the right side. Ask anything!", access: "pro" },
    { href: "/deepdive", icon: "🔬", title: "Deep dive", desc: "Go beyond the basics with expert-level explanations on any topic.", access: "pro" },
    { href: "/friends", icon: "👥", title: "Friends", desc: "Study together and see what your friends are learning.", access: "pro" },
    { href: "/leaderboard", icon: "🏆", title: "Leaderboard", desc: "See how you rank against your friends by XP.", access: "pro" },
    { href: "/podcast", icon: "🎧", title: "Podcast Recap", desc: "Listen to a 2-minute human-voiced audio recap of any study pack.", access: "max" },
    { href: "/profile", icon: "🎓", title: "My profile", desc: "See your XP, level, streak and everything you've learned.", access: "free" },
    { href: "/settings", icon: "⚙️", title: "Settings", desc: "Manage your account, password and subscription.", access: "free" },
  ];

  function canAccess(access: string) {
    if (access === "free") return true;
    if (access === "pro") return plan === "pro" || plan === "max";
    if (access === "max") return plan === "max";
    return false;
  }

  function badgeLabel(access: string) {
    if (access === "pro") return "Pro";
    if (access === "max") return "Max";
    return null;
  }

  if (loggedIn) {
    return (
      <div className="min-h-screen font-sans" style={{ background: S.bg, color: S.text }}>
        <nav className="mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
          <div className="flex items-center gap-3">
            <Image src="/logo.png" alt="Stydra" width={40} height={40} className="rounded-md" />
            <span className="text-xl font-semibold tracking-tight">Stydra</span>
          </div>
          <div className="flex items-center gap-3">
            <div className="rounded-full px-3 py-1 text-xs font-medium"
              style={{ background: "#0F2318", border: `1px solid ${S.primary}`, color: S.primary }}>
              {plan === "free" ? "Free" : plan === "pro" ? "Pro" : "Max"}
            </div>
            <Link href="/profile" className="rounded-full px-4 py-2 text-sm font-medium transition"
              style={{ border: `1px solid ${S.border}`, color: S.accent }}>Profile</Link>
            <Link href="/settings" className="rounded-full px-4 py-2 text-sm font-medium transition"
              style={{ border: `1px solid ${S.border}`, color: S.accent }}>⚙️</Link>
            <button onClick={async () => { await supabase.auth.signOut(); setLoggedIn(false); }}
              className="rounded-full px-4 py-2 text-sm font-medium transition"
              style={{ border: `1px solid ${S.border}`, color: S.accent }}>Sign out</button>
          </div>
        </nav>

        <main className="mx-auto max-w-6xl px-6 pb-24 pt-8">
          <h1 className="text-3xl font-semibold tracking-tight mb-2">Welcome back 👋</h1>
          <p className="mb-10" style={{ color: S.muted }}>What do you want to do today?</p>

          {plan === "free" && (
            <div className="mb-8 rounded-2xl p-5 flex items-center justify-between gap-4 flex-wrap"
              style={{ background: "#0F2318", border: `1px solid ${S.primary}` }}>
              <div>
                <p className="font-semibold" style={{ color: S.text }}>You're on the Free plan</p>
                <p className="text-sm mt-0.5" style={{ color: S.muted }}>Upgrade to unlock deep dives, friends, podcast recaps and more.</p>
              </div>
              <div className="flex gap-3 flex-wrap">
                <a href="https://stydra.lemonsqueezy.com/checkout/buy/8cc7d7d1-a62b-4882-9ef5-c354ed1a53ac"
                  target="_blank" rel="noopener noreferrer"
                  className="rounded-full px-4 py-2 text-sm font-medium transition"
                  style={{ background: S.primary, color: S.primaryDark, fontWeight: 700 }}>
                  Upgrade to Pro
                </a>
                <a href="https://stydra.lemonsqueezy.com/checkout/buy/d2baf7bb-636e-421c-85bc-7b2b77ba881e"
                  target="_blank" rel="noopener noreferrer"
                  className="rounded-full px-4 py-2 text-sm font-medium transition"
                  style={{ border: `1px solid ${S.border}`, color: S.accent }}>
                  Upgrade to Max
                </a>
              </div>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {allFeatures.map((item) => {
              const accessible = canAccess(item.access);
              const badge = badgeLabel(item.access);
              if (accessible) {
                if (item.href === "#ai-tutor") {
                  return (
                    <div key={item.href}
                      onClick={() => window.dispatchEvent(new CustomEvent("open-ai-tutor"))}
                      className="rounded-2xl p-8 transition-colors relative cursor-pointer"
                      style={{ background: S.surface, border: `1px solid ${S.border}` }}
                      onMouseEnter={(e) => (e.currentTarget.style.borderColor = S.primary)}
                      onMouseLeave={(e) => (e.currentTarget.style.borderColor = S.border)}>
                      <div className="text-2xl mb-3">{item.icon}</div>
                      <h2 className="text-lg font-semibold" style={{ color: S.text }}>{item.title}</h2>
                      <p className="mt-2 text-sm" style={{ color: S.muted }}>{item.desc}</p>
                    </div>
                  );
                }
                return (
                  <Link key={item.href} href={item.href}
                    className="rounded-2xl p-8 transition-colors relative"
                    style={{ background: S.surface, border: `1px solid ${S.border}` }}
                    onMouseEnter={(e) => (e.currentTarget.style.borderColor = S.primary)}
                    onMouseLeave={(e) => (e.currentTarget.style.borderColor = S.border)}>
                    <div className="text-2xl mb-3">{item.icon}</div>
                    <h2 className="text-lg font-semibold" style={{ color: S.text }}>{item.title}</h2>
                    <p className="mt-2 text-sm" style={{ color: S.muted }}>{item.desc}</p>
                  </Link>
                );
              }
              return (
                <div key={item.href} className="rounded-2xl p-8 relative"
                  style={{ background: S.surface, border: `1px solid ${S.border}`, opacity: 0.6 }}>
                  <div className="absolute top-4 right-4 flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium"
                    style={{ background: "#0F2318", border: `1px solid ${S.primary}`, color: S.primary }}>
                    🔒 {badge}
                  </div>
                  <div className="text-2xl mb-3 grayscale">{item.icon}</div>
                  <h2 className="text-lg font-semibold" style={{ color: S.muted }}>{item.title}</h2>
                  <p className="mt-2 text-sm" style={{ color: S.muted }}>{item.desc}</p>
                  <a href={badge === "Pro"
                    ? "https://stydra.lemonsqueezy.com/checkout/buy/8cc7d7d1-a62b-4882-9ef5-c354ed1a53ac"
                    : "https://stydra.lemonsqueezy.com/checkout/buy/d2baf7bb-636e-421c-85bc-7b2b77ba881e"}
                    target="_blank" rel="noopener noreferrer"
                    className="mt-4 inline-flex rounded-full px-4 py-1.5 text-xs font-medium transition"
                    style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                    Upgrade to {badge} →
                  </a>
                </div>
              );
            })}
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen font-sans" style={{ background: S.bg, color: S.text }}>

      {/* Global keyframes */}
      <style>{`
        @keyframes popIn {
          0% { opacity: 0; transform: scale(0.8) translateY(8px); }
          100% { opacity: 1; transform: scale(1) translateY(0); }
        }
        @keyframes orbPulse {
          0%, 100% { opacity: 0.06; transform: scale(1); }
          50% { opacity: 0.12; transform: scale(1.08); }
        }
        @keyframes cursorBlink {
          0%, 100% { opacity: 1; }
          50% { opacity: 0; }
        }
        .cursor::after {
          content: '|';
          animation: cursorBlink 0.8s ease-in-out infinite;
          color: #10B981;
          margin-left: 2px;
        }
      `}</style>

      {/* Nav */}
      <nav className="mx-auto flex max-w-6xl items-center justify-between px-6 py-6 relative z-10">
        <div className="flex items-center gap-3">
          <Image src="/logo.png" alt="Stydra" width={40} height={40} className="rounded-md" />
          <span className="text-xl font-semibold tracking-tight">Stydra</span>
        </div>
        <div className="flex items-center gap-4">
          <Link href="/auth" className="text-sm font-medium transition" style={{ color: S.muted }}>Sign in</Link>
          <Link href="/auth" className="rounded-full px-5 py-2.5 text-sm font-medium transition"
            style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
            Get started free
          </Link>
        </div>
      </nav>

      {/* Hero */}
      <section className="mx-auto max-w-6xl px-6 pt-12 pb-20 relative overflow-hidden">
        {/* 7. Glowing orb */}
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-96 h-96 rounded-full pointer-events-none"
          style={{
            background: "radial-gradient(circle, rgba(16,185,129,0.12) 0%, transparent 70%)",
            animation: "orbPulse 4s ease-in-out infinite",
            filter: "blur(40px)",
          }} />

        {/* 2. Particles */}
        <div className="absolute inset-0 pointer-events-none">
          <Particles />
        </div>

        <div className="grid lg:grid-cols-2 gap-16 items-center relative z-10">
          <div>
            <Reveal>
              <div className="inline-flex items-center gap-2 rounded-full px-4 py-2 mb-6 text-xs font-medium"
                style={{ background: "#0F2318", border: `1px solid ${S.primary}`, color: S.primary }}>
                ✦ The #1 AI study tool for serious students
              </div>
            </Reveal>

            {/* 1. Typing effect headline */}
            <h1 className="text-5xl font-semibold tracking-tight leading-tight sm:text-6xl" style={{ color: S.text }}>
              <span className={!line1Done ? "cursor" : ""}>{typedLine1}</span>
              {line1Done && <><br /><span className="cursor" style={{ color: S.primary }}>{typedLine2}</span></>}
            </h1>

            <Reveal delay={200}>
              <p className="mt-6 text-lg leading-relaxed" style={{ color: S.muted }}>
                Paste your notes. Stydra builds flashcards, step-by-step guides, quizzes, deep dives and podcast recaps — instantly. Everything Quizlet, Anki and Solvely do, combined. Then more.
              </p>
            </Reveal>

            <Reveal delay={400}>
              <div className="mt-8 flex flex-col sm:flex-row gap-4">
                <Link href="/auth"
                  className="rounded-full px-8 py-4 text-base font-medium transition text-center"
                  style={{ background: S.primary, color: S.primaryDark, fontWeight: 700 }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = "#059669")}
                  onMouseLeave={(e) => (e.currentTarget.style.background = S.primary)}>
                  Start for free →
                </Link>
                <div className="flex items-center gap-2 text-sm" style={{ color: S.muted }}>
                  <span style={{ color: S.primary }}>✓</span> No credit card
                  <span className="mx-2">·</span>
                  <span style={{ color: S.primary }}>✓</span> Free forever plan
                  <span className="mx-2">·</span>
                  <span style={{ color: S.primary }}>✓</span> 2 min setup
                </div>
              </div>
            </Reveal>

            {/* 6. Animated counters */}
            <AnimatedStats />
          </div>

          {/* 5. App preview auto-demo */}
          <Reveal delay={300}>
            <div className="relative">
              <AppPreview />
              <div className="absolute -top-4 -right-4 rounded-2xl px-4 py-3 text-center shadow-xl"
                style={{ background: S.primary, color: S.primaryDark, animation: "popIn 0.5s ease 1s both" }}>
                <p className="text-lg font-bold">⚡ 8s</p>
                <p className="text-xs font-medium">to generate</p>
              </div>
              <div className="absolute -bottom-4 -left-4 rounded-2xl px-4 py-3 shadow-xl"
                style={{ background: S.surface, border: `1px solid ${S.border}`, animation: "popIn 0.5s ease 1.2s both" }}>
                <p className="text-xs font-medium" style={{ color: S.primary }}>🔥 5 day streak</p>
                <p className="text-xs" style={{ color: S.muted }}>Keep it up!</p>
              </div>
            </div>
          </Reveal>
        </div>
      </section>

      {/* Better than all apps */}
      <section className="mx-auto max-w-6xl px-6 py-20">
        <Reveal>
          <div className="text-center mb-12">
            <div className="inline-flex items-center gap-2 rounded-full px-4 py-2 mb-6 text-xs font-medium"
              style={{ background: "#0F2318", border: `1px solid ${S.primary}`, color: S.primary }}>
              🏆 Best in class
            </div>
            <h2 className="text-4xl font-semibold tracking-tight" style={{ color: S.text }}>
              Every app. One place.<br />
              <span style={{ color: S.primary }}>Done better.</span>
            </h2>
            <p className="mt-4 text-lg max-w-2xl mx-auto" style={{ color: S.muted }}>
              Why pay for 5 different apps when Stydra does everything — better, faster, and for less?
            </p>
          </div>
        </Reveal>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[
            { app: "Quizlet", icon: "🃏", them: "Basic flashcards, manual creation", us: "AI generates 20 flashcards in 8 seconds from your notes" },
            { app: "Anki", icon: "🧠", them: "Spaced repetition, ugly UI, steep learning curve", us: "Built-in spaced repetition with a beautiful interface anyone can use" },
            { app: "Solvely", icon: "📸", them: "Photo solver but just gives you the answer", us: "Gives a hint first to make you think, then reveals the full solution" },
            { app: "Notion AI", icon: "📝", them: "Note taking with AI summaries", us: "Live lecture recording → automatic flashcards and study guides" },
            { app: "ChatGPT", icon: "🤖", them: "Generic AI with no study context", us: "AI tutor that knows ALL your packs and gives personalized help" },
            { app: "Podcast apps", icon: "🎧", them: "Listen to other people's content", us: "Turn YOUR notes into a 2-minute human-voiced audio recap" },
          ].map((item, i) => (
            <Reveal key={item.app} delay={i * 80}>
              <div className="rounded-2xl p-6 transition h-full"
                style={{ background: S.surface, border: `1px solid ${S.border}` }}
                onMouseEnter={(e) => (e.currentTarget.style.borderColor = S.primary)}
                onMouseLeave={(e) => (e.currentTarget.style.borderColor = S.border)}>
                <div className="flex items-center gap-2 mb-4">
                  <span className="text-xl">{item.icon}</span>
                  <span className="text-sm font-semibold" style={{ color: S.muted }}>vs {item.app}</span>
                </div>
                <div className="space-y-3">
                  <div className="rounded-xl p-3" style={{ background: "#1A0A0A", border: "1px solid #3B1A1A" }}>
                    <p className="text-xs" style={{ color: "#9CA3AF" }}><span style={{ color: "#F87171" }}>✗ </span>{item.them}</p>
                  </div>
                  <div className="rounded-xl p-3" style={{ background: "#0F2318", border: `1px solid ${S.primary}` }}>
                    <p className="text-xs" style={{ color: S.accent }}><span style={{ color: S.primary }}>✓ </span>{item.us}</p>
                  </div>
                </div>
              </div>
            </Reveal>
          ))}
        </div>

        <Reveal delay={200}>
          <div className="mt-8 rounded-2xl p-6 text-center" style={{ background: "#0F2318", border: `1px solid ${S.primary}` }}>
            <p className="text-lg font-semibold" style={{ color: S.text }}>
              Stydra = Quizlet + Anki + Solvely + Notion AI + ChatGPT + Podcast — all in one app
            </p>
            <p className="mt-2 text-sm" style={{ color: S.muted }}>For less than the price of one of those apps per month.</p>
          </div>
        </Reveal>
      </section>

      {/* How it works */}
      <section className="mx-auto max-w-6xl px-6 py-20">
        <Reveal>
          <div className="text-center mb-12">
            <h2 className="text-4xl font-semibold tracking-tight" style={{ color: S.text }}>
              From notes to exam-ready<br />
              <span style={{ color: S.primary }}>in under 10 seconds.</span>
            </h2>
          </div>
        </Reveal>
        <div className="grid gap-6 sm:grid-cols-3">
          {[
            { step: "01", icon: "📋", title: "Paste your notes", desc: "Copy anything — lecture slides, textbook pages, YouTube transcripts, PDFs. Just paste it in." },
            { step: "02", icon: "⚡", title: "AI builds your pack", desc: "Stydra generates a step-by-step guide, key concepts, and 20 flashcards in under 10 seconds." },
            { step: "03", icon: "🎓", title: "Study and level up", desc: "Flip cards, take quizzes, earn XP, listen to podcasts, ask your AI tutor. Actually remember things." },
          ].map((s, i) => (
            <Reveal key={s.step} delay={i * 150}>
              <div className="rounded-2xl p-8 relative overflow-hidden h-full"
                style={{ background: S.surface, border: `1px solid ${S.border}` }}>
                <div className="text-6xl font-bold absolute top-4 right-6 opacity-5" style={{ color: S.primary }}>{s.step}</div>
                <div className="text-3xl mb-4">{s.icon}</div>
                <div className="text-xs font-medium mb-2" style={{ color: S.primary }}>Step {s.step}</div>
                <h3 className="text-lg font-semibold mb-2" style={{ color: S.text }}>{s.title}</h3>
                <p className="text-sm leading-relaxed" style={{ color: S.muted }}>{s.desc}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </section>

      {/* Features */}
      <section className="mx-auto max-w-6xl px-6 py-20">
        <Reveal>
          <div className="text-center mb-12">
            <h2 className="text-4xl font-semibold tracking-tight" style={{ color: S.text }}>
              Everything you need.<br />
              <span style={{ color: S.primary }}>Nothing you don't.</span>
            </h2>
          </div>
        </Reveal>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[
            { icon: "📖", title: "AI Step-by-Step Breakdown", desc: "Not just flashcards — a full structured guide explaining your topic from start to finish.", badge: "Unique" },
            { icon: "🔬", title: "Deep Dive Articles", desc: "Go beyond the basics. AI writes expert-level articles on any topic you've studied.", badge: "Unique" },
            { icon: "🧠", title: "Quiz Mode", desc: "10 AI-generated MCQ questions from your flashcards. Real test conditions. Real scores.", badge: "Unique" },
            { icon: "📸", title: "Photo Problem Solver", desc: "Snap any problem. Get a hint first to make you think, then the full solution.", badge: "Unique" },
            { icon: "🎙️", title: "Live Lecture Notes", desc: "Record your lecture and get flashcards generated automatically in real time.", badge: "Unique" },
            { icon: "🎧", title: "Podcast Recap", desc: "Turn your notes into a 2-min human-voiced audio recap. Listen anywhere.", badge: "Max" },
            { icon: "🗺️", title: "Knowledge Map", desc: "See every subject you've ever studied and your mastery level — all in one place.", badge: "Unique" },
            { icon: "👥", title: "Friends & Leaderboard", desc: "Add friends, compete on XP leaderboards, study together.", badge: "Pro" },
            { icon: "🔗", title: "Share Packs", desc: "One click generates a public link. Anyone can study your pack without an account.", badge: "Pro" },
          ].map((f, i) => (
            <Reveal key={f.title} delay={i * 60}>
              <div className="rounded-2xl p-6 transition h-full"
                style={{ background: S.surface, border: `1px solid ${S.border}` }}
                onMouseEnter={(e) => (e.currentTarget.style.borderColor = S.primary)}
                onMouseLeave={(e) => (e.currentTarget.style.borderColor = S.border)}>
                <div className="flex items-start justify-between mb-3">
                  <span className="text-2xl">{f.icon}</span>
                  <span className="text-xs font-medium px-2 py-1 rounded-full"
                    style={{ background: "#0F2318", color: S.primary, border: `1px solid ${S.primary}` }}>
                    {f.badge === "Unique" ? "Unique to Stydra" : f.badge}
                  </span>
                </div>
                <h3 className="font-semibold mb-1" style={{ color: S.text }}>{f.title}</h3>
                <p className="text-sm leading-relaxed" style={{ color: S.muted }}>{f.desc}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </section>

      {/* Gamification */}
      <section className="mx-auto max-w-6xl px-6 py-20">
        <Reveal>
          <div className="text-center mb-12">
            <div className="inline-flex items-center gap-2 rounded-full px-4 py-2 mb-6 text-xs font-medium"
              style={{ background: "#0F2318", border: `1px solid ${S.primary}`, color: S.primary }}>
              🎮 Gamified learning
            </div>
            <h2 className="text-5xl font-semibold tracking-tight" style={{ color: S.text }}>
              Studying that feels like<br /><span style={{ color: S.primary }}>playing a game.</span>
            </h2>
            <p className="mx-auto mt-6 max-w-2xl text-lg" style={{ color: S.muted }}>
              XP, levels, streaks, leaderboards — applied to studying. You won't want to stop.
            </p>
          </div>
        </Reveal>
        <div className="grid gap-6 sm:grid-cols-3">
          {[0,1,2].map((i) => (
            <Reveal key={i} delay={i * 150}>
              {i === 0 && (
                <div className="rounded-2xl p-8 text-center" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
                  <div className="text-5xl mb-4">⚡</div>
                  <h3 className="text-xl font-semibold mb-2" style={{ color: S.text }}>XP & Levels</h3>
                  <p className="text-sm leading-relaxed mb-6" style={{ color: S.muted }}>Earn XP every time you study. Level up from Curious all the way to Master.</p>
                  <div className="space-y-2">
                    {["Curious","Beginner","Student","Scholar","Expert","Master"].map((level, idx) => (
                      <div key={level} className="flex items-center justify-between text-xs px-3 py-1.5 rounded-full"
                        style={{ background: idx < 3 ? "#0F2318" : S.border, border: `1px solid ${idx < 3 ? S.primary : S.border}` }}>
                        <span style={{ color: idx < 3 ? S.primary : S.muted }}>Level {idx + 1}</span>
                        <span style={{ color: idx < 3 ? S.accent : S.muted }}>{level}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {i === 1 && (
                <div className="rounded-2xl p-8 text-center" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
                  <div className="text-5xl mb-4">🔥</div>
                  <h3 className="text-xl font-semibold mb-2" style={{ color: S.text }}>Daily Streaks</h3>
                  <p className="text-sm leading-relaxed mb-6" style={{ color: S.muted }}>Study every day and keep your streak alive. Miss a day and it resets.</p>
                  <div className="flex justify-center gap-2 mb-4">
                    {["M","T","W","T","F","S","S"].map((day, idx) => (
                      <div key={idx} className="h-9 w-9 rounded-full flex items-center justify-center text-xs font-semibold"
                        style={{ background: idx < 5 ? S.primary : S.surface, color: idx < 5 ? S.primaryDark : S.muted, border: `1px solid ${idx < 5 ? S.primary : S.border}` }}>
                        {day}
                      </div>
                    ))}
                  </div>
                  <p className="text-2xl font-semibold" style={{ color: S.primary }}>5 day streak 🔥</p>
                  <p className="text-xs mt-1" style={{ color: S.muted }}>Keep it going — study today!</p>
                </div>
              )}
              {i === 2 && (
                <div className="rounded-2xl p-8 text-center" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
                  <div className="text-5xl mb-4">🏆</div>
                  <h3 className="text-xl font-semibold mb-2" style={{ color: S.text }}>Friend Leaderboard</h3>
                  <p className="text-sm leading-relaxed mb-6" style={{ color: S.muted }}>Add friends and see who's studying the most.</p>
                  <div className="space-y-2">
                    {[{rank:"🥇",name:"You",xp:"1,240 XP",h:true},{rank:"🥈",name:"Alex",xp:"980 XP",h:false},{rank:"🥉",name:"Jamie",xp:"840 XP",h:false},{rank:"4",name:"Sam",xp:"620 XP",h:false}].map((e) => (
                      <div key={e.name} className="flex items-center justify-between text-sm px-3 py-2 rounded-xl"
                        style={{ background: e.h ? "#0F2318" : S.surface, border: `1px solid ${e.h ? S.primary : S.border}` }}>
                        <span>{e.rank}</span>
                        <span style={{ color: e.h ? S.primary : S.text }}>{e.name}</span>
                        <span style={{ color: S.muted }}>{e.xp}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </Reveal>
          ))}
        </div>
      </section>

      {/* Comparison — animated */}
      <section className="mx-auto max-w-6xl px-6 py-20">
        <Reveal>
          <div className="text-center mb-12">
            <h2 className="text-4xl font-semibold tracking-tight" style={{ color: S.text }}>Stydra vs everything else</h2>
            <p className="mt-4 text-lg" style={{ color: S.muted }}>Spoiler: we win every row.</p>
          </div>
        </Reveal>
        <ComparisonTable />
      </section>

      {/* Pricing */}
      <section className="mx-auto max-w-6xl px-6 py-20">
        <Reveal>
          <div className="text-center mb-12">
            <h2 className="text-4xl font-semibold tracking-tight" style={{ color: S.text }}>Simple, honest pricing</h2>
            <p className="mt-4 text-lg" style={{ color: S.muted }}>Start free. Upgrade when you're ready.</p>
            <div className="inline-flex items-center gap-2 rounded-full px-5 py-2.5 mt-6 text-sm font-medium"
              style={{ background: "#0F2318", border: `1px solid ${S.primary}`, color: S.primary }}>
              🎉 Launch offer — use code{" "}
              <span className="font-bold px-2 py-0.5 rounded-md" style={{ background: S.primary, color: S.primaryDark }}>LAUNCH30</span>
              {" "}for 30% off your first month
            </div>
          </div>
        </Reveal>
        <div className="grid gap-6 sm:grid-cols-3">
          {plans.map((p, i) => (
            <Reveal key={p.name} delay={i * 100}>
              <div className="rounded-2xl p-8 flex flex-col h-full"
                style={{ background: p.highlight ? "#0F2318" : S.surface, border: `1px solid ${p.highlight ? S.primary : S.border}` }}>
                {p.highlight && (
                  <div className="inline-flex w-fit rounded-full px-3 py-1 text-xs font-medium mb-4"
                    style={{ background: S.primary, color: S.primaryDark }}>Most popular</div>
                )}
                {p.trial && (
                  <div className="inline-flex w-fit rounded-full px-3 py-1 text-xs font-medium mb-4"
                    style={{ background: "#0F2318", border: `1px solid ${S.primary}`, color: S.primary }}>
                    {p.trial}
                  </div>
                )}
                <h3 className="text-lg font-semibold" style={{ color: S.text }}>{p.name}</h3>
                <div className="mt-2 flex items-end gap-1">
                  <span className="text-4xl font-semibold" style={{ color: p.highlight ? S.primary : S.text }}>{p.price}</span>
                  <span className="text-sm mb-1" style={{ color: S.muted }}>/{p.period}</span>
                </div>
                <p className="mt-2 text-sm" style={{ color: S.muted }}>{p.desc}</p>
                <ul className="mt-6 space-y-3 flex-1">
                  {p.features.map((f) => (
                    <li key={f} className="flex items-center gap-2 text-sm" style={{ color: S.accent }}>
                      <span style={{ color: S.primary }}>✓</span> {f}
                    </li>
                  ))}
                </ul>
                {p.name === "Free" ? (
                  <Link href={p.href} className="mt-8 rounded-full px-6 py-3 text-sm font-medium text-center transition block"
                    style={{ border: `1px solid ${S.border}`, color: S.accent }}>{p.cta}</Link>
                ) : (
                  <a href={p.href} target="_blank" rel="noopener noreferrer"
                    className="mt-8 rounded-full px-6 py-3 text-sm font-medium text-center transition block"
                    style={p.highlight ? { background: S.primary, color: S.primaryDark, fontWeight: 700 } : { border: `1px solid ${S.border}`, color: S.accent }}>
                    {p.cta}
                  </a>
                )}
              </div>
            </Reveal>
          ))}
        </div>
      </section>

      {/* Final CTA */}
      <section className="mx-auto max-w-6xl px-6 py-20">
        <Reveal>
          <div className="rounded-2xl p-16 text-center relative overflow-hidden"
            style={{ background: "#0F2318", border: `1px solid ${S.primary}` }}>
            <div className="absolute inset-0 pointer-events-none"
              style={{
                background: "radial-gradient(circle at 50% 50%, rgba(16,185,129,0.08) 0%, transparent 70%)",
                animation: "orbPulse 3s ease-in-out infinite",
              }} />
            <div className="relative">
              <p className="text-sm font-medium uppercase tracking-widest mb-4" style={{ color: S.primary }}>The question is simple</p>
              <h2 className="text-5xl font-semibold tracking-tight sm:text-6xl" style={{ color: S.text }}>
                Are you going to keep<br />
                <span style={{ color: S.primary }}>studying like everyone else?</span>
              </h2>
              <p className="mx-auto mt-6 max-w-xl text-xl" style={{ color: S.muted }}>
                Or are you going to use the one app that does everything — better than anything else out there?
              </p>
              <div className="mt-10 flex flex-col sm:flex-row items-center justify-center gap-4">
                <Link href="/auth" className="rounded-full px-12 py-5 text-lg font-medium transition"
                  style={{ background: S.primary, color: S.primaryDark, fontWeight: 700 }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = "#059669")}
                  onMouseLeave={(e) => (e.currentTarget.style.background = S.primary)}>
                  Start for free →
                </Link>
                <p className="text-sm" style={{ color: S.muted }}>No credit card · Free forever plan · 2 min setup</p>
              </div>
              <div className="mt-8 flex items-center justify-center gap-8 flex-wrap">
                {["Quizlet", "Anki", "Solvely", "Notion AI", "ChatGPT"].map((app) => (
                  <div key={app} className="flex items-center gap-2 text-sm" style={{ color: S.muted }}>
                    <span style={{ color: S.primary }}>✓</span> Better than {app}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </Reveal>
      </section>

      {/* Footer */}
      <footer className="mx-auto max-w-6xl px-6 py-8 flex items-center justify-between"
        style={{ borderTop: `1px solid ${S.border}` }}>
        <div className="flex items-center gap-2">
          <Image src="/logo.png" alt="Stydra" width={24} height={24} className="rounded-md" />
          <span className="text-sm font-medium" style={{ color: S.muted }}>Stydra</span>
        </div>
        <p className="text-xs" style={{ color: S.muted }}>© 2026 Stydra. Built for students who want to win.</p>
      </footer>
    </div>
  );
}