"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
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

function HeroGeometry() {
  return (
    <div className="relative w-full h-96 overflow-hidden">
      <svg viewBox="0 0 800 400" className="w-full h-full" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <style>{`
            @keyframes float1 { 0%,100%{transform:translateY(0px) rotate(0deg)} 50%{transform:translateY(-20px) rotate(5deg)} }
            @keyframes float2 { 0%,100%{transform:translateY(0px) rotate(0deg)} 50%{transform:translateY(-15px) rotate(-8deg)} }
            @keyframes float3 { 0%,100%{transform:translateY(0px) rotate(45deg)} 50%{transform:translateY(-25px) rotate(55deg)} }
            @keyframes pulse1 { 0%,100%{opacity:0.8} 50%{opacity:0.3} }
            @keyframes glow { 0%,100%{opacity:0.04} 50%{opacity:0.08} }
            @keyframes dash { 0%{stroke-dashoffset:1000} 100%{stroke-dashoffset:0} }
            .diamond-main{animation:float1 6s ease-in-out infinite;transform-origin:400px 200px}
            .diamond-inner{animation:float1 6s ease-in-out infinite;transform-origin:400px 200px}
            .diamond-core{animation:pulse1 3s ease-in-out infinite;transform-origin:400px 200px}
            .diamond-tr{animation:float2 8s ease-in-out infinite;transform-origin:650px 90px}
            .diamond-bl{animation:float3 7s ease-in-out infinite;transform-origin:120px 310px}
            .glow-1{animation:glow 4s ease-in-out infinite}
            .glow-2{animation:glow 3s ease-in-out infinite reverse}
            .dot-center{animation:pulse1 2s ease-in-out infinite}
          `}</style>
        </defs>
        {[...Array(10)].map((_,i)=><line key={`v${i}`} x1={i*90} y1="0" x2={i*90} y2="400" stroke="#1E3028" strokeWidth="0.5"/>)}
        {[...Array(6)].map((_,i)=><line key={`h${i}`} x1="0" y1={i*80} x2="800" y2={i*80} stroke="#1E3028" strokeWidth="0.5"/>)}
        <ellipse className="glow-1" cx="400" cy="200" rx="120" ry="60" fill="#10B981" opacity="0.04"/>
        <ellipse className="glow-2" cx="400" cy="200" rx="60" ry="30" fill="#10B981" opacity="0.06"/>
        <g className="diamond-main"><polygon points="400,80 520,200 400,320 280,200" fill="none" stroke="#10B981" strokeWidth="1.5" opacity="0.8"/></g>
        <g className="diamond-inner"><polygon points="400,120 480,200 400,280 320,200" fill="#0F2318" stroke="#10B981" strokeWidth="1" opacity="0.6"/></g>
        <g className="diamond-core"><polygon points="400,160 440,200 400,240 360,200" fill="#10B981" opacity="0.15"/></g>
        <g className="diamond-tr"><polygon points="650,40 700,90 650,140 600,90" fill="none" stroke="#10B981" strokeWidth="1" opacity="0.5"/><polygon points="650,65 675,90 650,115 625,90" fill="#10B981" opacity="0.1"/></g>
        <g className="diamond-bl"><polygon points="120,260 170,310 120,360 70,310" fill="none" stroke="#10B981" strokeWidth="1" opacity="0.4"/><polygon points="120,280 145,305 120,330 95,305" fill="#10B981" opacity="0.08"/></g>
        <g style={{animation:"float2 9s ease-in-out infinite",transformOrigin:"720px 150px"}}><polygon points="720,130 740,150 720,170 700,150" fill="none" stroke="#86EFAC" strokeWidth="0.8" opacity="0.3"/></g>
        <g style={{animation:"float3 10s ease-in-out infinite",transformOrigin:"80px 180px"}}><polygon points="80,165 95,180 80,195 65,180" fill="none" stroke="#86EFAC" strokeWidth="0.8" opacity="0.25"/></g>
        <line x1="150" y1="100" x2="280" y2="200" stroke="#10B981" strokeWidth="0.5" opacity="0.3" style={{strokeDasharray:300,animation:"dash 3s ease-in-out infinite alternate"}}/>
        <line x1="660" y1="280" x2="520" y2="200" stroke="#10B981" strokeWidth="0.5" opacity="0.3" style={{strokeDasharray:300,animation:"dash 4s ease-in-out infinite alternate"}}/>
        <circle style={{animation:"float1 5s ease-in-out infinite"}} cx="150" cy="100" r="3" fill="#10B981" opacity="0.6"/>
        <circle style={{animation:"float2 7s ease-in-out infinite"}} cx="660" cy="280" r="3" fill="#10B981" opacity="0.6"/>
        <circle style={{animation:"float3 6s ease-in-out infinite"}} cx="720" cy="150" r="2" fill="#86EFAC" opacity="0.4"/>
        <circle style={{animation:"float1 8s ease-in-out infinite reverse"}} cx="80" cy="200" r="2" fill="#86EFAC" opacity="0.4"/>
        <circle className="dot-center" cx="400" cy="200" r="4" fill="#10B981" opacity="0.9"/>
      </svg>
    </div>
  );
}

const plans = [
  {
    name: "Free",
    price: "$0",
    period: "forever",
    desc: "Try Stydra risk free",
    href: "/auth",
    features: ["3 packs total", "10 flashcards per pack", "Study guide + key concepts", "Knowledge map", "XP and levels"],
    cta: "Get started free",
    highlight: false,
    trial: null,
  },
  {
    name: "Pro",
    price: "$7.99",
    period: "per month",
    desc: "For serious students",
    href: "https://stydra.lemonsqueezy.com/checkout/buy/8cc7d7d1-a62b-4882-9ef5-c354ed1a53ac",
    features: ["10 packs per month", "25 flashcards per pack", "Everything in Free", "Deep dive articles", "Friends and leaderboard", "Quiz mode", "Share packs publicly"],
    cta: "Start Pro",
    highlight: true,
    trial: "5 day free trial",
  },
  {
    name: "Max",
    price: "$24.99",
    period: "per month",
    desc: "For those who want everything",
    href: "https://stydra.lemonsqueezy.com/checkout/buy/d2baf7bb-636e-421c-85bc-7b2b77ba881e",
    features: ["Unlimited packs", "Unlimited flashcards", "Everything in Pro", "Podcast recaps", "Priority AI (faster)", "Early access to new features", "Premium support"],
    cta: "Start Max",
    highlight: false,
    trial: "3 day free trial",
  },
];

type Plan = "free" | "pro" | "max";

export default function Home() {
  const [loggedIn, setLoggedIn] = useState<boolean | null>(null);
  const [plan, setPlan] = useState<Plan>("free");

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

  // Define all features with access rules
  const allFeatures = [
    { href: "/upload", icon: "📝", title: "New study pack", desc: "Paste your notes and generate flashcards instantly with AI.", access: "free" },
    { href: "/dashboard", icon: "📚", title: "My packs", desc: "Review your saved flashcard packs and keep studying.", access: "free" },
    { href: "/solve", icon: "📸", title: "Problem Solver", desc: "Photo any problem and get a hint first, then the full solution.", access: "free" },
    { href: "/notes", icon: "🎙️", title: "Live Notes", desc: "Record your lecture and get flashcards generated automatically.", access: "free" },
    { href: "/knowledge", icon: "🗺️", title: "Knowledge map", desc: "See everything you've ever learned across all your subjects.", access: "free" },
    { href: "/chat", icon: "🤖", title: "AI Tutor", desc: "Ask your AI tutor anything about your study material.", access: "free" },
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
          <div className="flex items-center justify-between mb-2">
            <h1 className="text-3xl font-semibold tracking-tight">Welcome back 👋</h1>
          </div>
          <p className="mb-10" style={{ color: S.muted }}>What do you want to do today?</p>

          {/* Upgrade banner for free users */}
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

              // Locked feature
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

      {/* Nav */}
      <nav className="mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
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
      <section className="mx-auto max-w-6xl px-6 pt-12 pb-0">
        <div className="text-center mb-8">
          <div className="inline-flex items-center gap-2 rounded-full px-4 py-2 mb-6 text-xs font-medium"
            style={{ background: "#0F2318", border: `1px solid ${S.primary}`, color: S.primary }}>
            ✦ The study tool built for elite students
          </div>
          <h1 className="text-6xl font-semibold tracking-tight leading-tight sm:text-7xl" style={{ color: S.text }}>
            Built for the<br />
            <span style={{ color: S.primary }}>top 1% of students.</span>
          </h1>
          <p className="mx-auto mt-6 max-w-2xl text-xl leading-relaxed" style={{ color: S.muted }}>
            The students who ace every exam don't study harder — they study differently. Stydra gives you their exact system, powered by AI, in seconds.
          </p>
          <div className="mt-10 flex items-center justify-center gap-4">
            <Link href="/auth" className="rounded-full px-8 py-4 text-base font-medium transition"
              style={{ background: S.primary, color: S.primaryDark, fontWeight: 700 }}
              onMouseEnter={(e) => (e.currentTarget.style.background = "#059669")}
              onMouseLeave={(e) => (e.currentTarget.style.background = S.primary)}>
              Join the top 1% →
            </Link>
            <span className="text-sm" style={{ color: S.muted }}>Free to start. No credit card.</span>
          </div>
        </div>
        <HeroGeometry />
      </section>

      {/* Average vs Elite */}
      <section className="mx-auto max-w-6xl px-6 py-20">
        <div className="text-center mb-12">
          <h2 className="text-4xl font-semibold tracking-tight" style={{ color: S.text }}>
            How top students study differently
          </h2>
        </div>
        <div className="grid gap-6 sm:grid-cols-2">
          <div className="rounded-2xl p-8" style={{ background: "#1A0A0A", border: "1px solid #3B1A1A" }}>
            <p className="text-sm font-medium mb-6 uppercase tracking-widest" style={{ color: "#F87171" }}>✗ Average students</p>
            <div className="space-y-4">
              {["Re-read notes hoping things stick","Highlight everything, remember nothing","Cram the night before the exam","Make flashcards manually for hours","Watch YouTube and forget by morning","Study alone with no feedback"].map((item) => (
                <div key={item} className="flex items-center gap-3">
                  <span style={{ color: "#F87171" }}>✗</span>
                  <span className="text-sm" style={{ color: "#9CA3AF" }}>{item}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="rounded-2xl p-8" style={{ background: "#0F2318", border: `1px solid ${S.primary}` }}>
            <p className="text-sm font-medium mb-6 uppercase tracking-widest" style={{ color: S.primary }}>✓ Stydra students</p>
            <div className="space-y-4">
              {["AI builds a complete study system in seconds","Step-by-step guides that actually explain things","Smart flashcards with active recall built in","Quiz mode that tests real understanding","Deep dive articles for expert-level knowledge","Friends, XP, levels — studying feels like a game"].map((item) => (
                <div key={item} className="flex items-center gap-3">
                  <span style={{ color: S.primary }}>✓</span>
                  <span className="text-sm" style={{ color: S.accent }}>{item}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Gamification */}
      <section className="mx-auto max-w-6xl px-6 py-20">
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
        <div className="grid gap-6 sm:grid-cols-3">
          <div className="rounded-2xl p-8 text-center" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
            <div className="text-5xl mb-4">⚡</div>
            <h3 className="text-xl font-semibold mb-2" style={{ color: S.text }}>XP & Levels</h3>
            <p className="text-sm leading-relaxed mb-6" style={{ color: S.muted }}>Earn XP every time you study. Level up from Curious all the way to Master.</p>
            <div className="space-y-2">
              {["Curious","Beginner","Student","Scholar","Expert","Master"].map((level, i) => (
                <div key={level} className="flex items-center justify-between text-xs px-3 py-1.5 rounded-full"
                  style={{ background: i < 3 ? "#0F2318" : S.border, border: `1px solid ${i < 3 ? S.primary : S.border}` }}>
                  <span style={{ color: i < 3 ? S.primary : S.muted }}>Level {i + 1}</span>
                  <span style={{ color: i < 3 ? S.accent : S.muted }}>{level}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="rounded-2xl p-8 text-center" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
            <div className="text-5xl mb-4">🔥</div>
            <h3 className="text-xl font-semibold mb-2" style={{ color: S.text }}>Daily Streaks</h3>
            <p className="text-sm leading-relaxed mb-6" style={{ color: S.muted }}>Study every day and keep your streak alive. Miss a day and it resets.</p>
            <div className="flex justify-center gap-2 mb-4">
              {["M","T","W","T","F","S","S"].map((day, i) => (
                <div key={i} className="h-9 w-9 rounded-full flex items-center justify-center text-xs font-semibold"
                  style={{ background: i < 5 ? S.primary : S.surface, color: i < 5 ? S.primaryDark : S.muted, border: `1px solid ${i < 5 ? S.primary : S.border}` }}>
                  {day}
                </div>
              ))}
            </div>
            <p className="text-2xl font-semibold" style={{ color: S.primary }}>5 day streak 🔥</p>
            <p className="text-xs mt-1" style={{ color: S.muted }}>Keep it going — study today!</p>
          </div>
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
        </div>
      </section>

      {/* Unique features */}
      <section className="mx-auto max-w-6xl px-6 py-20">
        <div className="text-center mb-12">
          <h2 className="text-4xl font-semibold tracking-tight" style={{ color: S.text }}>Features no other study app has</h2>
          <p className="mt-4 text-lg" style={{ color: S.muted }}>We didn't build another flashcard app. We built a complete learning system.</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[
            { icon: "📖", title: "AI Step-by-Step Breakdown", desc: "Not just flashcards — a full structured guide explaining your topic logically." },
            { icon: "🔬", title: "Deep Dive Articles", desc: "AI writes expert-level articles on any topic you've studied." },
            { icon: "🧠", title: "Quiz Mode", desc: "10 AI-generated multiple choice questions. Real test conditions. Real scores." },
            { icon: "📸", title: "Photo Problem Solver", desc: "Snap a photo of any problem. Get a hint first, then the full solution." },
            { icon: "🎙️", title: "Live Lecture Notes", desc: "Record your lecture and get flashcards generated automatically in real time." },
            { icon: "🎧", title: "Podcast Recap", desc: "Turn any pack into a 2-minute human-voiced audio recap. Listen anywhere." },
          ].map((f) => (
            <div key={f.title} className="rounded-2xl p-6 transition"
              style={{ background: S.surface, border: `1px solid ${S.border}` }}
              onMouseEnter={(e) => (e.currentTarget.style.borderColor = S.primary)}
              onMouseLeave={(e) => (e.currentTarget.style.borderColor = S.border)}>
              <div className="flex items-start justify-between mb-3">
                <span className="text-2xl">{f.icon}</span>
                <span className="text-xs font-medium px-2 py-1 rounded-full"
                  style={{ background: "#0F2318", color: S.primary, border: `1px solid ${S.primary}` }}>
                  Unique to Stydra
                </span>
              </div>
              <h3 className="font-semibold mb-1" style={{ color: S.text }}>{f.title}</h3>
              <p className="text-sm leading-relaxed" style={{ color: S.muted }}>{f.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Comparison */}
      <section className="mx-auto max-w-6xl px-6 py-20">
        <div className="text-center mb-12">
          <h2 className="text-4xl font-semibold tracking-tight" style={{ color: S.text }}>Stydra vs everything else</h2>
        </div>
        <div className="rounded-2xl overflow-hidden" style={{ border: `1px solid ${S.border}` }}>
          <table className="w-full">
            <thead>
              <tr style={{ background: S.surface }}>
                <th className="text-left px-6 py-4 text-sm font-medium" style={{ color: S.muted }}>Feature</th>
                <th className="px-6 py-4 text-sm font-semibold" style={{ color: S.primary }}>Stydra</th>
                <th className="px-6 py-4 text-sm font-medium" style={{ color: S.muted }}>Quizlet</th>
                <th className="px-6 py-4 text-sm font-medium" style={{ color: S.muted }}>Anki</th>
              </tr>
            </thead>
            <tbody>
              {[
                ["AI study guide generation","✓","✗","✗"],
                ["Step-by-step breakdown","✓","✗","✗"],
                ["Deep dive articles","✓","✗","✗"],
                ["Photo problem solver","✓","✗","✗"],
                ["Live lecture notes","✓","✗","✗"],
                ["Podcast recap (human voice)","✓","✗","✗"],
                ["Quiz mode","✓","✓","✗"],
                ["Gamification (XP, levels, streaks)","✓","✗","✗"],
                ["Friend leaderboard","✓","✗","✗"],
                ["Free to start","✓","✓","✓"],
              ].map(([feature, stydra, quizlet, anki], i) => (
                <tr key={feature} style={{ background: i % 2 === 0 ? S.bg : S.surface, borderTop: `1px solid ${S.border}` }}>
                  <td className="px-6 py-4 text-sm" style={{ color: S.text }}>{feature}</td>
                  <td className="px-6 py-4 text-center text-lg" style={{ color: S.primary }}>{stydra}</td>
                  <td className="px-6 py-4 text-center text-sm" style={{ color: quizlet === "✓" ? S.accent : S.muted }}>{quizlet}</td>
                  <td className="px-6 py-4 text-center text-sm" style={{ color: anki === "✓" ? S.accent : S.muted }}>{anki}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Pricing */}
      <section className="mx-auto max-w-6xl px-6 py-20">
        <div className="text-center mb-12">
          <h2 className="text-4xl font-semibold tracking-tight" style={{ color: S.text }}>Simple, honest pricing</h2>
          <p className="mt-4 text-lg" style={{ color: S.muted }}>Start free. Upgrade when you're ready.</p>
          <div className="inline-flex items-center gap-2 rounded-full px-5 py-2.5 mt-6 text-sm font-medium"
            style={{ background: "#0F2318", border: `1px solid ${S.primary}`, color: S.primary }}>
            🎉 Launch offer — use code <span className="font-bold mx-1 px-2 py-0.5 rounded-md" style={{ background: S.primary, color: S.primaryDark }}>LAUNCH30</span> for 30% off your first month
          </div>
        </div>
        <div className="grid gap-6 sm:grid-cols-3">
          {plans.map((plan) => (
            <div key={plan.name} className="rounded-2xl p-8 flex flex-col"
              style={{ background: plan.highlight ? "#0F2318" : S.surface, border: `1px solid ${plan.highlight ? S.primary : S.border}` }}>
              {plan.highlight && (
                <div className="inline-flex w-fit rounded-full px-3 py-1 text-xs font-medium mb-4"
                  style={{ background: S.primary, color: S.primaryDark }}>Most popular</div>
              )}
              {plan.trial && (
                <div className="inline-flex w-fit rounded-full px-3 py-1 text-xs font-medium mb-4"
                  style={{ background: "#0F2318", border: `1px solid ${S.primary}`, color: S.primary }}>
                  {plan.trial}
                </div>
              )}
              <h3 className="text-lg font-semibold" style={{ color: S.text }}>{plan.name}</h3>
              <div className="mt-2 flex items-end gap-1">
                <span className="text-4xl font-semibold" style={{ color: plan.highlight ? S.primary : S.text }}>{plan.price}</span>
                <span className="text-sm mb-1" style={{ color: S.muted }}>/{plan.period}</span>
              </div>
              <p className="mt-2 text-sm" style={{ color: S.muted }}>{plan.desc}</p>
              <ul className="mt-6 space-y-3 flex-1">
                {plan.features.map((f) => (
                  <li key={f} className="flex items-center gap-2 text-sm" style={{ color: S.accent }}>
                    <span style={{ color: S.primary }}>✓</span> {f}
                  </li>
                ))}
              </ul>
              {plan.name === "Free" ? (
                <Link href={plan.href} className="mt-8 rounded-full px-6 py-3 text-sm font-medium text-center transition block"
                  style={{ border: `1px solid ${S.border}`, color: S.accent }}>
                  {plan.cta}
                </Link>
              ) : (
                <a href={plan.href} target="_blank" rel="noopener noreferrer"
                  className="mt-8 rounded-full px-6 py-3 text-sm font-medium text-center transition block"
                  style={plan.highlight ? { background: S.primary, color: S.primaryDark, fontWeight: 700 } : { border: `1px solid ${S.border}`, color: S.accent }}>
                  {plan.cta}
                </a>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Bold bottom CTA */}
      <section className="mx-auto max-w-6xl px-6 py-20">
        <div className="rounded-2xl p-16 text-center relative overflow-hidden"
          style={{ background: "#0F2318", border: `1px solid ${S.primary}` }}>
          <div className="relative">
            <p className="text-sm font-medium uppercase tracking-widest mb-4" style={{ color: S.primary }}>The question is simple</p>
            <h2 className="text-5xl font-semibold tracking-tight sm:text-6xl" style={{ color: S.text }}>
              Are you going to keep<br /><span style={{ color: S.primary }}>studying like everyone else?</span>
            </h2>
            <p className="mx-auto mt-6 max-w-xl text-xl" style={{ color: S.muted }}>Or are you going to use the tool that actually works?</p>
            <Link href="/auth" className="mt-10 inline-flex rounded-full px-12 py-5 text-lg font-medium transition"
              style={{ background: S.primary, color: S.primaryDark, fontWeight: 700 }}
              onMouseEnter={(e) => (e.currentTarget.style.background = "#059669")}
              onMouseLeave={(e) => (e.currentTarget.style.background = S.primary)}>
              Start for free →
            </Link>
            <p className="mt-4 text-sm" style={{ color: S.muted }}>No credit card required · Free forever plan available</p>
          </div>
        </div>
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