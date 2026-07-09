"use client";

import Link from "next/link";
import { useEffect, useState, useRef } from "react";
import { createClient } from "@supabase/supabase-js";
import { AnimatePresence, MotionConfig, motion, useScroll, useTransform, useReducedMotion } from "motion/react";
import { S } from "@/lib/theme-tokens";
import { ThemePicker } from "@/components/ThemePicker";
import { NavLogo } from "@/components/NavLogo";
import { ScrollStory } from "@/components/ScrollStory";
import { ProgressRing } from "@/components/ProgressRing";
import { getStreak } from "@/lib/streak";
import { getReviewedToday } from "@/lib/daily";
import { xpFromCards, getLevel, getNextLevel, levelProgress, xpToNext } from "@/lib/gamification";
import { localDateKey } from "@/lib/dates";
import { StudyHeatmap } from "@/components/StudyHeatmap";
import UpgradeNudge from "@/components/UpgradeNudge";
import { CHECKOUT_PRO, CHECKOUT_MAX, MANAGE_SUBSCRIPTION, checkoutWithUser } from "@/lib/checkout";
import {
  ArrowRight,
  Brain,
  Books,
  CalendarCheck,
  Camera,
  ChatCircleDots,
  Check,
  ClipboardText,
  Flame,
  Flask,
  GearSix,
  Headphones,
  Lightning,
  ListChecks,
  Lock,
  MapTrifold,
  Microphone,
  Minus,
  NotePencil,
  ShieldCheck,
  Target,
  Timer,
  Trophy,
  Users,
} from "@phosphor-icons/react";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!
);


// Tinted fills derived from the active theme — keeps every theme coherent
const TINT = "color-mix(in srgb, var(--primary) 10%, transparent)";
const TINT_BORDER = "color-mix(in srgb, var(--primary) 35%, transparent)";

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

// ── REVEAL WRAPPER ────────────────────────────────────────────────
function Reveal({
  children, delay = 0, y = 24, className,
}: {
  children: React.ReactNode; delay?: number; y?: number; className?: string;
}) {
  const { ref, visible } = useScrollReveal();
  const [isMobile, setIsMobile] = useState(false);
  useEffect(() => {
    setIsMobile(window.innerWidth < 768);
  }, []);
  if (isMobile) return <div className={className}>{children}</div>;
  return (
    <div ref={ref} className={className} style={{
      opacity: visible ? 1 : 0,
      transform: visible ? "translateY(0)" : `translateY(${y}px)`,
      transition: `opacity 0.7s cubic-bezier(0.22,1,0.36,1) ${delay}ms, transform 0.7s cubic-bezier(0.22,1,0.36,1) ${delay}ms`,
      willChange: "opacity, transform",
    }}>
      {children}
    </div>
  );
}

// ── APP PREVIEW (live product demo, loops cleanly) ────────────────
function AppPreview() {
  const [phase, setPhase] = useState(0);
  const [stepCount, setStepCount] = useState(0);
  const [cardCount, setCardCount] = useState(0);

  useEffect(() => {
    const timers: NodeJS.Timeout[] = [];
    function loop() {
      setPhase(0); setStepCount(0); setCardCount(0);
      timers.push(setTimeout(() => setPhase(1), 900));
      timers.push(setTimeout(() => {
        setPhase(2);
        let s = 0;
        const iv = setInterval(() => { s++; setStepCount(s); if (s >= 3) clearInterval(iv); }, 400);
        timers.push(iv as unknown as NodeJS.Timeout);
      }, 2100));
      timers.push(setTimeout(() => {
        setPhase(3);
        setStepCount(0);
        let c = 0;
        const iv = setInterval(() => { c++; setCardCount(c); if (c >= 4) clearInterval(iv); }, 350);
        timers.push(iv as unknown as NodeJS.Timeout);
      }, 4000));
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
    { step: "02", title: "Key events: 1789–1799", w: "75%" },
    { step: "03", title: "Impact on modern democracy", w: "85%" },
  ];

  // Springy entrance shared by list items — gentle rise, no harsh pop
  const itemSpring = {
    initial: { opacity: 0, y: 12, scale: 0.985 },
    animate: { opacity: 1, y: 0, scale: 1 },
    transition: { type: "spring" as const, stiffness: 300, damping: 26, mass: 0.9 },
  };
  // Phase containers crossfade: old content slides out, new slides in (mode="wait"
  // keeps them conditionally mounted — never two phases visible at once)
  const phaseAnim = {
    initial: { opacity: 0, y: 14 },
    animate: { opacity: 1, y: 0, transition: { duration: 0.38, ease: [0.22, 1, 0.36, 1] as const } },
    exit: { opacity: 0, y: -10, transition: { duration: 0.22, ease: "easeIn" as const } },
  };

  const statusLabel = phase <= 0 ? "ready" : phase === 1 ? "reading notes…" : "pack generated";

  return (
    <MotionConfig reducedMotion="user">
    <div className="rounded-2xl relative overflow-hidden" style={{ background: S.surface, border: `1px solid ${S.border}`, height: "380px" }}>
      {/* Window chrome */}
      <div className="flex items-center gap-3 px-5 py-3.5" style={{ borderBottom: `1px solid ${S.border}` }}>
        <div className="flex gap-1.5">
          {[0, 1, 2].map((i) => (
            <span key={i} className="h-2.5 w-2.5 rounded-full" style={{ background: S.border }} />
          ))}
        </div>
        <span className="text-xs font-medium" style={{ color: S.muted }}>stydra — new pack</span>
        <span className="ml-auto text-[11px] font-mono px-2 py-0.5 rounded-md transition-colors duration-500 overflow-hidden"
          style={{ background: phase >= 2 ? TINT : "transparent", border: `1px solid ${phase >= 2 ? TINT_BORDER : S.border}`, color: phase >= 2 ? S.primary : S.muted }}>
          <AnimatePresence mode="wait" initial={false}>
            <motion.span key={statusLabel} className="inline-block"
              initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2, ease: "easeOut" }}>
              {statusLabel}
            </motion.span>
          </AnimatePresence>
        </span>
      </div>

      <AnimatePresence mode="wait" initial={false}>
        {phase < 2 ? (
          /* Phase 0–1: notes box */
          <motion.div key="notes" className="absolute inset-x-0 px-5 pt-4" {...phaseAnim}>
            <div className="rounded-xl p-4" style={{ background: S.bg, border: `1px solid ${phase === 1 ? TINT_BORDER : S.border}`, transition: "border-color 0.5s" }}>
              <p className="text-[11px] font-medium uppercase tracking-wider mb-2" style={{ color: S.muted }}>Your notes</p>
              <AnimatePresence mode="wait" initial={false}>
                <motion.p key={phase === 0 ? "raw" : "processing"} className="text-xs leading-relaxed"
                  style={{ color: phase === 1 ? S.muted : S.text }}
                  initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }}>
                  {phase === 0 ? "The French Revolution began in 1789 as a period of radical political and societal change in France…" : "Notes processed — building your pack"}
                </motion.p>
              </AnimatePresence>
            </div>
          </motion.div>
        ) : phase === 2 ? (
          /* Phase 2: study guide steps */
          <motion.div key="guide" className="absolute inset-x-0 px-5 pt-4" {...phaseAnim}>
            <div className="flex items-center gap-2 mb-3">
              <ListChecks size={14} color="var(--primary)" />
              <p className="text-[11px] font-medium uppercase tracking-wider" style={{ color: S.primary }}>Study guide</p>
            </div>
            <div className="space-y-2">
              {steps.slice(0, stepCount).map((item, i) => (
                <motion.div key={i} className="rounded-xl p-3 flex gap-3 items-center"
                  style={{ background: S.bg, border: `1px solid ${S.border}` }} {...itemSpring}>
                  <span className="text-xs font-bold shrink-0 font-mono" style={{ color: S.primary }}>{item.step}</span>
                  <div className="flex-1">
                    <div className="h-1.5 rounded-full mb-1.5 overflow-hidden" style={{ background: S.border, width: item.w }}>
                      <motion.div className="h-1.5 rounded-full" style={{ background: S.primary, opacity: 0.5, transformOrigin: "left" }}
                        initial={{ scaleX: 0 }} animate={{ scaleX: 1 }}
                        transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1], delay: 0.12 }} />
                    </div>
                    <p className="text-xs" style={{ color: S.muted }}>{item.title}</p>
                  </div>
                </motion.div>
              ))}
            </div>
          </motion.div>
        ) : (
          /* Phase 3: flashcards */
          <motion.div key="cards" className="absolute inset-x-0 px-5 pt-4" {...phaseAnim}>
            <div className="flex items-center gap-2 mb-3">
              <Brain size={14} color="var(--primary)" />
              <p className="text-[11px] font-medium uppercase tracking-wider" style={{ color: S.primary }}>Flashcards · {cardCount}/4</p>
            </div>
            <div className="grid grid-cols-2 gap-2 mb-2">
              {cards.slice(0, cardCount).map((card, i) => (
                <motion.div key={i} className="rounded-xl p-3"
                  style={{ background: S.bg, border: `1px solid ${S.border}` }} {...itemSpring}>
                  <p className="text-xs font-medium mb-1" style={{ color: S.text }}>{card.q}</p>
                  <p className="text-xs" style={{ color: S.primary }}>{card.a}</p>
                </motion.div>
              ))}
            </div>
            {cardCount >= 4 && (
              <motion.div className="rounded-xl p-3 flex items-center gap-2.5"
                style={{ background: TINT, border: `1px solid ${TINT_BORDER}` }}
                initial={{ opacity: 0, y: 10, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ type: "spring", stiffness: 280, damping: 22 }}>
                <Check size={14} weight="bold" color="var(--primary)" />
                <p className="text-xs" style={{ color: S.accent }}>Pack saved — quiz &amp; review schedule ready</p>
              </motion.div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
    </MotionConfig>
  );
}

// ── COMPARISON TABLE ──────────────────────────────────────────────
function ComparisonTable() {
  const rows: [string, boolean, boolean, boolean, boolean][] = [
    ["Wrong-answer explanations", true, false, false, false],
    ["AI tutor trained on your notes", true, false, false, false],
    ["Weak-spots drilling", true, false, false, false],
    ["Spaced repetition + due cards", true, false, true, false],
    ["Personalised study plan", true, false, false, false],
    ["AI study guide generation", true, true, false, false],
    ["Photo problem solver", true, false, false, true],
    ["Audio recaps", true, false, false, false],
    ["Streaks, XP & leaderboard", true, false, false, false],
    ["Free to start", true, true, true, true],
  ];
  const Cell = ({ on, hero }: { on: boolean; hero?: boolean }) => (
    <td className="px-4 py-3.5 text-center" style={hero ? { background: TINT } : undefined}>
      {on ? (
        <Check size={16} weight="bold" color={hero ? "var(--primary)" : "var(--accent)"} style={{ display: "inline" }} />
      ) : (
        <Minus size={14} color="var(--muted)" style={{ display: "inline", opacity: 0.5 }} />
      )}
    </td>
  );
  return (
    <div>
      <div className="rounded-2xl overflow-x-auto" style={{ border: `1px solid ${S.border}` }}>
        <table className="w-full min-w-[560px]">
          <thead>
            <tr style={{ background: S.surface }}>
              <th className="text-left px-4 py-4 text-xs font-medium uppercase tracking-wider" style={{ color: S.muted }}>Capability</th>
              <th className="px-4 py-4 text-sm font-semibold" style={{ color: S.primary, background: TINT }}>Stydra</th>
              <th className="px-4 py-4 text-sm font-medium" style={{ color: S.muted }}>Turbo AI</th>
              <th className="px-4 py-4 text-sm font-medium" style={{ color: S.muted }}>Anki</th>
              <th className="px-4 py-4 text-sm font-medium" style={{ color: S.muted }}>Solvely</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([feature, a, b, c, d]) => (
              <tr key={feature} style={{ borderTop: `1px solid ${S.border}` }}>
                <td className="px-4 py-3.5 text-xs sm:text-sm" style={{ color: S.text }}>{feature}</td>
                <Cell on={a} hero />
                <Cell on={b} />
                <Cell on={c} />
                <Cell on={d} />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs" style={{ color: S.muted }}>Based on publicly listed features, June 2026.</p>
    </div>
  );
}

const plans = [
  {
    name: "Free", price: "$0", period: "forever", desc: "Everything you need to try the system.", href: "/auth",
    features: ["3 packs per month", "10 flashcards per pack", "Study guide + key concepts", "Spaced-repetition reviews", "Knowledge map, XP & streaks"],
    cta: "Get started", highlight: false, trial: null,
  },
  {
    // Signup first — upgrades happen in-app so the purchase is tied to the
    // account and the webhook can set the plan automatically.
    name: "Pro", price: "$7.99", period: "per month", desc: "The full study system, for one exam season or all of them.", href: "/auth",
    features: ["10 packs per month", "25 flashcards per pack", "AI tutor on every page", "Quiz mode with explanations", "Deep-dive articles", "Friends & leaderboard", "Share packs publicly"],
    cta: "Start free trial", highlight: true, trial: "1-day free trial",
  },
  {
    name: "Max", price: "$24.99", period: "per month", desc: "Zero limits, every feature, first in line.", href: "/auth",
    features: ["Everything in Pro — unlimited", "Unlimited packs & flashcards", "Audio recaps (exclusive)", "Premium voice, coming soon", "Priority AI generation", "First access to new features", "Priority support"],
    cta: "Start free trial", highlight: false, trial: "2-day free trial",
  },
];

const testimonials = [
  { name: "Maya R.", role: "Pre-med, sophomore", quote: "I went from cramming the night before to actually understanding the material. My orgo grade jumped a full letter." },
  { name: "Devon K.", role: "CS major", quote: "The AI tutor knows my decks and quizzes me instead of just handing over answers. I haven't found anything else that does this." },
  { name: "Priya S.", role: "High school senior", quote: "Snap a math problem, get a hint first. It made me actually think it through. Other apps just give you the answer." },
  { name: "Liam T.", role: "Law student", quote: "I turned 80 pages of case notes into flashcards and an audio recap I listen to on the train. It feels illegal how good this is." },
];

const faqs = [
  { q: "Is Stydra really free?", a: "Yes. The Free plan lets you create study packs with flashcards, step-by-step guides, quizzes, XP and streaks — no credit card, ever. You only upgrade if you want more packs and the advanced tools." },
  { q: "How is this different from Quizlet or Anki?", a: "Quizlet makes you build cards by hand and Anki has a brutal learning curve. Stydra generates everything from your notes in seconds — flashcards, guides, quizzes — with built-in spaced repetition, an AI tutor that knows your material, and an interface that actually feels good to use." },
  { q: "Will it work for my subject?", a: "Any subject. Paste your notes, upload a PDF, or drop a YouTube lecture link — biology, calculus, law, languages, history, you name it. If you can study it, Stydra can build a pack for it." },
  { q: "Can I cancel anytime?", a: "Anytime, in one click, no questions asked. Pro starts with a 1-day free trial and Max with a 2-day free trial, so you can try everything before you pay." },
  { q: "Is my data private?", a: "Your notes and packs belong to you. Everything is secured per-account and is never shared or sold." },
];

const SUBJECTS = ["Biology", "Calculus", "Organic Chemistry", "World History", "Spanish", "Physics", "Psychology", "Economics", "Anatomy", "Statistics", "Law", "Computer Science", "Literature", "Neuroscience", "Philosophy", "Accounting", "MCAT prep", "Microbiology"];

type Plan = "free" | "pro" | "max";

export default function Home() {
  const [loggedIn, setLoggedIn] = useState<boolean | null>(null);
  const [plan, setPlan] = useState<Plan>("free");
  const [userId, setUserId] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [portalUrl, setPortalUrl] = useState<string | null>(null);
  // Logged-in home data
  const [username, setUsername] = useState("");
  const [streak, setStreak] = useState(0);
  const [dueCount, setDueCount] = useState(0);
  const [reviewedToday, setReviewedToday] = useState(0);
  const [packsCount, setPacksCount] = useState(0);
  const [totalCards, setTotalCards] = useState(0);
  const [lastPack, setLastPack] = useState<{ id: number; title: string; cards: number } | null>(null);
  const [studiedDates, setStudiedDates] = useState<Set<string>>(new Set());
  const isMobile = useIsMobile();
  const scrolled = useScrolled();

  // Scroll-linked motion (marketing page): top progress bar + hero parallax
  const reduced = useReducedMotion();
  const { scrollY, scrollYProgress } = useScroll();
  const previewY = useTransform(scrollY, [0, 800], [0, 80]);
  const heroTextY = useTransform(scrollY, [0, 800], [0, -36]);
  const parallaxOn = !isMobile && !reduced;

  useEffect(() => {
    // Dev-only design preview: /?mockhome renders the logged-in home with sample
    // data so the layout can be inspected without auth (stripped from prod builds).
    if (process.env.NODE_ENV === "development" &&
        typeof window !== "undefined" && new URLSearchParams(window.location.search).has("mockhome")) {
      setLoggedIn(true); setUsername("Brandon"); setPlan("pro");
      setStreak(12); setDueCount(16); setReviewedToday(4); setPacksCount(8); setTotalCards(214);
      setLastPack({ id: 1, title: "Organic Chemistry — Ch. 4 Substitution", cards: 25 });
      const ds = new Set<string>();
      for (let i = 0; i < 84; i++) {
        if (i < 3 || (i * 7) % 10 < 6) { const d = new Date(); d.setDate(d.getDate() - i); ds.add(localDateKey(d)); }
      }
      setStudiedDates(ds);
      return;
    }

    supabase.auth.getUser().then(async ({ data }) => {
      if (!data.user) { setLoggedIn(false); return; }
      const uid = data.user.id;
      setUserId(uid);
      setUserEmail(data.user.email ?? null);

      const [profileRes, packsRes, progressRes, sessionsRes, streakVal] = await Promise.all([
        supabase.from("profiles").select("plan, username, customer_portal_url").eq("user_id", uid).single(),
        supabase.from("packs").select("id, title, flashcards, created_at").eq("user_id", uid).order("created_at", { ascending: false }),
        supabase.from("card_progress").select("next_review").eq("user_id", uid),
        supabase.from("study_sessions").select("studied_at").eq("user_id", uid),
        getStreak(uid),
      ]);

      setPlan((profileRes.data?.plan as Plan) ?? "free");
      setPortalUrl(profileRes.data?.customer_portal_url ?? null);
      const uname: string = profileRes.data?.username || "";
      setUsername(uname ? uname.charAt(0).toUpperCase() + uname.slice(1) : "");

      const packs = packsRes.data ?? [];
      setPacksCount(packs.length);
      setTotalCards(packs.reduce((n, p) => n + (p.flashcards?.length ?? 0), 0));
      if (packs[0]) setLastPack({ id: packs[0].id, title: packs[0].title, cards: packs[0].flashcards?.length ?? 0 });

      const today = localDateKey();
      setDueCount((progressRes.data ?? []).filter((c) => c.next_review && c.next_review <= today).length);
      setStudiedDates(new Set((sessionsRes.data ?? []).map((s: { studied_at: string }) => s.studied_at)));
      setStreak(streakVal ?? 0);
      setReviewedToday(getReviewedToday());
      setLoggedIn(true);
    });
  }, []);

  if (loggedIn === null) return null;

  // Checkout links with the buyer's identity attached (for webhook matching)
  const proCheckout = userId ? checkoutWithUser(CHECKOUT_PRO, userId, userEmail) : CHECKOUT_PRO;
  const maxCheckout = userId ? checkoutWithUser(CHECKOUT_MAX, userId, userEmail) : CHECKOUT_MAX;

  // Derived stats for the logged-in home
  const xp = xpFromCards(totalCards);
  const level = getLevel(xp);
  const nextLevel = getNextLevel(xp);
  const lvlProgress = levelProgress(xp);
  const toNext = xpToNext(xp);
  const dailyGoal = Math.max(10, reviewedToday + dueCount);
  const goalProgress = Math.min(100, Math.round((reviewedToday / dailyGoal) * 100));
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const dateStr = new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });

  // ── Logged-in home ───────────────────────────────────────────────
  const TOOLKIT = [
    { href: "/dashboard", icon: Books, title: "My packs", desc: "Every pack you\u2019ve built, ready to review.", access: "free" },
    { href: "/knowledge", icon: MapTrifold, title: "Knowledge map", desc: "Everything you\u2019ve learned, in one view.", access: "free" },
    { href: "/notes", icon: Microphone, title: "Live notes", desc: "Record a lecture, get flashcards back.", access: "free" },
    { href: "#ai-tutor", icon: ChatCircleDots, title: "AI tutor", desc: "A tutor that knows all your packs.", access: "pro" },
    { href: "/deepdive", icon: Flask, title: "Deep dive", desc: "Expert-level articles on any topic.", access: "pro" },
    { href: "/friends", icon: Users, title: "Friends", desc: "Study together, keep each other honest.", access: "pro" },
    { href: "/leaderboard", icon: Trophy, title: "Leaderboard", desc: "Friendly competition, ranked by XP.", access: "pro" },
    { href: "/podcast", icon: Headphones, title: "Podcast recap", desc: "Your notes as a 2-minute audio recap.", access: "max" },
  ];

  function canAccess(access: string) {
    if (access === "free") return true;
    if (access === "pro") return plan === "pro" || plan === "max";
    if (access === "max") return plan === "max";
    return false;
  }

  if (loggedIn) {
    const quickActions = [
      { href: "/upload", icon: NotePencil, label: "New pack" },
      { href: "/review", icon: Lightning, label: "Daily review" },
      { href: "/weak-spots", icon: Target, label: "Weak spots" },
      { href: "/solve", icon: Camera, label: "Photo solver" },
    ];
    return (
      <div className="min-h-screen font-sans" style={{ background: S.bg, color: S.text }}>
        <nav className="sticky top-0 z-40"
          style={{
            backdropFilter: scrolled ? "blur(16px)" : "none",
            WebkitBackdropFilter: scrolled ? "blur(16px)" : "none",
            background: scrolled ? "color-mix(in srgb, var(--bg) 82%, transparent)" : "transparent",
            borderBottom: `1px solid ${scrolled ? S.border : "transparent"}`,
            transition: "background 0.3s ease, border-color 0.3s ease",
          }}>
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <NavLogo size={36} />
            <span className="text-xl font-semibold tracking-tight font-display">Stydra</span>
          </div>
          <div className="flex items-center gap-3">
            <div className="hidden sm:block rounded-full px-3 py-1 text-xs font-medium"
              style={{ background: TINT, border: `1px solid ${TINT_BORDER}`, color: S.primary }}>
              {plan === "free" ? "Free" : plan === "pro" ? "Pro" : "Max"}
            </div>
            <Link href="/profile" className="hidden sm:block btn-ghost rounded-full px-4 py-2 text-sm font-medium"
              style={{ border: `1px solid ${S.border}`, color: S.accent }}>Profile</Link>
            <Link href="/settings" aria-label="Settings" className="btn-ghost rounded-full p-2.5 flex items-center justify-center"
              style={{ border: `1px solid ${S.border}`, color: S.accent }}>
              <GearSix size={16} />
            </Link>
            <button onClick={async () => { await supabase.auth.signOut(); setLoggedIn(false); }}
              className="btn-ghost rounded-full px-4 py-2 text-sm font-medium whitespace-nowrap"
              style={{ border: `1px solid ${S.border}`, color: S.accent }}>Sign out</button>
          </div>
        </div>
        </nav>

        <main className="mx-auto max-w-6xl px-6 pb-24 pt-8">
          {/* Greeting */}
          <div className="mb-8">
            <p className="text-sm mb-1.5" style={{ color: S.muted }}>{dateStr}</p>
            <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight" style={{ color: S.text }}>
              {greeting}{username ? `, ${username}` : ""}
            </h1>
          </div>

          {/* Action zone (left) + momentum rail (right) */}
          <div className="grid lg:grid-cols-[minmax(0,1fr)_340px] gap-5 items-start mb-10">
          <div className="min-w-0 flex flex-col gap-5">

          {/* Today hero */}
          <div className="rounded-3xl p-7 sm:p-9 relative overflow-hidden"
            style={{ background: S.surface, border: `1px solid ${dueCount > 0 ? TINT_BORDER : S.border}` }}>
            <div className="pointer-events-none absolute inset-0" aria-hidden
              style={{ background: "radial-gradient(560px 300px at 8% 0%, color-mix(in srgb, var(--primary) 11%, transparent), transparent 70%)" }} />
            <div className="relative grid lg:grid-cols-[1fr_auto] gap-8 items-center">
              <div>
                <p className="text-xs font-medium uppercase tracking-[0.2em] mb-3" style={{ color: S.primary }}>Today</p>
                <h2 className="font-display text-2xl sm:text-[2.1rem] font-bold leading-tight" style={{ color: S.text }}>
                  {dueCount > 0
                    ? `${dueCount} card${dueCount !== 1 ? "s" : ""} ready for review`
                    : packsCount === 0
                      ? "Build your first study pack"
                      : "All clear \u2014 you\u2019re ahead"}
                </h2>
                <p className="mt-3 text-sm sm:text-base max-w-md leading-relaxed" style={{ color: S.muted }}>
                  {dueCount > 0
                    ? streak > 0
                      ? `Clear them to keep your ${streak}-day streak alive \u2014 it takes about ${Math.max(2, Math.ceil(dueCount / 6))} minutes.`
                      : "Clear today\u2019s queue and start a new streak."
                    : packsCount === 0
                      ? "Paste your notes and watch Stydra turn them into flashcards, a guide and a quiz."
                      : streak > 0
                        ? "Nothing due right now. Come back tomorrow \u2014 or get ahead with a new pack."
                        : "Nothing due. Study any pack today to light your streak."}
                </p>
                <div className="mt-6 flex flex-wrap gap-3">
                  {dueCount > 0 ? (
                    <>
                      <Link href="/review" className="btn-glow inline-flex items-center gap-2 rounded-full px-6 py-3 text-sm"
                        style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                        Start review <ArrowRight size={15} weight="bold" />
                      </Link>
                      <Link href="/upload" className="btn-ghost inline-flex items-center rounded-full px-5 py-3 text-sm font-medium"
                        style={{ border: `1px solid ${S.border}`, color: S.accent }}>
                        + New pack
                      </Link>
                    </>
                  ) : (
                    <>
                      <Link href="/upload" className="btn-glow inline-flex items-center gap-2 rounded-full px-6 py-3 text-sm"
                        style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                        {packsCount === 0 ? "Create your first pack" : "+ New pack"} <ArrowRight size={15} weight="bold" />
                      </Link>
                      {packsCount > 0 && (
                        <Link href="/dashboard" className="btn-ghost inline-flex items-center rounded-full px-5 py-3 text-sm font-medium"
                          style={{ border: `1px solid ${S.border}`, color: S.accent }}>
                          Browse packs
                        </Link>
                      )}
                    </>
                  )}
                </div>
              </div>
              <div className="hidden sm:flex justify-center">
                <ProgressRing progress={goalProgress} size={132} stroke={11}>
                  <p className="text-xl font-bold leading-tight" style={{ color: S.text }}>
                    {reviewedToday}<span className="text-sm" style={{ color: S.muted }}>/{dailyGoal}</span>
                  </p>
                  <p className="text-[10px] uppercase tracking-wide" style={{ color: S.muted }}>reviewed today</p>
                </ProgressRing>
              </div>
            </div>
          </div>

          {/* Continue studying */}
          {lastPack && (
            <Link href={`/pack/${lastPack.id}`}
              className="group flex items-center gap-4 rounded-2xl p-4 sm:p-5 transition-colors"
              style={{ background: S.surface, border: `1px solid ${S.border}` }}
              onMouseEnter={(e) => (e.currentTarget.style.borderColor = "var(--primary)")}
              onMouseLeave={(e) => (e.currentTarget.style.borderColor = "var(--border)")}>
              <div className="h-11 w-11 rounded-xl flex items-center justify-center shrink-0"
                style={{ background: TINT, border: `1px solid ${S.border}` }}>
                <Books size={20} weight="duotone" color="var(--primary)" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-[11px] font-medium uppercase tracking-wider" style={{ color: S.muted }}>Continue studying</p>
                <p className="text-sm sm:text-base font-semibold truncate" style={{ color: S.text }}>{lastPack.title}</p>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <span className="hidden sm:block text-xs" style={{ color: S.muted }}>{lastPack.cards} cards</span>
                <ArrowRight size={16} color="var(--primary)" className="transition-transform group-hover:translate-x-0.5" />
              </div>
            </Link>
          )}

          {/* Quick actions */}
          <div>
          <p className="text-xs font-medium uppercase tracking-[0.2em] mb-4 mt-1" style={{ color: S.muted }}>Quick actions</p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {quickActions.map((q) => {
              const Icon = q.icon;
              return (
                <Link key={q.href} href={q.href}
                  className="flex items-center gap-3 rounded-2xl p-4 transition-colors"
                  style={{ background: S.surface, border: `1px solid ${S.border}` }}
                  onMouseEnter={(e) => (e.currentTarget.style.borderColor = "var(--primary)")}
                  onMouseLeave={(e) => (e.currentTarget.style.borderColor = "var(--border)")}>
                  <div className="h-9 w-9 rounded-lg flex items-center justify-center shrink-0"
                    style={{ background: TINT }}>
                    <Icon size={17} weight="duotone" color="var(--primary)" />
                  </div>
                  <span className="text-sm font-medium" style={{ color: S.text }}>{q.label}</span>
                </Link>
              );
            })}
          </div>
          </div>

          {/* Contextual upgrade nudge — engaged free users only, dismissible */}
          <UpgradeNudge plan={plan} packsCount={packsCount} checkoutUrl={proCheckout} />

          </div>{/* end left column */}

          {/* Momentum rail */}
          <aside className="rounded-3xl p-6 flex flex-col gap-5" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
            <div>
              <p className="text-xs font-medium uppercase tracking-[0.2em] mb-3" style={{ color: S.muted }}>Momentum</p>
              <div className="flex items-baseline gap-2">
                <span className="font-display text-5xl font-bold leading-none" style={{ color: S.text, fontVariantNumeric: "tabular-nums" }}>
                  {streak}
                </span>
                <span className="text-sm font-medium" style={{ color: S.muted }}>
                  day streak {streak > 0 && <Flame size={14} weight="fill" color="var(--primary)" style={{ display: "inline", verticalAlign: "-2px" }} />}
                </span>
              </div>
              <p className="mt-1.5 text-xs" style={{ color: S.muted }}>
                {reviewedToday > 0 ? `${reviewedToday} card${reviewedToday !== 1 ? "s" : ""} reviewed today` : "Nothing reviewed yet today"}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              {[[packsCount, `pack${packsCount !== 1 ? "s" : ""} built`], [totalCards, `card${totalCards !== 1 ? "s" : ""} created`]].map(([n, label]) => (
                <div key={label as string} className="rounded-xl px-3.5 py-3" style={{ background: S.bg, border: `1px solid ${S.border}` }}>
                  <p className="font-display text-xl font-bold leading-tight" style={{ color: S.text, fontVariantNumeric: "tabular-nums" }}>{n}</p>
                  <p className="text-[11px] mt-0.5" style={{ color: S.muted }}>{label}</p>
                </div>
              ))}
            </div>

            <div className="pt-5" style={{ borderTop: `1px solid ${S.border}` }}>
              <p className="text-[11px] font-medium uppercase tracking-wider mb-3" style={{ color: S.muted }}>Study activity</p>
              <StudyHeatmap studiedDates={studiedDates} weeks={12} />
            </div>

            <div className="pt-5" style={{ borderTop: `1px solid ${S.border}` }}>
              <div className="flex items-center justify-between mb-2.5">
                <span className="text-sm font-semibold" style={{ color: S.text }}>{level.emoji} {level.name}</span>
                <span className="text-xs" style={{ color: S.muted, fontVariantNumeric: "tabular-nums" }}>{xp.toLocaleString()} XP</span>
              </div>
              <div className="h-1.5 rounded-full overflow-hidden" style={{ background: S.border }}>
                <div className="h-full rounded-full" style={{ width: `${lvlProgress}%`, background: S.primary, transition: "width 0.9s cubic-bezier(0.22,1,0.36,1)" }} />
              </div>
              <p className="mt-2 text-xs" style={{ color: S.muted }}>
                {nextLevel ? <>{toNext.toLocaleString()} XP to {nextLevel.emoji} {nextLevel.name}</> : "Max level reached"}
              </p>
            </div>
          </aside>
          </div>{/* end action zone grid */}

          {/* Toolkit */}
          <p className="text-xs font-medium uppercase tracking-[0.2em] mb-4" style={{ color: S.muted }}>Your toolkit</p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 mb-10">
            {TOOLKIT.map((item) => {
              const accessible = canAccess(item.access);
              const badge = item.access === "pro" ? "Pro" : item.access === "max" ? "Max" : null;
              const Icon = item.icon;
              const inner = (
                <>
                  <div className="h-10 w-10 rounded-xl flex items-center justify-center mb-3.5"
                    style={{ background: TINT, border: `1px solid ${S.border}` }}>
                    <Icon size={19} weight="duotone" color="var(--primary)" />
                  </div>
                  <h3 className="text-sm font-semibold" style={{ color: accessible ? S.text : S.muted }}>{item.title}</h3>
                  <p className="mt-1 text-xs leading-relaxed" style={{ color: S.muted }}>{item.desc}</p>
                </>
              );
              if (accessible) {
                if (item.href === "#ai-tutor") {
                  return (
                    <div key={item.href}
                      onClick={() => window.dispatchEvent(new CustomEvent("open-ai-tutor"))}
                      className="rounded-2xl p-5 transition-colors cursor-pointer"
                      style={{ background: S.surface, border: `1px solid ${S.border}` }}
                      onMouseEnter={(e) => (e.currentTarget.style.borderColor = "var(--primary)")}
                      onMouseLeave={(e) => (e.currentTarget.style.borderColor = "var(--border)")}>
                      {inner}
                    </div>
                  );
                }
                return (
                  <Link key={item.href} href={item.href}
                    className="rounded-2xl p-5 transition-colors"
                    style={{ background: S.surface, border: `1px solid ${S.border}` }}
                    onMouseEnter={(e) => (e.currentTarget.style.borderColor = "var(--primary)")}
                    onMouseLeave={(e) => (e.currentTarget.style.borderColor = "var(--border)")}>
                    {inner}
                  </Link>
                );
              }
              return (
                <div key={item.href} className="rounded-2xl p-5 relative" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
                  <div className="absolute top-3.5 right-3.5 flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium"
                    style={{ background: TINT, border: `1px solid ${TINT_BORDER}`, color: S.primary }}>
                    <Lock size={10} weight="bold" /> {badge}
                  </div>
                  <div style={{ opacity: 0.55 }}>{inner}</div>
                  <a href={badge === "Pro" ? proCheckout : badge === "Max" && plan === "pro" ? (portalUrl ?? MANAGE_SUBSCRIPTION) : maxCheckout}
                    target="_blank" rel="noopener noreferrer"
                    className="mt-3 inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[11px] transition"
                    style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                    {badge === "Max" && plan === "pro" ? "Switch to Max \u2014 prorated" : `Upgrade to ${badge}`} <ArrowRight size={11} weight="bold" />
                  </a>
                </div>
              );
            })}
          </div>

          {/* Plan banner */}
          {plan === "free" && (
            <div className="rounded-2xl p-5 flex items-center justify-between gap-4 flex-wrap"
              style={{ background: TINT, border: `1px solid ${TINT_BORDER}` }}>
              <div>
                <p className="font-semibold" style={{ color: S.text }}>You&rsquo;re on the Free plan</p>
                <p className="text-sm mt-0.5" style={{ color: S.muted }}>Unlock the AI tutor, deep dives, friends and audio recaps.</p>
              </div>
              <div className="flex gap-3 flex-wrap">
                <a href={proCheckout} target="_blank" rel="noopener noreferrer"
                  className="rounded-full px-4 py-2 text-sm transition"
                  style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                  Upgrade to Pro
                </a>
                <a href={maxCheckout} target="_blank" rel="noopener noreferrer"
                  className="btn-ghost rounded-full px-4 py-2 text-sm font-medium"
                  style={{ border: `1px solid ${S.border}`, color: S.accent }}>
                  Upgrade to Max
                </a>
              </div>
            </div>
          )}
          {plan === "pro" && (
            <p className="text-xs" style={{ color: S.muted }}>
              On Pro · want unlimited?{" "}
              <a href={portalUrl ?? MANAGE_SUBSCRIPTION} target="_blank" rel="noopener noreferrer" className="underline" style={{ color: S.accent }}>
                Switch to Max from your customer portal
              </a>{" "}
              — the unused part of your month is credited automatically.
            </p>
          )}
        </main>
      </div>
    );
  }

  // ── Marketing page ───────────────────────────────────────────────
  return (
    <div className="min-h-screen font-sans overflow-x-clip" style={{ background: S.bg, color: S.text }}>

      {/* Keyboard users can jump straight past the nav */}
      <a href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[70] rounded-full px-4 py-2 text-sm font-medium"
        style={{ background: S.primary, color: S.primaryDark }}>
        Skip to content
      </a>

      {/* Scroll progress bar */}
      {!reduced && (
        <motion.div
          className="fixed top-0 left-0 right-0 h-[2px] z-[60] origin-left"
          style={{ scaleX: scrollYProgress, background: S.primary }}
        />
      )}

      {/* Nav */}
      <nav className="sticky top-0 z-50"
        style={{
          backdropFilter: scrolled ? "blur(16px)" : "none",
          WebkitBackdropFilter: scrolled ? "blur(16px)" : "none",
          background: scrolled ? "color-mix(in srgb, var(--bg) 80%, transparent)" : "transparent",
          borderBottom: `1px solid ${scrolled ? S.border : "transparent"}`,
          transition: "background 0.3s ease, border-color 0.3s ease",
        }}>
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-2.5">
            <NavLogo size={32} />
            <span className="text-lg font-semibold tracking-tight font-display">Stydra</span>
          </div>
          <div className="hidden md:flex items-center gap-7 text-sm" style={{ color: S.muted }}>
            <a href="#how" className="transition hover:opacity-70" style={{ color: S.accent }}>How it works</a>
            <a href="#toolkit" className="transition hover:opacity-70" style={{ color: S.accent }}>Toolkit</a>
            <a href="#pricing" className="transition hover:opacity-70" style={{ color: S.accent }}>Pricing</a>
            <a href="#faq" className="transition hover:opacity-70" style={{ color: S.accent }}>FAQ</a>
          </div>
          <div className="flex items-center gap-3">
            <ThemePicker />
            <Link href="/auth" className="hidden sm:block text-sm font-medium transition" style={{ color: S.accent }}>Log in</Link>
            <Link href="/auth" className="btn-glow rounded-full px-5 py-2.5 text-sm"
              style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
              Get started
            </Link>
          </div>
        </div>
      </nav>

      {/* Hero */}
      <section id="main" className="relative z-10 mx-auto max-w-6xl px-6 pt-14 pb-16 sm:pt-24 sm:pb-20">
        {/* Layered atmosphere: dotted grid → aurora → radial key light */}
        <div className="pointer-events-none absolute inset-0 -z-10 bg-grid" aria-hidden
          style={{
            maskImage: "radial-gradient(720px 480px at 30% 20%, #000 30%, transparent 75%)",
            WebkitMaskImage: "radial-gradient(720px 480px at 30% 20%, #000 30%, transparent 75%)",
          }} />
        {!isMobile && (
          <>
            <div className="pointer-events-none absolute -z-10 rounded-full blur-3xl" aria-hidden
              style={{
                width: 520, height: 380, left: "-6%", top: "-12%",
                background: "color-mix(in srgb, var(--primary) 13%, transparent)",
                animation: "auroraDrift 26s ease-in-out infinite",
              }} />
            <div className="pointer-events-none absolute -z-10 rounded-full blur-3xl" aria-hidden
              style={{
                width: 460, height: 340, right: "-4%", top: "22%",
                background: "color-mix(in srgb, var(--accent) 7%, transparent)",
                animation: "auroraDrift 32s ease-in-out infinite reverse",
              }} />
          </>
        )}
        <div className="pointer-events-none absolute inset-0 -z-10" aria-hidden
          style={{ background: "radial-gradient(560px 420px at 18% 8%, color-mix(in srgb, var(--primary) 9%, transparent), transparent 70%)" }} />

        <div className="grid lg:grid-cols-12 gap-12 lg:gap-10 items-center">
          <motion.div className="lg:col-span-7" style={parallaxOn ? { y: heroTextY } : undefined}>
            <Reveal>
              <p className="text-xs font-medium uppercase tracking-[0.2em] mb-6" style={{ color: S.primary }}>
                The AI study workspace
              </p>
            </Reveal>

            <Reveal delay={70}>
              <h1 className="font-display text-[2.75rem] leading-[1.02] sm:text-6xl lg:text-[4.5rem] font-bold" style={{ color: S.text }}>
                Stop re-reading.
                <br />
                Start <span className="text-gradient">remembering.</span>
              </h1>
            </Reveal>

            <Reveal delay={150}>
              <p className="mt-6 text-base sm:text-lg leading-relaxed max-w-[36rem] text-pretty" style={{ color: S.muted }}>
                Paste your notes, a PDF or a YouTube lecture and watch flashcards, quizzes, a study guide
                and an audio recap build in seconds. Stydra explains what you get wrong and schedules your
                reviews — so it actually sticks for the exam.
              </p>
            </Reveal>

            <Reveal delay={230}>
              <div className="mt-8 flex flex-col sm:flex-row sm:items-center gap-4">
                <Link href="/auth"
                  className="btn-glow inline-flex items-center justify-center gap-2 rounded-full px-7 py-3.5 text-base"
                  style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                  Start free <ArrowRight size={17} weight="bold" />
                </Link>
                <a href="#how" className="btn-ghost inline-flex items-center justify-center gap-2 rounded-full px-7 py-3.5 text-base font-medium"
                  style={{ border: `1px solid ${S.border}`, color: S.accent }}>
                  See how it works
                </a>
              </div>
            </Reveal>

            <Reveal delay={300}>
              <p className="mt-5 text-xs" style={{ color: S.muted }}>
                Free plan · No card required · First pack in ~2 minutes
              </p>
            </Reveal>
          </motion.div>

          {/* App preview */}
          <Reveal delay={180} className="lg:col-span-5">
            <motion.div className="relative" style={parallaxOn ? { y: previewY } : undefined}>
              <AppPreview />
              {!isMobile && (
                <>
                  <div className="absolute -top-4 -right-3 flex items-center gap-2 rounded-full px-3.5 py-2 shadow-xl"
                    style={{ background: S.surface, border: `1px solid ${S.border}`, animation: "popIn 0.5s ease 1s both" }}>
                    <Timer size={14} color="var(--primary)" />
                    <p className="text-xs font-medium" style={{ color: S.text }}>~8s to generate</p>
                  </div>
                  <div className="absolute -bottom-4 -left-3 flex items-center gap-2 rounded-full px-3.5 py-2 shadow-xl"
                    style={{ background: S.surface, border: `1px solid ${S.border}`, animation: "popIn 0.5s ease 1.3s both" }}>
                    <Flame size={14} weight="fill" color="var(--primary)" />
                    <p className="text-xs font-medium" style={{ color: S.text }}>12-day streak kept</p>
                  </div>
                </>
              )}
            </motion.div>
          </Reveal>
        </div>
      </section>

      {/* Subject ticker */}
      <section className="relative z-10 py-7 border-y" style={{ borderColor: S.border }}>
        <div className="marquee-mask overflow-hidden">
          <div className="flex w-max items-center gap-8" style={{ animation: "marqueeX 60s linear infinite" }}>
            {[...SUBJECTS, ...SUBJECTS].map((s, i) => (
              <span key={i} className="flex items-center gap-8 shrink-0 text-sm whitespace-nowrap" style={{ color: S.muted }}>
                {s}
                <span className="h-1 w-1 rounded-full" style={{ background: S.border }} />
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* How it works — editorial rows */}
      {/* Scroll-scrubbed product story (desktop). The static rows below are
          the mobile / reduced-motion fallback. */}
      {!reduced && (
        <div id="how" className="hidden lg:block relative z-10">
          <ScrollStory />
        </div>
      )}

      <section id={reduced ? "how" : "how-mobile"}
        className={`relative z-10 mx-auto max-w-6xl px-6 py-20 sm:py-28 scroll-mt-20 ${reduced ? "" : "lg:hidden"}`}>
        <div className="grid lg:grid-cols-12 gap-10 lg:gap-16">
          <div className="lg:col-span-4">
            <Reveal>
              <p className="text-xs font-medium uppercase tracking-[0.2em] mb-4" style={{ color: S.primary }}>How it works</p>
              <h2 className="font-display text-3xl sm:text-4xl font-bold leading-tight" style={{ color: S.text }}>
                From paste to exam-ready in three steps.
              </h2>
              <p className="mt-4 text-sm sm:text-base leading-relaxed" style={{ color: S.muted }}>
                No deck-building, no setup, no learning curve. The system does the planning — you just show up and review.
              </p>
            </Reveal>
          </div>
          <div className="lg:col-span-8">
            {[
              { n: "01", icon: ClipboardText, title: "Paste anything", desc: "Lecture notes, textbook pages, a PDF, a YouTube lecture link. Stydra reads it all." },
              { n: "02", icon: Lightning, title: "Your pack builds itself", desc: "A step-by-step study guide, key concepts and 20 flashcards — generated in about eight seconds." },
              { n: "03", icon: CalendarCheck, title: "Review on schedule", desc: "Spaced repetition resurfaces each card right before you'd forget it. Daily review tells you exactly what's due." },
            ].map((s, i) => {
              const Icon = s.icon;
              return (
                <Reveal key={s.n} delay={i * 100}>
                  <div className="flex gap-6 sm:gap-10 py-8 items-start" style={{ borderTop: i === 0 ? "none" : `1px solid ${S.border}` }}>
                    <span className="font-display text-4xl sm:text-5xl font-bold shrink-0 leading-none" style={{ color: S.border }}>{s.n}</span>
                    <div className="flex-1 pt-1">
                      <div className="flex items-center gap-2.5 mb-2">
                        <Icon size={18} weight="duotone" color="var(--primary)" />
                        <h3 className="text-lg sm:text-xl font-semibold" style={{ color: S.text }}>{s.title}</h3>
                      </div>
                      <p className="text-sm sm:text-base leading-relaxed max-w-lg" style={{ color: S.muted }}>{s.desc}</p>
                    </div>
                  </div>
                </Reveal>
              );
            })}
          </div>
        </div>
      </section>

      {/* Toolkit — bento grid */}
      <section id="toolkit" className="relative z-10 mx-auto max-w-6xl px-6 py-20 sm:py-28 scroll-mt-20">
        <Reveal>
          <div className="max-w-2xl mb-12">
            <p className="text-xs font-medium uppercase tracking-[0.2em] mb-4" style={{ color: S.primary }}>The toolkit</p>
            <h2 className="font-display text-3xl sm:text-5xl font-bold leading-tight" style={{ color: S.text }}>
              Six tools. One system.<br />Built to make things stick.
            </h2>
          </div>
        </Reveal>

        <div className="grid gap-4 md:grid-cols-3">
          {/* Large tile: daily review */}
          <Reveal className="md:col-span-2">
            <div className="rounded-2xl p-7 h-full flex flex-col sm:flex-row gap-7 items-start sm:items-center"
              style={{ background: S.surface, border: `1px solid ${S.border}` }}>
              <div className="flex-1">
                <div className="flex items-center gap-2.5 mb-3">
                  <Target size={20} weight="duotone" color="var(--primary)" />
                  <h3 className="text-lg font-semibold" style={{ color: S.text }}>Daily review that plans itself</h3>
                </div>
                <p className="text-sm leading-relaxed max-w-sm" style={{ color: S.muted }}>
                  Every card you rate is rescheduled with spaced repetition. Open the app and it tells you exactly
                  which cards are due today — across every subject at once.
                </p>
              </div>
              {/* mini mock */}
              <div className="rounded-xl p-4 w-full sm:w-56 shrink-0" style={{ background: S.bg, border: `1px solid ${S.border}` }}>
                <p className="text-[11px] font-medium uppercase tracking-wider mb-3" style={{ color: S.muted }}>Due today</p>
                {[["Orgo Ch. 4", 8], ["Microecon", 5], ["Spanish vocab", 3]].map(([t, n]) => (
                  <div key={t as string} className="flex items-center justify-between py-2" style={{ borderTop: `1px solid ${S.border}` }}>
                    <span className="text-xs" style={{ color: S.text }}>{t}</span>
                    <span className="text-[11px] font-mono px-1.5 py-0.5 rounded" style={{ background: TINT, color: S.primary }}>{n}</span>
                  </div>
                ))}
                <div className="mt-3 rounded-lg py-2 text-center text-xs font-semibold" style={{ background: S.primary, color: S.primaryDark }}>
                  Review 16 cards
                </div>
              </div>
            </div>
          </Reveal>

          {/* Tall tile: AI tutor */}
          <Reveal delay={80} className="md:row-span-2">
            <div className="rounded-2xl p-7 h-full flex flex-col" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
              <div className="flex items-center gap-2.5 mb-3">
                <ChatCircleDots size={20} weight="duotone" color="var(--primary)" />
                <h3 className="text-lg font-semibold" style={{ color: S.text }}>A tutor that knows your notes</h3>
              </div>
              <p className="text-sm leading-relaxed mb-6" style={{ color: S.muted }}>
                Not a generic chatbot — it reads your packs and quizzes you back instead of just handing over answers.
              </p>
              <div className="mt-auto space-y-3">
                <div className="rounded-xl rounded-br-sm p-3 ml-6" style={{ background: TINT, border: `1px solid ${S.border}` }}>
                  <p className="text-xs leading-relaxed" style={{ color: S.text }}>Why does SN2 prefer primary carbons?</p>
                </div>
                <div className="rounded-xl rounded-bl-sm p-3 mr-6" style={{ background: S.bg, border: `1px solid ${S.border}` }}>
                  <p className="text-xs leading-relaxed" style={{ color: S.muted }}>
                    Think about what blocks the backside attack… what did your Ch. 4 notes say about steric hindrance?
                  </p>
                </div>
                <div className="rounded-xl rounded-br-sm p-3 ml-6" style={{ background: TINT, border: `1px solid ${S.border}` }}>
                  <p className="text-xs leading-relaxed" style={{ color: S.text }}>Bulky groups get in the way — so primary is open!</p>
                </div>
              </div>
            </div>
          </Reveal>

          {/* Quiz tile */}
          <Reveal delay={120}>
            <div className="rounded-2xl p-7 h-full flex flex-col" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
              <div className="flex items-center gap-2.5 mb-3">
                <Brain size={20} weight="duotone" color="var(--primary)" />
                <h3 className="text-base font-semibold" style={{ color: S.text }}>Quizzes that explain</h3>
              </div>
              <p className="text-sm leading-relaxed" style={{ color: S.muted }}>
                Miss a question and the why is explained instantly — pulled from your own notes, not a generic answer.
              </p>
              <div className="mt-5 space-y-2">
                <div className="rounded-lg px-3 py-2 text-xs flex items-center justify-between"
                  style={{ background: "color-mix(in srgb, #EF4444 10%, var(--bg))", border: "1px solid color-mix(in srgb, #EF4444 30%, transparent)", color: S.text }}>
                  <span>B&#41; Mitochondria stores DNA</span>
                  <span style={{ color: "color-mix(in srgb, #EF4444 75%, var(--text))" }}>✕</span>
                </div>
                <div className="rounded-lg px-3 py-2 text-xs leading-relaxed"
                  style={{ background: TINT, border: `1px solid ${S.border}`, color: S.muted }}>
                  <span style={{ color: S.primary, fontWeight: 600 }}>Why:</span> your notes say the nucleus stores DNA — mitochondria make ATP.
                </div>
              </div>
            </div>
          </Reveal>

          {/* Photo solver tile */}
          <Reveal delay={160}>
            <div className="rounded-2xl p-7 h-full flex flex-col" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
              <div className="flex items-center gap-2.5 mb-3">
                <Camera size={20} weight="duotone" color="var(--primary)" />
                <h3 className="text-base font-semibold" style={{ color: S.text }}>Hint-first photo solver</h3>
              </div>
              <p className="text-sm leading-relaxed" style={{ color: S.muted }}>
                Snap a problem and get a nudge before the answer — so you learn the method, not just the result.
              </p>
              <div className="mt-5 rounded-lg p-3" style={{ background: S.bg, border: `1px dashed ${S.border}` }}>
                <p className="font-mono text-xs" style={{ color: S.text }}>∫ 2x · eˣ² dx = ?</p>
                <div className="mt-2.5 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium"
                  style={{ background: TINT, border: `1px solid ${TINT_BORDER}`, color: S.primary }}>
                  💡 Hint: what&rsquo;s the derivative of x²?
                </div>
              </div>
            </div>
          </Reveal>

          {/* Audio recap tile */}
          <Reveal delay={200}>
            <div className="rounded-2xl p-7 h-full flex flex-col" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
              <div className="flex items-center gap-2.5 mb-3">
                <Headphones size={20} weight="duotone" color="var(--primary)" />
                <h3 className="text-base font-semibold" style={{ color: S.text }}>Audio recaps</h3>
              </div>
              <p className="text-sm leading-relaxed" style={{ color: S.muted }}>
                Any pack becomes a 2-minute spoken recap. Review on the walk to class with your hands in your pockets.
              </p>
              <div className="mt-5 rounded-lg px-3.5 py-3 flex items-center gap-3" style={{ background: S.bg, border: `1px solid ${S.border}` }}>
                <div className="h-7 w-7 rounded-full flex items-center justify-center shrink-0 text-[10px]"
                  style={{ background: S.primary, color: S.primaryDark }}>▶</div>
                <div className="flex items-center gap-[3px] flex-1 h-6" aria-hidden>
                  {[0.5, 0.9, 0.6, 1, 0.7, 0.45, 0.85, 0.6, 0.95, 0.5, 0.75, 0.4, 0.9, 0.65, 0.8].map((h, i) => (
                    <span key={i} className="w-[3px] rounded-full"
                      style={{
                        height: `${h * 100}%`, background: S.primary, opacity: 0.75, transformOrigin: "center",
                        animation: `waveBar ${1.1 + (i % 5) * 0.18}s ease-in-out ${i * 0.09}s infinite`,
                      }} />
                  ))}
                </div>
                <span className="text-[11px] font-mono shrink-0" style={{ color: S.muted }}>2:04</span>
              </div>
            </div>
          </Reveal>

          {/* Weak spots tile */}
          <Reveal delay={240} className="md:col-span-2">
            <div className="rounded-2xl p-7 h-full flex flex-col sm:flex-row gap-7 items-start sm:items-center"
              style={{ background: S.surface, border: `1px solid ${S.border}` }}>
              <div className="flex-1">
                <div className="flex items-center gap-2.5 mb-3">
                  <Flame size={20} weight="duotone" color="var(--primary)" />
                  <h3 className="text-lg font-semibold" style={{ color: S.text }}>Streaks, XP and weak-spot drilling</h3>
                </div>
                <p className="text-sm leading-relaxed max-w-md" style={{ color: S.muted }}>
                  Every card you miss lands in your mistake journal so you drill exactly what trips you up.
                  Streaks and a friend leaderboard keep you showing up daily.
                </p>
              </div>
              <div className="flex gap-2 shrink-0">
                {["M", "T", "W", "T", "F"].map((d, i) => (
                  <div key={i} className="h-9 w-9 rounded-full flex items-center justify-center text-xs font-semibold"
                    style={i < 4
                      ? { background: S.primary, color: S.primaryDark }
                      : { background: S.bg, color: S.muted, border: `1px solid ${S.border}` }}>
                    {d}
                  </div>
                ))}
              </div>
            </div>
          </Reveal>
        </div>
      </section>

      {/* Generates vs teaches */}
      <section className="relative z-10 mx-auto max-w-6xl px-6 py-20 sm:py-28">
        <div className="grid lg:grid-cols-12 gap-10 lg:gap-16">
          <div className="lg:col-span-4">
            <Reveal>
              <p className="text-xs font-medium uppercase tracking-[0.2em] mb-4" style={{ color: S.primary }}>The difference</p>
              <h2 className="font-display text-3xl sm:text-4xl font-bold leading-tight" style={{ color: S.text }}>
                Other apps generate. Stydra teaches.
              </h2>
              <p className="mt-4 text-sm sm:text-base leading-relaxed" style={{ color: S.muted }}>
                Dumping flashcards on you is the easy part. The hard part is making sure you remember them on exam day —
                that&rsquo;s what the rest of the system is for.
              </p>
            </Reveal>
          </div>
          <div className="lg:col-span-8">
            {[
              {
                icon: ListChecks,
                title: "Explains every wrong answer",
                body: "Miss a quiz question and Stydra explains why — pulling from your own notes. You leave understanding it, not just knowing you were wrong.",
                them: "Most apps mark you wrong and move on.",
              },
              {
                icon: Target,
                title: "Remembers what you struggle with",
                body: "Hard-rated cards are tracked and resurfaced. Overdue reviews appear automatically. You always know exactly what needs work.",
                them: "Most apps show you the same deck every session.",
              },
              {
                icon: CalendarCheck,
                title: "Plans your exam prep",
                body: "Set your exam date and get a day-by-day schedule built around your actual progress and weak spots.",
                them: "Most apps generate content and leave the planning to you.",
              },
            ].map((row, i) => {
              const Icon = row.icon;
              return (
                <Reveal key={row.title} delay={i * 100}>
                  <div className="py-7" style={{ borderTop: i === 0 ? "none" : `1px solid ${S.border}` }}>
                    <div className="flex items-start gap-4">
                      <div className="h-10 w-10 rounded-xl flex items-center justify-center shrink-0"
                        style={{ background: TINT, border: `1px solid ${S.border}` }}>
                        <Icon size={20} weight="duotone" color="var(--primary)" />
                      </div>
                      <div className="flex-1">
                        <h3 className="font-semibold text-base sm:text-lg mb-1.5" style={{ color: S.text }}>{row.title}</h3>
                        <p className="text-sm leading-relaxed max-w-xl" style={{ color: S.muted }}>{row.body}</p>
                        <p className="mt-2.5 text-xs flex items-center gap-1.5" style={{ color: S.muted, opacity: 0.7 }}>
                          <Minus size={12} /> {row.them}
                        </p>
                      </div>
                    </div>
                  </div>
                </Reveal>
              );
            })}
          </div>
        </div>
      </section>

      {/* Comparison */}
      <section className="relative z-10 mx-auto max-w-5xl px-6 py-20 sm:py-28">
        <Reveal>
          <div className="max-w-2xl mb-10">
            <p className="text-xs font-medium uppercase tracking-[0.2em] mb-4" style={{ color: S.primary }}>Side by side</p>
            <h2 className="font-display text-3xl sm:text-4xl font-bold leading-tight" style={{ color: S.text }}>
              The features that move your grade.
            </h2>
          </div>
        </Reveal>
        <Reveal delay={100}><ComparisonTable /></Reveal>
      </section>

      {/* Testimonials */}
      <section className="relative z-10 mx-auto max-w-6xl px-6 py-20 sm:py-28">
        <Reveal>
          <div className="max-w-2xl mb-12">
            <p className="text-xs font-medium uppercase tracking-[0.2em] mb-4" style={{ color: S.primary }}>From students</p>
            <h2 className="font-display text-3xl sm:text-4xl font-bold leading-tight" style={{ color: S.text }}>
              The old way of studying is over.
            </h2>
          </div>
        </Reveal>
        {/* Featured quote + supporting three — hierarchy instead of a flat grid */}
        <Reveal>
          <figure className="relative rounded-2xl p-8 sm:p-12 mb-4 overflow-hidden"
            style={{ background: S.surface, border: `1px solid ${S.border}` }}>
            <div className="pointer-events-none absolute inset-0" aria-hidden
              style={{ background: "radial-gradient(480px 260px at 6% 0%, color-mix(in srgb, var(--primary) 9%, transparent), transparent 70%)" }} />
            <span className="pointer-events-none absolute -top-7 left-6 font-display font-bold select-none" aria-hidden
              style={{ fontSize: "9rem", lineHeight: 1, color: "color-mix(in srgb, var(--primary) 14%, transparent)" }}>&ldquo;</span>
            <blockquote className="relative font-display text-xl sm:text-3xl font-medium leading-snug max-w-3xl text-balance" style={{ color: S.text }}>
              {testimonials[0].quote}
            </blockquote>
            <figcaption className="relative mt-7 flex items-center gap-3">
              <div className="h-10 w-10 rounded-full flex items-center justify-center text-sm font-bold shrink-0"
                style={{ background: TINT, border: `1px solid ${TINT_BORDER}`, color: S.primary }}>
                {testimonials[0].name.charAt(0)}
              </div>
              <div>
                <p className="text-sm font-semibold" style={{ color: S.text }}>{testimonials[0].name}</p>
                <p className="text-xs" style={{ color: S.muted }}>{testimonials[0].role}</p>
              </div>
            </figcaption>
          </figure>
        </Reveal>
        <div className="grid gap-4 sm:grid-cols-3">
          {testimonials.slice(1).map((t, i) => (
            <Reveal key={t.name} delay={80 + i * 70}>
              <figure className="rounded-2xl p-7 h-full flex flex-col" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
                <blockquote className="text-sm leading-relaxed flex-1" style={{ color: S.text }}>
                  &ldquo;{t.quote}&rdquo;
                </blockquote>
                <figcaption className="mt-6 flex items-center gap-3">
                  <div className="h-9 w-9 rounded-full flex items-center justify-center text-sm font-bold shrink-0"
                    style={{ background: TINT, border: `1px solid ${TINT_BORDER}`, color: S.primary }}>
                    {t.name.charAt(0)}
                  </div>
                  <div>
                    <p className="text-sm font-semibold" style={{ color: S.text }}>{t.name}</p>
                    <p className="text-xs" style={{ color: S.muted }}>{t.role}</p>
                  </div>
                </figcaption>
              </figure>
            </Reveal>
          ))}
        </div>
      </section>

      {/* Pricing */}
      <section id="pricing" className="relative z-10 mx-auto max-w-6xl px-6 py-20 sm:py-28 scroll-mt-20">
        <Reveal>
          <div className="text-center mb-4">
            <p className="text-xs font-medium uppercase tracking-[0.2em] mb-4" style={{ color: S.primary }}>Pricing</p>
            <h2 className="font-display text-3xl sm:text-5xl font-bold text-balance" style={{ color: S.text }}>Start free. Upgrade when it earns it.</h2>
          </div>
        </Reveal>

        <div className="mt-10 grid gap-5 sm:grid-cols-3 items-stretch">
          {plans.map((p, i) => (
            <Reveal key={p.name} delay={i * 90} className="h-full">
              <div className="rounded-2xl p-7 flex flex-col h-full relative"
                style={{
                  background: S.surface,
                  border: `1px solid ${p.highlight ? "var(--primary)" : S.border}`,
                  boxShadow: p.highlight ? "0 0 56px -18px color-mix(in srgb, var(--primary) 45%, transparent)" : undefined,
                }}>
                {p.highlight && (
                  <div className="absolute -top-3 left-1/2 -translate-x-1/2 rounded-full px-3 py-1 text-xs"
                    style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>Most popular</div>
                )}
                {/* Fixed-height header block so feature lists start at the same Y across cards */}
                <div className="sm:min-h-[9.5rem]">
                  <div className="flex items-baseline justify-between">
                    <h3 className="text-base font-semibold" style={{ color: S.text }}>{p.name}</h3>
                    {p.trial && (
                      <span className="text-[11px] font-medium whitespace-nowrap" style={{ color: S.primary }}>{p.trial}</span>
                    )}
                  </div>
                  <div className="mt-3 flex items-end gap-1.5">
                    <span className="font-display text-4xl font-bold" style={{ color: p.highlight ? S.primary : S.text }}>{p.price}</span>
                    <span className="text-sm mb-1 whitespace-nowrap" style={{ color: S.muted }}>
                      {p.name === "Free" ? "forever" : "/ month"}
                    </span>
                  </div>
                  <p className="mt-2 text-sm leading-relaxed" style={{ color: S.muted }}>{p.desc}</p>
                </div>
                <ul className="mt-6 space-y-2.5 flex-1">
                  {p.features.map((f) => (
                    <li key={f} className="flex items-start gap-2.5 text-sm" style={{ color: S.accent }}>
                      <Check size={15} weight="bold" color="var(--primary)" className="mt-0.5 shrink-0" /> {f}
                    </li>
                  ))}
                </ul>
                <Link href={p.href}
                  className={`mt-7 rounded-full px-6 py-3 text-sm text-center block ${p.highlight ? "btn-glow transition" : "btn-ghost font-medium"}`}
                  style={p.highlight ? { background: S.primary, color: S.primaryDark, fontWeight: 600 } : { border: `1px solid ${S.border}`, color: S.accent }}>
                  {p.cta}
                </Link>
              </div>
            </Reveal>
          ))}
        </div>

        {/* Risk reversal */}
        <Reveal delay={120}>
          <div className="mt-6 rounded-2xl px-6 py-5 flex flex-col sm:flex-row items-center gap-4 text-center sm:text-left"
            style={{ border: `1px solid ${S.border}` }}>
            <ShieldCheck size={26} weight="duotone" color="var(--primary)" className="shrink-0" />
            <p className="text-sm leading-relaxed flex-1" style={{ color: S.muted }}>
              <span style={{ color: S.text, fontWeight: 600 }}>Try it risk-free.</span>{" "}
              Paid plans start with a free trial and you won&rsquo;t be charged until it ends. Cancel in one
              click — no emails, no &ldquo;are you sure&rdquo; loops. No card needed for the Free plan.
            </p>
          </div>
        </Reveal>
      </section>

      {/* FAQ — answers visible up front, no accordion to dig through */}
      <section id="faq" className="relative z-10 mx-auto max-w-5xl px-6 py-20 sm:py-28 scroll-mt-20">
        <div className="grid lg:grid-cols-12 gap-10 lg:gap-16">
          <div className="lg:col-span-4">
            <Reveal>
              <p className="text-xs font-medium uppercase tracking-[0.2em] mb-4" style={{ color: S.primary }}>FAQ</p>
              <h2 className="font-display text-3xl sm:text-4xl font-bold" style={{ color: S.text }}>Before you ask.</h2>
              <p className="mt-4 text-sm leading-relaxed" style={{ color: S.muted }}>
                Something else on your mind?{" "}
                <Link href="/feedback" className="underline underline-offset-2 transition hover:opacity-70" style={{ color: S.accent }}>
                  Ask us directly
                </Link>{" "}
                — we read everything.
              </p>
            </Reveal>
          </div>
          <div className="lg:col-span-8 grid gap-x-10 sm:grid-cols-2">
            {faqs.map((f, i) => (
              <Reveal key={f.q} delay={i * 60}>
                <div className="py-6" style={{ borderTop: `1px solid ${S.border}` }}>
                  <h3 className="text-sm sm:text-base font-semibold mb-2" style={{ color: S.text }}>{f.q}</h3>
                  <p className="text-sm leading-relaxed" style={{ color: S.muted }}>{f.a}</p>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* Final CTA */}
      <section className="relative z-10 mx-auto max-w-6xl px-6 pb-24 pt-8">
        <Reveal>
          <div className="rounded-3xl px-8 py-16 sm:px-16 sm:py-20 text-center relative overflow-hidden grain"
            style={{ background: S.surface, border: `1px solid ${S.border}` }}>
            <div className="absolute inset-0 pointer-events-none bg-grid" aria-hidden
              style={{
                maskImage: "radial-gradient(600px 340px at 50% 0%, #000 20%, transparent 75%)",
                WebkitMaskImage: "radial-gradient(600px 340px at 50% 0%, #000 20%, transparent 75%)",
              }} />
            <div className="absolute inset-0 pointer-events-none" aria-hidden
              style={{ background: "radial-gradient(480px 280px at 50% 0%, color-mix(in srgb, var(--primary) 12%, transparent), transparent 70%)" }} />
            <div className="relative">
              <h2 className="font-display text-3xl sm:text-5xl font-bold leading-tight" style={{ color: S.text }}>
                Make this your last<br />
                <span className="text-gradient">cram week ever.</span>
              </h2>
              <p className="mx-auto mt-5 max-w-md text-sm sm:text-base leading-relaxed" style={{ color: S.muted }}>
                Paste your notes and see your first pack in about two minutes. Free, no card.
              </p>
              <div className="mt-9">
                <Link href="/auth" className="btn-glow inline-flex items-center gap-2 rounded-full px-9 py-4 text-base"
                  style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                  Start studying smarter <ArrowRight size={17} weight="bold" />
                </Link>
              </div>
            </div>
          </div>
        </Reveal>
      </section>

      {/* Footer */}
      <footer className="relative z-10" style={{ borderTop: `1px solid ${S.border}` }}>
        <div className="mx-auto max-w-6xl px-6 py-14">
          <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-4">
            <div className="lg:col-span-2">
              <div className="flex items-center gap-2.5 mb-3">
                <NavLogo size={28} />
                <span className="text-base font-semibold tracking-tight font-display">Stydra</span>
              </div>
              <p className="text-sm max-w-xs leading-relaxed" style={{ color: S.muted }}>
                The AI study workspace that turns your notes into a system — and makes it stick.
              </p>
            </div>
            <div>
              <p className="text-xs font-medium uppercase tracking-wider mb-4" style={{ color: S.muted }}>Product</p>
              <div className="space-y-2.5 text-sm">
                <a href="#how" className="block transition hover:opacity-70" style={{ color: S.accent }}>How it works</a>
                <a href="#toolkit" className="block transition hover:opacity-70" style={{ color: S.accent }}>Toolkit</a>
                <a href="#pricing" className="block transition hover:opacity-70" style={{ color: S.accent }}>Pricing</a>
                <a href="#faq" className="block transition hover:opacity-70" style={{ color: S.accent }}>FAQ</a>
                <Link href="/feedback" className="block transition hover:opacity-70" style={{ color: S.accent }}>Feedback</Link>
              </div>
            </div>
            <div>
              <p className="text-xs font-medium uppercase tracking-wider mb-4" style={{ color: S.muted }}>Account &amp; legal</p>
              <div className="space-y-2.5 text-sm">
                <Link href="/auth" className="block transition hover:opacity-70" style={{ color: S.accent }}>Log in</Link>
                <Link href="/auth" className="block transition hover:opacity-70" style={{ color: S.accent }}>Get started</Link>
                <Link href="/privacy" className="block transition hover:opacity-70" style={{ color: S.accent }}>Privacy</Link>
                <Link href="/terms" className="block transition hover:opacity-70" style={{ color: S.accent }}>Terms</Link>
              </div>
            </div>
          </div>
          <div className="mt-12 pt-6 flex items-center justify-between flex-wrap gap-3" style={{ borderTop: `1px solid ${S.border}` }}>
            <p className="text-xs" style={{ color: S.muted }}>© 2026 Stydra. All rights reserved.</p>
            <p className="text-xs" style={{ color: S.muted }}>Built for students who want to actually remember.</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
