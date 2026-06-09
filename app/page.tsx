"use client";

import Link from "next/link";
import { useEffect, useState, useRef } from "react";
import { createClient } from "@supabase/supabase-js";
import Image from "next/image";
import { S } from "@/lib/theme-tokens";
import { ThemePicker } from "@/components/ThemePicker";
import { NavLogo } from "@/components/NavLogo";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!
);


const CHECKOUT_PRO = "https://stydra.lemonsqueezy.com/checkout/buy/8cc7d7d1-a62b-4882-9ef5-c354ed1a53ac";
const CHECKOUT_MAX = "https://stydra.lemonsqueezy.com/checkout/buy/d2baf7bb-636e-421c-85bc-7b2b77ba881e";

// ── MOBILE DETECT ─────────────────────────────────────────────────
function useIsMobile() {
  const [isMobile, setIsMobile] = useState(false);
  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 768);
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);
  return isMobile;
}

// ── SCROLLED (for glass nav) ──────────────────────────────────────
function useScrolled(threshold = 24) {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > threshold);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [threshold]);
  return scrolled;
}

// ── SCROLL REVEAL ─────────────────────────────────────────────────
function useScrollReveal() {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => { if (entry.isIntersecting) { setVisible(true); observer.disconnect(); } },
      { threshold: 0.12 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return { ref, visible };
}

// ── COUNTER ───────────────────────────────────────────────────────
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
function Reveal({
  children, delay = 0, y = 28, x = 0, scale, className,
}: {
  children: React.ReactNode; delay?: number; y?: number; x?: number; scale?: number; className?: string;
}) {
  const { ref, visible } = useScrollReveal();
  const [isMobile, setIsMobile] = useState(false);
  useEffect(() => {
    const update = () => setIsMobile(window.innerWidth < 768);
    update();
  }, []);
  if (isMobile) return <div className={className}>{children}</div>;
  const hidden = `translate(${x}px, ${y}px)${scale ? ` scale(${scale})` : ""}`;
  return (
    <div ref={ref} className={className} style={{
      opacity: visible ? 1 : 0,
      transform: visible ? "translate(0,0)" : hidden,
      transition: `opacity 0.7s cubic-bezier(0.22,1,0.36,1) ${delay}ms, transform 0.7s cubic-bezier(0.22,1,0.36,1) ${delay}ms`,
      willChange: "opacity, transform",
    }}>
      {children}
    </div>
  );
}

// ── AURORA BACKGROUND ─────────────────────────────────────────────
function AuroraBackground() {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
      <div className="absolute -top-48 left-[15%] h-[520px] w-[520px] rounded-full"
        style={{ background: "radial-gradient(circle, rgba(16,185,129,0.16), transparent 65%)", filter: "blur(70px)", animation: "auroraDrift 18s ease-in-out infinite" }} />
      <div className="absolute top-[10%] right-[10%] h-[440px] w-[440px] rounded-full"
        style={{ background: "radial-gradient(circle, rgba(52,211,153,0.12), transparent 65%)", filter: "blur(80px)", animation: "auroraDrift 24s ease-in-out infinite reverse" }} />
      <div className="absolute bottom-0 left-1/2 h-[380px] w-[680px] -translate-x-1/2 rounded-full"
        style={{ background: "radial-gradient(circle, rgba(16,185,129,0.08), transparent 70%)", filter: "blur(90px)", animation: "auroraDrift 28s ease-in-out infinite" }} />
    </div>
  );
}

// ── SPOTLIGHT CARD (cursor-follow glow) ───────────────────────────
function SpotlightCard({
  children, className = "", style,
}: {
  children: React.ReactNode; className?: string; style?: React.CSSProperties;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x: -300, y: -300, active: false });
  return (
    <div
      ref={ref}
      onMouseMove={(e) => {
        const r = ref.current?.getBoundingClientRect();
        if (!r) return;
        setPos({ x: e.clientX - r.left, y: e.clientY - r.top, active: true });
      }}
      onMouseLeave={() => setPos((p) => ({ ...p, active: false }))}
      className={`relative overflow-hidden ${className}`}
      style={style}
    >
      <div className="pointer-events-none absolute inset-0 transition-opacity duration-300"
        style={{
          opacity: pos.active ? 1 : 0,
          background: `radial-gradient(440px circle at ${pos.x}px ${pos.y}px, rgba(16,185,129,0.13), transparent 60%)`,
        }} />
      <div className="relative flex h-full flex-col">{children}</div>
    </div>
  );
}

// ── MARQUEE ───────────────────────────────────────────────────────
function Marquee({ items, reverse = false, speed = 38 }: { items: string[]; reverse?: boolean; speed?: number }) {
  return (
    <div className="marquee-mask overflow-hidden">
      <div className="flex w-max gap-3"
        style={{ animation: `${reverse ? "marqueeXrev" : "marqueeX"} ${speed}s linear infinite` }}>
        {[...items, ...items].map((it, i) => (
          <span key={i} className="shrink-0 rounded-full px-5 py-2.5 text-sm font-medium whitespace-nowrap"
            style={{ background: S.surface, border: `1px solid ${S.border}`, color: S.accent }}>
            {it}
          </span>
        ))}
      </div>
    </div>
  );
}

// ── PARTICLES ─────────────────────────────────────────────────────
function Particles() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    canvas.width = canvas.offsetWidth;
    canvas.height = canvas.offsetHeight;
    const dots = Array.from({ length: 56 }, () => ({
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
        if (dist < 110) {
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.strokeStyle = `rgba(16,185,129,${0.16 * (1 - dist / 110)})`;
          ctx.lineWidth = 0.5;
          ctx.stroke();
        }
      }));
      raf = requestAnimationFrame(draw);
    }
    draw();
    return () => cancelAnimationFrame(raf);
  }, []);
  return <canvas ref={canvasRef} className="absolute inset-0 w-full h-full pointer-events-none" />;
}

// ── APP PREVIEW (live product demo, loops cleanly) ────────────────
function AppPreview() {
  const [phase, setPhase] = useState(0);
  const [stepCount, setStepCount] = useState(0);
  const [cardCount, setCardCount] = useState(0);
  const [xp, setXp] = useState(0);

  useEffect(() => {
    const timers: NodeJS.Timeout[] = [];
    function loop() {
      setPhase(0); setStepCount(0); setCardCount(0); setXp(0);
      timers.push(setTimeout(() => setPhase(1), 800));
      timers.push(setTimeout(() => {
        setPhase(2);
        let s = 0;
        const iv = setInterval(() => { s++; setStepCount(s); if (s >= 3) clearInterval(iv); }, 400);
        timers.push(iv as unknown as NodeJS.Timeout);
      }, 2000));
      timers.push(setTimeout(() => {
        setPhase(3);
        setStepCount(0);
        let c = 0;
        const iv = setInterval(() => { c++; setCardCount(c); if (c >= 4) clearInterval(iv); }, 350);
        timers.push(iv as unknown as NodeJS.Timeout);
      }, 3800));
      timers.push(setTimeout(() => {
        let x = 0;
        const iv = setInterval(() => { x += 8; setXp(x); if (x >= 120) clearInterval(iv); }, 30);
        timers.push(iv as unknown as NodeJS.Timeout);
      }, 5600));
      timers.push(setTimeout(loop, 9000));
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

  const steps = [
    { step: "01", title: "The causes of the French Revolution", w: "90%" },
    { step: "02", title: "Key events: 1789-1799", w: "75%" },
    { step: "03", title: "Impact on modern democracy", w: "85%" },
  ];

  return (
    <div className="rounded-2xl relative overflow-hidden" style={{ background: S.surface, border: `1px solid ${S.border}`, height: "370px" }}>
      {/* Header */}
      <div className="flex items-center gap-2 px-5 py-3" style={{ borderBottom: `1px solid ${S.border}` }}>
        <div className="h-5 w-5 rounded-md" style={{ background: S.primary, opacity: 0.8 }} />
        <span className="text-sm font-semibold" style={{ color: S.text }}>Stydra</span>
        <span className="ml-auto text-xs px-2 py-1 rounded-full transition-all duration-500"
          style={{ background: "#0F2318", color: phase >= 2 ? S.primary : S.muted }}>
          {phase <= 0 ? "Ready" : phase === 1 ? "Reading notes..." : "✓ Pack generated!"}
        </span>
      </div>

      {/* Phase 0–1: notes box */}
      {phase < 2 && (
        <div className="absolute inset-x-0 px-5 pt-3">
          <div className="rounded-xl p-4" style={{ background: S.bg, border: `1px solid ${phase === 1 ? S.primary : S.border}`, transition: "border-color 0.5s" }}>
            <p className="text-xs font-medium mb-1" style={{ color: S.muted }}>Your notes</p>
            <p className="text-xs leading-relaxed" style={{ color: phase === 1 ? S.muted : S.text }}>
              {phase === 0 ? "The French Revolution began in 1789 as a period of radical political and societal change in France..." : "✓ Notes processed"}
            </p>
          </div>
        </div>
      )}

      {/* Phase 2: study guide steps (staggered) */}
      {phase === 2 && (
        <div className="absolute inset-x-0 px-5 pt-3">
          <p className="text-xs font-medium uppercase tracking-wide mb-2" style={{ color: S.primary }}>📖 Step by step breakdown</p>
          <div className="space-y-2">
            {steps.slice(0, stepCount).map((item, i) => (
              <div key={i} className="rounded-xl p-3 flex gap-3 items-center"
                style={{ background: S.bg, border: `1px solid ${S.border}`, animation: "popIn 0.3s ease both" }}>
                <span className="text-xs font-bold shrink-0" style={{ color: S.primary }}>{item.step}</span>
                <div className="flex-1">
                  <div className="h-1.5 rounded-full mb-1" style={{ background: S.border, width: item.w }}>
                    <div className="h-1.5 rounded-full" style={{ width: "100%", background: S.primary, opacity: 0.5 }} />
                  </div>
                  <p className="text-xs" style={{ color: S.muted }}>{item.title}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Phase 3: flashcards (pop in one by one) + done banner */}
      {phase === 3 && (
        <div className="absolute inset-x-0 px-5 pt-3">
          <p className="text-xs font-medium uppercase tracking-wide mb-2" style={{ color: S.primary }}>🃏 Flashcards ({cardCount}/4)</p>
          <div className="grid grid-cols-2 gap-2 mb-2">
            {cards.slice(0, cardCount).map((card, i) => (
              <div key={i} className="rounded-xl p-3"
                style={{ background: S.bg, border: `1px solid ${S.border}`, animation: "popIn 0.3s ease both" }}>
                <p className="text-xs font-medium mb-1" style={{ color: S.text }}>{card.q}</p>
                <p className="text-xs" style={{ color: S.primary }}>{card.a}</p>
              </div>
            ))}
          </div>
          {xp > 0 && (
            <div className="rounded-xl p-3 flex items-center gap-2"
              style={{ background: "#0F2318", border: `1px solid ${S.primary}`, animation: "popIn 0.3s ease both" }}>
              <span style={{ color: S.primary }}>✓</span>
              <p className="text-xs" style={{ color: S.accent }}>Pack saved · Quiz ready · +{xp} XP earned</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ── COMPARISON TABLE ──────────────────────────────────────────────
function ComparisonTable() {
  const { ref, visible } = useScrollReveal();
  const [highlighted, setHighlighted] = useState(-1);
  const rows = [
    ["Wrong-answer explanations","✓","✗","✗","✗"],
    ["AI tutor with your notes","✓","✗","✗","✗"],
    ["Weak spots mode","✓","✗","✗","✗"],
    ["Spaced repetition + due cards","✓","✗","✓","✗"],
    ["Personalised study plan","✓","✗","✗","✗"],
    ["AI study guide generation","✓","✓","✗","✗"],
    ["Photo problem solver","✓","✗","✗","✓"],
    ["Podcast recap","✓","✗","✗","✗"],
    ["Gamification (XP, streaks)","✓","✗","✗","✗"],
    ["Friend leaderboard","✓","✗","✗","✗"],
    ["Free to start","✓","✓","✓","✓"],
  ];
  useEffect(() => {
    if (!visible) return;
    let i = 0;
    const iv = setInterval(() => {
      setHighlighted(i); i++;
      if (i >= rows.length) clearInterval(iv);
    }, 160);
    return () => clearInterval(iv);
  }, [visible]);
  return (
    <div ref={ref} className="rounded-2xl overflow-x-auto" style={{ border: `1px solid ${S.border}` }}>
      <table className="w-full min-w-[520px]">
        <thead>
          <tr style={{ background: S.surface }}>
            <th className="text-left px-4 py-4 text-sm font-medium" style={{ color: S.muted }}>Feature</th>
            <th className="px-4 py-4 text-sm font-semibold" style={{ color: S.primary }}>Stydra</th>
            <th className="px-4 py-4 text-sm font-medium" style={{ color: S.muted }}>Turbo AI</th>
            <th className="px-4 py-4 text-sm font-medium" style={{ color: S.muted }}>Anki</th>
            <th className="px-4 py-4 text-sm font-medium" style={{ color: S.muted }}>Solvely</th>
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
              <td className="px-4 py-3 text-xs sm:text-sm" style={{ color: S.text }}>{feature}</td>
              <td className="px-4 py-3 text-center text-base" style={{ color: S.primary }}>{stydra}</td>
              <td className="px-4 py-3 text-center text-sm" style={{ color: quizlet === "✓" ? S.accent : S.muted }}>{quizlet}</td>
              <td className="px-4 py-3 text-center text-sm" style={{ color: anki === "✓" ? S.accent : S.muted }}>{anki}</td>
              <td className="px-4 py-3 text-center text-sm" style={{ color: solvely === "✓" ? S.accent : S.muted }}>{solvely}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ── ANIMATED STATS ────────────────────────────────────────────────
function AnimatedStats() {
  const { ref, visible } = useScrollReveal();
  const c1 = useCounter(10, 1000, visible);
  const c2 = useCounter(6, 800, visible);
  const c3 = useCounter(100, 1200, visible);
  return (
    <div ref={ref} className="mt-10 grid grid-cols-3 gap-4 pt-10" style={{ borderTop: `1px solid ${S.border}` }}>
      {[
        { value: `${c1}x`, label: "faster than manual studying" },
        { value: `${c2}`, label: "tools in one app" },
        { value: `${c3}%`, label: "AI powered" },
      ].map((stat) => (
        <div key={stat.label}>
          <p className="text-2xl sm:text-3xl font-semibold" style={{ color: S.primary }}>{stat.value}</p>
          <p className="text-xs mt-1" style={{ color: S.muted }}>{stat.label}</p>
        </div>
      ))}
    </div>
  );
}

// ── FAQ ITEM ──────────────────────────────────────────────────────
function FAQItem({ q, a }: { q: string; a: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-2xl overflow-hidden"
      style={{ background: S.surface, border: `1px solid ${open ? S.primary : S.border}`, transition: "border-color 0.3s ease" }}>
      <button onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between gap-4 p-5 text-left">
        <span className="font-medium text-sm sm:text-base" style={{ color: S.text }}>{q}</span>
        <span className="shrink-0 text-xl leading-none transition-transform duration-300"
          style={{ color: S.primary, transform: open ? "rotate(45deg)" : "none" }}>+</span>
      </button>
      <div style={{ maxHeight: open ? 260 : 0, opacity: open ? 1 : 0, transition: "max-height 0.4s ease, opacity 0.3s ease" }}>
        <p className="px-5 pb-5 text-sm leading-relaxed" style={{ color: S.muted }}>{a}</p>
      </div>
    </div>
  );
}

const plans = [
  {
    name: "Free", price: "$0", period: "forever", desc: "Try Stydra risk free", href: "/auth",
    features: ["3 packs per month", "10 flashcards per pack", "Study guide + key concepts", "Knowledge map", "XP and levels"],
    cta: "Get started free", highlight: false, trial: null,
  },
  {
    name: "Pro", price: "$7.99", period: "per month", desc: "For serious students", href: CHECKOUT_PRO,
    features: ["10 packs per month", "25 flashcards per pack", "Everything in Free", "AI tutor sidebar", "Deep dive articles", "Friends and leaderboard", "Quiz mode", "Share packs publicly"],
    cta: "Start Pro", highlight: true, trial: "5 day free trial",
  },
  {
    name: "Max", price: "$24.99", period: "per month", desc: "Everything, unlimited — for students who want to win", href: CHECKOUT_MAX,
    features: [
      "Everything in Pro, with zero limits",
      "Unlimited packs & flashcards",
      "🎧 Podcast recaps — exclusive to Max",
      "Premium human-like voice (coming soon)",
      "Priority AI — your generations skip the queue",
      "First access to every new feature",
      "Priority support, straight to the team",
    ],
    cta: "Go Max", highlight: false, trial: "3 day free trial",
  },
];

const testimonials = [
  { name: "Maya R.", role: "Pre-med, sophomore", initial: "M", quote: "I went from cramming the night before to actually understanding the material. My orgo grade jumped a full letter." },
  { name: "Devon K.", role: "CS major", initial: "D", quote: "The AI tutor knows my decks and quizzes me instead of just handing over answers. I haven't found anything else that does this." },
  { name: "Priya S.", role: "High school senior", initial: "P", quote: "Snap a math problem, get a hint first. It made me actually think it through. Other apps just give you the answer." },
  { name: "Liam T.", role: "Law student", initial: "L", quote: "I turned 80 pages of case notes into flashcards and a podcast I listen to on the train. It feels illegal how good this is." },
];

const faqs = [
  { q: "Is Stydra really free?", a: "Yes. The Free plan lets you create study packs with flashcards, step-by-step guides, quizzes, XP and streaks — no credit card, ever. You only upgrade if you want more packs and the advanced tools." },
  { q: "How is this different from Quizlet or Anki?", a: "Quizlet makes you build cards by hand and Anki has a brutal learning curve. Stydra generates everything from your notes in seconds — flashcards, guides, quizzes — with built-in spaced repetition, an AI tutor that knows your material, and an interface that actually feels good to use." },
  { q: "Will it work for my subject?", a: "Any subject. Paste your notes, upload a PDF, or drop a YouTube lecture link — biology, calculus, law, languages, history, you name it. If you can study it, Stydra can build a pack for it." },
  { q: "Can I cancel anytime?", a: "Anytime, in one click, no questions asked. Both Pro and Max start with a free trial so you can try everything before you pay." },
  { q: "Is my data private?", a: "Your notes and packs belong to you. Everything is secured per-account and is never shared or sold." },
];

type Plan = "free" | "pro" | "max";

export default function Home() {
  const [loggedIn, setLoggedIn] = useState<boolean | null>(null);
  const [plan, setPlan] = useState<Plan>("free");
  const isMobile = useIsMobile();
  const scrolled = useScrolled();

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
            <NavLogo size={40} />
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
                <p className="font-semibold" style={{ color: S.text }}>You&rsquo;re on the Free plan</p>
                <p className="text-sm mt-0.5" style={{ color: S.muted }}>Upgrade to unlock deep dives, friends, podcast recaps and more.</p>
              </div>
              <div className="flex gap-3 flex-wrap">
                <a href={CHECKOUT_PRO} target="_blank" rel="noopener noreferrer"
                  className="rounded-full px-4 py-2 text-sm font-medium transition"
                  style={{ background: S.primary, color: S.primaryDark, fontWeight: 700 }}>
                  Upgrade to Pro
                </a>
                <a href={CHECKOUT_MAX} target="_blank" rel="noopener noreferrer"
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
                  <a href={badge === "Pro" ? CHECKOUT_PRO : CHECKOUT_MAX}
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

  // ─────────────────────────────────────────────────────────────────
  //  LOGGED-OUT LANDING PAGE
  // ─────────────────────────────────────────────────────────────────
  return (
    <div className="relative min-h-screen font-sans grain" style={{ background: S.bg, color: S.text }}>
      {/* Page-wide atmosphere */}
      {!isMobile && (
        <div className="pointer-events-none fixed inset-0 z-0 bg-grid" style={{ opacity: 0.5 }} aria-hidden />
      )}

      {/* Nav */}
      <nav className="sticky top-0 z-50"
        style={{
          backdropFilter: scrolled ? "blur(16px)" : "none",
          WebkitBackdropFilter: scrolled ? "blur(16px)" : "none",
          background: scrolled ? "rgba(10,21,16,0.72)" : "transparent",
          borderBottom: `1px solid ${scrolled ? S.border : "transparent"}`,
          transition: "background 0.3s ease, border-color 0.3s ease, backdrop-filter 0.3s ease",
        }}>
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <NavLogo size={36} />
            <span className="text-xl font-semibold tracking-tight">Stydra</span>
          </div>
          <div className="hidden md:flex items-center gap-8 text-sm" style={{ color: S.muted }}>
            <a href="#how" className="transition hover:text-[#86EFAC]">How it works</a>
            <a href="#features" className="transition hover:text-[#86EFAC]">Features</a>
            <a href="#pricing" className="transition hover:text-[#86EFAC]">Pricing</a>
            <a href="#faq" className="transition hover:text-[#86EFAC]">FAQ</a>
          </div>
          <div className="flex items-center gap-3">
            <ThemePicker />
            <Link href="/auth" className="hidden sm:block text-sm font-medium transition" style={{ color: S.accent }}>Sign in</Link>
            <Link href="/auth" className="btn-glow rounded-full px-5 py-2.5 text-sm font-medium"
              style={{ background: S.primary, color: S.primaryDark, fontWeight: 700 }}>
              Get started free
            </Link>
          </div>
        </div>
      </nav>

      {/* Hero */}
      <section className="relative z-10 mx-auto max-w-6xl px-6 pt-10 pb-16 sm:pt-16 sm:pb-24 overflow-hidden">
        {!isMobile && <AuroraBackground />}
        {!isMobile && <div className="absolute inset-0 pointer-events-none"><Particles /></div>}

        <div className="grid lg:grid-cols-2 gap-12 lg:gap-16 items-center relative z-10">
          <div>
            <Reveal>
              <div className="inline-flex items-center gap-2 rounded-full px-4 py-2 mb-6 text-xs font-medium"
                style={{ background: "rgba(15,35,24,0.6)", border: `1px solid ${S.primary}`, color: S.primary }}>
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full rounded-full" style={{ background: S.primary, animation: "pulseRing 2s ease-out infinite" }} />
                  <span className="relative inline-flex h-2 w-2 rounded-full" style={{ background: S.primary }} />
                </span>
                The #1 AI study tool for serious students
              </div>
            </Reveal>

            <Reveal delay={80}>
              <h1 className="text-4xl sm:text-5xl lg:text-[4.2rem] font-semibold tracking-tight leading-[1.05]" style={{ color: S.text }}>
                The last study app<br />
                <span className="text-gradient">you&rsquo;ll ever need.</span>
              </h1>
            </Reveal>

            <Reveal delay={180}>
              <p className="mt-6 text-base sm:text-lg leading-relaxed max-w-xl" style={{ color: S.muted }}>
                Paste your notes. Stydra builds flashcards, step-by-step guides, quizzes, deep dives and podcast recaps — instantly. Everything Quizlet, Anki and Solvely do, combined. Then more.
              </p>
            </Reveal>

            <Reveal delay={280}>
              <div className="mt-8 flex flex-col sm:flex-row gap-4">
                <Link href="/auth"
                  className="btn-glow rounded-full px-8 py-4 text-base font-medium text-center"
                  style={{ background: S.primary, color: S.primaryDark, fontWeight: 700 }}>
                  Start for free →
                </Link>
                <a href="#how"
                  className="rounded-full px-8 py-4 text-base font-medium text-center transition"
                  style={{ border: `1px solid ${S.border}`, color: S.accent, background: "rgba(17,29,22,0.5)" }}>
                  See how it works
                </a>
              </div>
            </Reveal>

            <Reveal delay={360}>
              <div className="mt-6 flex items-center gap-4 flex-wrap">
                <div className="flex -space-x-2.5">
                  {["#10B981", "#34D399", "#86EFAC", "#0F2318"].map((c, i) => (
                    <div key={i} className="h-8 w-8 rounded-full flex items-center justify-center text-[10px] font-bold"
                      style={{ background: c, color: S.primaryDark, border: `2px solid ${S.bg}` }}>
                      {["A", "K", "M", "+"][i]}
                    </div>
                  ))}
                </div>
                <div>
                  <div className="flex items-center gap-1" style={{ color: S.primary }}>
                    {"★★★★★"}
                    <span className="ml-1 text-xs font-medium" style={{ color: S.text }}>4.9</span>
                  </div>
                  <p className="text-xs" style={{ color: S.muted }}>Loved by students who want to actually remember.</p>
                </div>
              </div>
            </Reveal>

            <AnimatedStats />
          </div>

          {/* App preview */}
          <Reveal delay={200} scale={0.96}>
            <div className="relative mt-4 lg:mt-0" style={!isMobile ? { animation: "floatYsoft 7s ease-in-out infinite" } : undefined}>
              {!isMobile && (
                <div className="absolute -inset-6 rounded-3xl pointer-events-none"
                  style={{ background: "radial-gradient(circle at 50% 40%, rgba(16,185,129,0.18), transparent 70%)", filter: "blur(30px)" }} />
              )}
              <div className="relative">
                <AppPreview />
                {!isMobile && (
                  <>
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
                  </>
                )}
              </div>
            </div>
          </Reveal>
        </div>
      </section>

      {/* Subject marquee */}
      <section className="relative z-10 py-10 border-y" style={{ borderColor: S.border }}>
        <p className="text-center text-xs font-medium uppercase tracking-widest mb-6" style={{ color: S.muted }}>
          Built for every class you take
        </p>
        <div className="space-y-3">
          <Marquee items={["Biology", "Calculus", "Organic Chemistry", "World History", "Spanish", "Physics", "Psychology", "Economics", "Anatomy"]} />
          <Marquee reverse items={["Statistics", "Law", "Computer Science", "Literature", "Neuroscience", "Philosophy", "Accounting", "MCAT prep", "Microbiology"]} />
        </div>
      </section>

      {/* Better than all apps */}
      <section className="relative z-10 mx-auto max-w-6xl px-6 py-16 sm:py-24">
        <Reveal>
          <div className="text-center mb-12">
            <div className="inline-flex items-center gap-2 rounded-full px-4 py-2 mb-6 text-xs font-medium"
              style={{ background: "#0F2318", border: `1px solid ${S.primary}`, color: S.primary }}>
              🏆 Best in class
            </div>
            <h2 className="text-3xl sm:text-5xl font-semibold tracking-tight" style={{ color: S.text }}>
              Every app. One place.<br />
              <span className="text-gradient">Done better.</span>
            </h2>
            <p className="mt-4 text-base sm:text-lg max-w-2xl mx-auto" style={{ color: S.muted }}>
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
            <Reveal key={item.app} delay={i * 70} className="h-full">
              <SpotlightCard className="rounded-2xl p-6 h-full transition-colors"
                style={{ background: S.surface, border: `1px solid ${S.border}` }}>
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
              </SpotlightCard>
            </Reveal>
          ))}
        </div>
        <Reveal delay={150}>
          <div className="mt-8 rounded-2xl p-5 sm:p-6 text-center" style={{ background: "#0F2318", border: `1px solid ${S.primary}` }}>
            <p className="text-base sm:text-lg font-semibold" style={{ color: S.text }}>
              Stydra = Quizlet + Anki + Solvely + Notion AI + ChatGPT + Podcast
            </p>
            <p className="mt-2 text-sm" style={{ color: S.muted }}>For less than the price of one of those apps per month.</p>
          </div>
        </Reveal>
      </section>

      {/* How it works */}
      <section id="how" className="relative z-10 mx-auto max-w-6xl px-6 py-16 sm:py-24 scroll-mt-20">
        <Reveal>
          <div className="text-center mb-12">
            <h2 className="text-3xl sm:text-5xl font-semibold tracking-tight" style={{ color: S.text }}>
              From notes to exam-ready<br />
              <span className="text-gradient">in under 10 seconds.</span>
            </h2>
          </div>
        </Reveal>
        <div className="grid gap-6 sm:grid-cols-3">
          {[
            { step: "01", icon: "📋", title: "Paste your notes", desc: "Copy anything — lecture slides, textbook pages, YouTube transcripts, PDFs. Just paste it in." },
            { step: "02", icon: "⚡", title: "AI builds your pack", desc: "Stydra generates a step-by-step guide, key concepts, and 20 flashcards in under 10 seconds." },
            { step: "03", icon: "🎓", title: "Study and level up", desc: "Flip cards, take quizzes, earn XP, listen to podcasts, ask your AI tutor. Actually remember things." },
          ].map((s, i) => (
            <Reveal key={s.step} delay={i * 130} className="h-full">
              <SpotlightCard className="rounded-2xl p-8 h-full" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
                <div className="text-5xl sm:text-6xl font-bold absolute top-4 right-6 opacity-[0.06]" style={{ color: S.primary }}>{s.step}</div>
                <div className="text-3xl mb-4">{s.icon}</div>
                <div className="text-xs font-medium mb-2" style={{ color: S.primary }}>Step {s.step}</div>
                <h3 className="text-lg font-semibold mb-2" style={{ color: S.text }}>{s.title}</h3>
                <p className="text-sm leading-relaxed" style={{ color: S.muted }}>{s.desc}</p>
              </SpotlightCard>
            </Reveal>
          ))}
        </div>
      </section>

      {/* Features */}
      <section id="features" className="relative z-10 mx-auto max-w-6xl px-6 py-16 sm:py-24 scroll-mt-20">
        <Reveal>
          <div className="text-center mb-12">
            <h2 className="text-3xl sm:text-5xl font-semibold tracking-tight" style={{ color: S.text }}>
              Everything you need.<br />
              <span className="text-gradient">Nothing you don&rsquo;t.</span>
            </h2>
          </div>
        </Reveal>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[
            { icon: "📖", title: "AI Step-by-Step Breakdown", desc: "Not just flashcards — a full structured guide explaining your topic from start to finish.", badge: "Unique" },
            { icon: "🔬", title: "Deep Dive Articles", desc: "Go beyond the basics. AI writes expert-level articles on any topic you've studied.", badge: "Unique" },
            { icon: "🧠", title: "Quiz Mode", desc: "10 AI-generated MCQ questions from your flashcards. Wrong answers get explained instantly.", badge: "Unique" },
            { icon: "📸", title: "Photo Problem Solver", desc: "Snap any problem. Get a hint first to make you think, then the full solution.", badge: "Unique" },
            { icon: "🎙️", title: "Live Lecture Notes", desc: "Record your lecture and get flashcards generated automatically in real time.", badge: "Unique" },
            { icon: "🤖", title: "AI Tutor", desc: "A personal tutor that knows all your packs. It quizzes you back instead of just handing answers.", badge: "Pro" },
            { icon: "🎧", title: "Podcast Recap", desc: "Turn your notes into a 2-min human-voiced audio recap. Listen anywhere.", badge: "Max" },
            { icon: "🗺️", title: "Knowledge Map", desc: "See every subject you've ever studied and your mastery level — all in one place.", badge: "Unique" },
            { icon: "👥", title: "Friends & Leaderboard", desc: "Add friends, compete on XP leaderboards, study together.", badge: "Pro" },
          ].map((f, i) => (
            <Reveal key={f.title} delay={i * 50} className="h-full">
              <SpotlightCard className="rounded-2xl p-6 h-full" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
                <div className="flex items-start justify-between mb-3">
                  <span className="text-2xl">{f.icon}</span>
                  <span className="text-xs font-medium px-2 py-1 rounded-full"
                    style={{ background: "#0F2318", color: S.primary, border: `1px solid ${S.primary}` }}>
                    {f.badge === "Unique" ? "Unique to Stydra" : f.badge}
                  </span>
                </div>
                <h3 className="font-semibold mb-1" style={{ color: S.text }}>{f.title}</h3>
                <p className="text-sm leading-relaxed" style={{ color: S.muted }}>{f.desc}</p>
              </SpotlightCard>
            </Reveal>
          ))}
        </div>
      </section>

      {/* Gamification */}
      <section className="relative z-10 mx-auto max-w-6xl px-6 py-16 sm:py-24">
        <Reveal>
          <div className="text-center mb-12">
            <div className="inline-flex items-center gap-2 rounded-full px-4 py-2 mb-6 text-xs font-medium"
              style={{ background: "#0F2318", border: `1px solid ${S.primary}`, color: S.primary }}>
              🎮 Gamified learning
            </div>
            <h2 className="text-4xl sm:text-5xl font-semibold tracking-tight" style={{ color: S.text }}>
              Studying that feels like<br /><span className="text-gradient">playing a game.</span>
            </h2>
            <p className="mx-auto mt-6 max-w-2xl text-base sm:text-lg" style={{ color: S.muted }}>
              XP, levels, streaks, leaderboards — applied to studying. You won&rsquo;t want to stop.
            </p>
          </div>
        </Reveal>
        <div className="grid gap-6 sm:grid-cols-3">
          <Reveal delay={0} className="h-full">
            <div className="rounded-2xl p-8 text-center h-full" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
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
          </Reveal>
          <Reveal delay={130} className="h-full">
            <div className="rounded-2xl p-8 text-center h-full" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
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
          </Reveal>
          <Reveal delay={260} className="h-full">
            <div className="rounded-2xl p-8 text-center h-full" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
              <div className="text-5xl mb-4">🏆</div>
              <h3 className="text-xl font-semibold mb-2" style={{ color: S.text }}>Friend Leaderboard</h3>
              <p className="text-sm leading-relaxed mb-6" style={{ color: S.muted }}>Add friends and see who&rsquo;s studying the most.</p>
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
          </Reveal>
        </div>
      </section>

      {/* vs Turbo AI */}
      <section className="relative z-10 mx-auto max-w-6xl px-6 py-16 sm:py-24">
        <Reveal>
          <div className="text-center mb-12">
            <div className="inline-flex items-center gap-2 rounded-full px-4 py-2 mb-6 text-xs font-medium"
              style={{ background: "#1A0A0A", border: "1px solid #F87171", color: "#F87171" }}>
              ✗ What other apps miss
            </div>
            <h2 className="text-3xl sm:text-5xl font-semibold tracking-tight" style={{ color: S.text }}>
              Turbo AI generates.<br /><span className="text-gradient">Stydra teaches.</span>
            </h2>
            <p className="mx-auto mt-6 max-w-xl text-base sm:text-lg" style={{ color: S.muted }}>
              Any app can dump flashcards on you. Only Stydra makes sure you actually learn them.
            </p>
          </div>
        </Reveal>

        <div className="grid gap-4 sm:grid-cols-3">
          {[
            {
              delay: 0,
              icon: "💡",
              title: "Explains every wrong answer",
              body: "Miss a quiz question? Stydra instantly explains why — pulling directly from your own notes. You leave understanding it, not just knowing you were wrong.",
              them: "Turbo AI marks you wrong and moves on.",
            },
            {
              delay: 100,
              icon: "🎯",
              title: "Remembers what you struggle with",
              body: "Every Hard-rated card is tracked. Overdue reviews surface automatically. You always know exactly what needs work — the app does the thinking for you.",
              them: "Turbo AI shows you the same deck every session.",
            },
            {
              delay: 200,
              icon: "📋",
              title: "Plans your exam prep",
              body: "Set your exam date and get a personalised day-by-day schedule built around your actual progress and weak spots. No more guessing what to study.",
              them: "Turbo AI generates content. You figure out the rest.",
            },
          ].map(({ delay, icon, title, body, them }) => (
            <Reveal key={title} delay={delay} className="h-full">
              <SpotlightCard className="rounded-2xl p-6 h-full flex flex-col gap-4"
                style={{ background: S.surface, border: `1px solid ${S.border}` }}>
                <div className="h-10 w-10 rounded-xl flex items-center justify-center text-xl shrink-0"
                  style={{ background: "#0F2318", border: `1px solid ${S.border}` }}>
                  {icon}
                </div>
                <div className="flex-1">
                  <h3 className="font-semibold text-base mb-2" style={{ color: S.text }}>{title}</h3>
                  <p className="text-sm leading-relaxed" style={{ color: S.muted }}>{body}</p>
                </div>
                <div className="flex items-start gap-2 rounded-xl px-3 py-2.5"
                  style={{ background: "#130808", border: "1px solid #3B1A1A" }}>
                  <span className="text-xs shrink-0 mt-0.5" style={{ color: "#F87171" }}>✗</span>
                  <p className="text-xs leading-relaxed" style={{ color: "#9B6B6B" }}>{them}</p>
                </div>
              </SpotlightCard>
            </Reveal>
          ))}
        </div>
      </section>

      {/* Testimonials */}
      <section className="relative z-10 mx-auto max-w-6xl px-6 py-16 sm:py-24">
        <Reveal>
          <div className="text-center mb-12">
            <div className="inline-flex items-center gap-1 mb-4 text-lg" style={{ color: S.primary }}>{"★★★★★"}</div>
            <h2 className="text-3xl sm:text-5xl font-semibold tracking-tight" style={{ color: S.text }}>
              Students don&rsquo;t go back.
            </h2>
            <p className="mt-4 text-base sm:text-lg max-w-2xl mx-auto" style={{ color: S.muted }}>
              Once it builds your first pack, the old way of studying is over.
            </p>
          </div>
        </Reveal>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {testimonials.map((t, i) => (
            <Reveal key={t.name} delay={i * 70} className="h-full">
              <SpotlightCard className="rounded-2xl p-6 h-full flex flex-col" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
                <div className="flex items-center gap-1 mb-3 text-sm" style={{ color: S.primary }}>{"★★★★★"}</div>
                <p className="text-sm leading-relaxed flex-1" style={{ color: S.accent }}>&ldquo;{t.quote}&rdquo;</p>
                <div className="flex items-center gap-3 mt-5 pt-5" style={{ borderTop: `1px solid ${S.border}` }}>
                  <div className="h-9 w-9 rounded-full flex items-center justify-center text-sm font-bold shrink-0"
                    style={{ background: S.primary, color: S.primaryDark }}>{t.initial}</div>
                  <div>
                    <p className="text-sm font-semibold" style={{ color: S.text }}>{t.name}</p>
                    <p className="text-xs" style={{ color: S.muted }}>{t.role}</p>
                  </div>
                </div>
              </SpotlightCard>
            </Reveal>
          ))}
        </div>
      </section>

      {/* Comparison */}
      <section className="relative z-10 mx-auto max-w-6xl px-6 py-16 sm:py-24">
        <Reveal>
          <div className="text-center mb-12">
            <h2 className="text-3xl sm:text-5xl font-semibold tracking-tight" style={{ color: S.text }}>See it side by side.</h2>
            <p className="mt-4 text-base sm:text-lg" style={{ color: S.muted }}>The features that actually move your grade — only one app has all of them.</p>
          </div>
        </Reveal>
        <Reveal delay={100}><ComparisonTable /></Reveal>
      </section>

      {/* Pricing */}
      <section id="pricing" className="relative z-10 mx-auto max-w-6xl px-6 py-16 sm:py-24 scroll-mt-20">
        <Reveal>
          <div className="text-center mb-12">
            <h2 className="text-3xl sm:text-5xl font-semibold tracking-tight" style={{ color: S.text }}>Simple, honest pricing</h2>
            <p className="mt-4 text-base sm:text-lg" style={{ color: S.muted }}>Start free. Upgrade when you&rsquo;re ready.</p>
            <div className="inline-flex items-center gap-2 rounded-full px-4 py-2.5 mt-6 text-xs sm:text-sm font-medium flex-wrap justify-center"
              style={{ background: "#0F2318", border: `1px solid ${S.primary}`, color: S.primary }}>
              🎉 Use code{" "}
              <span className="font-bold px-2 py-0.5 rounded-md" style={{ background: S.primary, color: S.primaryDark }}>LAUNCH30</span>
              {" "}for 30% off your first month
            </div>
          </div>
        </Reveal>
        <div className="grid gap-6 sm:grid-cols-3 items-start">
          {plans.map((p, i) => (
            <Reveal key={p.name} delay={i * 100} className="h-full" y={p.highlight ? 40 : 28}>
              <div className="rounded-2xl p-8 flex flex-col h-full relative"
                style={{
                  background: p.highlight ? "#0F2318" : S.surface,
                  border: `1px solid ${p.highlight ? S.primary : S.border}`,
                  boxShadow: p.highlight ? "0 20px 60px -20px rgba(16,185,129,0.4)" : "none",
                  transform: p.highlight && !isMobile ? "scale(1.03)" : "none",
                }}>
                {p.highlight && (
                  <div className="inline-flex w-fit rounded-full px-3 py-1 text-xs font-medium mb-4"
                    style={{ background: S.primary, color: S.primaryDark }}>Most popular</div>
                )}
                {p.trial && (
                  <div className="inline-flex w-fit rounded-full px-3 py-1 text-xs font-medium mb-4"
                    style={{ background: p.highlight ? "rgba(10,21,16,0.5)" : "#0F2318", border: `1px solid ${S.primary}`, color: S.primary }}>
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
                    className={`mt-8 rounded-full px-6 py-3 text-sm font-medium text-center transition block ${p.highlight ? "btn-glow" : ""}`}
                    style={p.highlight ? { background: S.primary, color: S.primaryDark, fontWeight: 700 } : { border: `1px solid ${S.border}`, color: S.accent }}>
                    {p.cta}
                  </a>
                )}
              </div>
            </Reveal>
          ))}
        </div>

        {/* Risk reversal / guarantee */}
        <Reveal delay={120}>
          <div className="mt-8 rounded-2xl p-6 sm:p-7 flex flex-col sm:flex-row items-center gap-5 text-center sm:text-left"
            style={{ background: S.surface, border: `1px solid ${S.border}` }}>
            <div className="shrink-0 h-14 w-14 rounded-2xl flex items-center justify-center text-2xl"
              style={{ background: "#0F2318", border: `1px solid ${S.primary}` }}>🛡️</div>
            <div className="flex-1">
              <p className="text-base sm:text-lg font-semibold" style={{ color: S.text }}>
                Try it risk-free. Cancel in one click.
              </p>
              <p className="mt-1 text-sm" style={{ color: S.muted }}>
                Every paid plan starts with a free trial — you won&rsquo;t be charged until it ends. Not for you? Cancel anytime in two taps, no emails, no &ldquo;are you sure&rdquo; loops. No card required to start free.
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-2 shrink-0">
              {["Free trial", "Cancel anytime", "No card to start"].map((t) => (
                <span key={t} className="rounded-full px-3 py-1 text-xs font-medium"
                  style={{ background: "#0F2318", border: `1px solid ${S.primary}`, color: S.primary }}>
                  ✓ {t}
                </span>
              ))}
            </div>
          </div>
        </Reveal>
      </section>

      {/* FAQ */}
      <section id="faq" className="relative z-10 mx-auto max-w-3xl px-6 py-16 sm:py-24 scroll-mt-20">
        <Reveal>
          <div className="text-center mb-12">
            <h2 className="text-3xl sm:text-5xl font-semibold tracking-tight" style={{ color: S.text }}>Questions?</h2>
            <p className="mt-4 text-base sm:text-lg" style={{ color: S.muted }}>Everything you need to know before you start.</p>
          </div>
        </Reveal>
        <div className="space-y-3">
          {faqs.map((f, i) => (
            <Reveal key={f.q} delay={i * 60}>
              <FAQItem q={f.q} a={f.a} />
            </Reveal>
          ))}
        </div>
      </section>

      {/* Final CTA */}
      <section className="relative z-10 mx-auto max-w-6xl px-6 py-16 sm:py-24">
        <Reveal>
          <div className="rounded-2xl p-10 sm:p-16 text-center relative overflow-hidden"
            style={{ background: "#0F2318", border: `1px solid ${S.primary}` }}>
            <div className="absolute inset-0 pointer-events-none"
              style={{ background: "radial-gradient(circle at 50% 0%, rgba(16,185,129,0.18) 0%, transparent 60%)", animation: "orbPulse 4s ease-in-out infinite" }} />
            <div className="relative">
              <p className="text-xs sm:text-sm font-medium uppercase tracking-widest mb-4" style={{ color: S.primary }}>The question is simple</p>
              <h2 className="text-3xl sm:text-5xl font-semibold tracking-tight" style={{ color: S.text }}>
                Are you going to keep<br />
                <span className="text-gradient">studying like everyone else?</span>
              </h2>
              <p className="mx-auto mt-6 max-w-xl text-base sm:text-xl" style={{ color: S.muted }}>
                Or are you going to use the one app that does everything — better than anything else out there?
              </p>
              <div className="mt-10 flex flex-col sm:flex-row items-center justify-center gap-4">
                <Link href="/auth" className="btn-glow rounded-full px-10 sm:px-12 py-4 sm:py-5 text-base sm:text-lg font-medium"
                  style={{ background: S.primary, color: S.primaryDark, fontWeight: 700 }}>
                  Start for free →
                </Link>
                <p className="text-sm" style={{ color: S.muted }}>No credit card · Free forever · 2 min setup</p>
              </div>
              <div className="mt-8 flex items-center justify-center gap-4 sm:gap-8 flex-wrap">
                {["Quizlet", "Anki", "Solvely", "Notion AI", "ChatGPT"].map((app) => (
                  <div key={app} className="flex items-center gap-2 text-xs sm:text-sm" style={{ color: S.muted }}>
                    <span style={{ color: S.primary }}>✓</span> Better than {app}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </Reveal>
      </section>

      {/* Footer */}
      <footer className="relative z-10 mx-auto max-w-6xl px-6 py-8 flex items-center justify-between flex-wrap gap-4"
        style={{ borderTop: `1px solid ${S.border}` }}>
        <div className="flex items-center gap-2">
          <NavLogo size={24} />
          <span className="text-sm font-medium" style={{ color: S.muted }}>Stydra</span>
        </div>
        <div className="flex items-center gap-6 text-xs" style={{ color: S.muted }}>
          <a href="#features" className="transition hover:text-[#86EFAC]">Features</a>
          <a href="#pricing" className="transition hover:text-[#86EFAC]">Pricing</a>
          <a href="#faq" className="transition hover:text-[#86EFAC]">FAQ</a>
          <Link href="/privacy" className="transition hover:text-[#86EFAC]">Privacy</Link>
          <Link href="/terms" className="transition hover:text-[#86EFAC]">Terms</Link>
          <Link href="/auth" className="transition hover:text-[#86EFAC]">Sign in</Link>
        </div>
        <p className="text-xs w-full sm:w-auto text-center sm:text-right" style={{ color: S.muted }}>© 2026 Stydra &middot; <Link href="/terms" className="transition hover:text-[#86EFAC]">Terms</Link> &middot; <Link href="/privacy" className="transition hover:text-[#86EFAC]">Privacy</Link></p>
      </footer>
    </div>
  );
}
