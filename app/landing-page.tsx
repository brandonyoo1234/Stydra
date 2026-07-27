"use client";

import { loadSupabase } from "@/lib/supabase-lazy";
import Link from "next/link";
import { useEffect, useState, useRef } from "react";
import { AnimatePresence, MotionConfig, motion, useScroll, useTransform, useReducedMotion } from "motion/react";
import { S } from "@/lib/theme-tokens";
import { ThemePicker } from "@/components/ThemePicker";
import LanguageSelector from "@/components/LanguageSelector";
import { useI18n } from "@/app/language-provider";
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
import { useIsMobile } from "@/lib/use-is-mobile";
import { readProfile } from "@/lib/profile";
import { fetchAllRows } from "@/lib/paged";
import { storedCardCount } from "@/lib/pack-shape";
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



// Tinted fills derived from the active theme — keeps every theme coherent
const TINT = "color-mix(in srgb, var(--primary) 10%, transparent)";
const TINT_BORDER = "color-mix(in srgb, var(--primary) 35%, transparent)";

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
  const isMobile = useIsMobile();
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
  const { t } = useI18n();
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
    { q: t("landing.preview.c1q"), a: t("landing.preview.c1a") },
    { q: t("landing.preview.c2q"), a: t("landing.preview.c2a") },
    { q: t("landing.preview.c3q"), a: t("landing.preview.c3a") },
    { q: t("landing.preview.c4q"), a: t("landing.preview.c4a") },
  ];

  const steps = [
    { step: "01", title: t("landing.preview.step1"), w: "90%" },
    { step: "02", title: t("landing.preview.step2"), w: "75%" },
    { step: "03", title: t("landing.preview.step3"), w: "85%" },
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

  const statusLabel = phase <= 0 ? t("landing.preview.ready") : phase === 1 ? t("landing.preview.readingNotes") : t("landing.preview.packGenerated");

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
        <span className="text-xs font-medium" style={{ color: S.muted }}>{t("landing.preview.newPack")}</span>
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
              <p className="text-[11px] font-medium uppercase tracking-wider mb-2" style={{ color: S.muted }}>{t("landing.preview.yourNotes")}</p>
              <AnimatePresence mode="wait" initial={false}>
                <motion.p key={phase === 0 ? "raw" : "processing"} className="text-xs leading-relaxed"
                  style={{ color: phase === 1 ? S.muted : S.text }}
                  initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }}>
                  {phase === 0 ? t("landing.preview.notesSample") : t("landing.preview.notesProcessed")}
                </motion.p>
              </AnimatePresence>
            </div>
          </motion.div>
        ) : phase === 2 ? (
          /* Phase 2: study guide steps */
          <motion.div key="guide" className="absolute inset-x-0 px-5 pt-4" {...phaseAnim}>
            <div className="flex items-center gap-2 mb-3">
              <ListChecks size={14} color="var(--primary)" />
              <p className="text-[11px] font-medium uppercase tracking-wider" style={{ color: S.primary }}>{t("landing.preview.studyGuide")}</p>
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
              <p className="text-[11px] font-medium uppercase tracking-wider" style={{ color: S.primary }}>{t("landing.preview.flashcards")} · {cardCount}/4</p>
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
                <p className="text-xs" style={{ color: S.accent }}>{t("landing.preview.packSaved")}</p>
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
  const { t } = useI18n();
  const rows: [string, boolean, boolean, boolean, boolean][] = [
    [t("landing.comparison.r1"), true, false, false, false],
    [t("landing.comparison.r2"), true, false, false, false],
    [t("landing.comparison.r3"), true, false, false, false],
    [t("landing.comparison.r4"), true, false, true, false],
    [t("landing.comparison.r5"), true, false, false, false],
    [t("landing.comparison.r6"), true, true, false, false],
    [t("landing.comparison.r7"), true, false, false, true],
    [t("landing.comparison.r8"), true, false, false, false],
    [t("landing.comparison.r9"), true, false, false, false],
    [t("landing.comparison.r10"), true, true, true, true],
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
              <th className="text-left px-4 py-4 text-xs font-medium uppercase tracking-wider" style={{ color: S.muted }}>{t("landing.comparison.capability")}</th>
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
      <p className="mt-3 text-xs" style={{ color: S.muted }}>{t("landing.comparison.note")}</p>
    </div>
  );
}

type TFn = (key: string, vars?: Record<string, string | number>) => string;

const buildPlans = (t: TFn) => [
  {
    name: t("landing.pricing.freeName"), price: "$0", period: t("landing.pricing.forever"), desc: t("landing.pricing.freeDesc"), href: "/auth",
    features: [t("landing.pricing.freeF1"), t("landing.pricing.freeF2"), t("landing.pricing.freeF3"), t("landing.pricing.freeF4"), t("landing.pricing.freeF5")],
    cta: t("landing.pricing.freeCta"), highlight: false, trial: null as string | null,
  },
  {
    // Signup first — upgrades happen in-app so the purchase is tied to the
    // account and the webhook can set the plan automatically.
    name: t("landing.pricing.proName"), price: "$7.99", period: t("landing.pricing.perMonth"), desc: t("landing.pricing.proDesc"), href: "/auth",
    features: [t("landing.pricing.proF1"), t("landing.pricing.proF2"), t("landing.pricing.proF3"), t("landing.pricing.proF4"), t("landing.pricing.proF5"), t("landing.pricing.proF6"), t("landing.pricing.proF7")],
    cta: t("landing.pricing.proCta"), highlight: true, trial: t("landing.pricing.proTrial") as string | null,
  },
  {
    name: t("landing.pricing.maxName"), price: "$24.99", period: t("landing.pricing.perMonth"), desc: t("landing.pricing.maxDesc"), href: "/auth",
    features: [t("landing.pricing.maxF1"), t("landing.pricing.maxF2"), t("landing.pricing.maxF3"), t("landing.pricing.maxF4"), t("landing.pricing.maxF5"), t("landing.pricing.maxF6"), t("landing.pricing.maxF7")],
    cta: t("landing.pricing.maxCta"), highlight: false, trial: t("landing.pricing.maxTrial") as string | null,
  },
];

const buildFaqs = (t: TFn) => [
  { q: t("landing.faq.q1"), a: t("landing.faq.a1") },
  { q: t("landing.faq.q2"), a: t("landing.faq.a2") },
  { q: t("landing.faq.q3"), a: t("landing.faq.a3") },
  { q: t("landing.faq.q4"), a: t("landing.faq.a4") },
  { q: t("landing.faq.q5"), a: t("landing.faq.a5") },
];

const SUBJECTS = ["Biology", "Calculus", "Organic Chemistry", "World History", "Spanish", "Physics", "Psychology", "Economics", "Anatomy", "Statistics", "Law", "Computer Science", "Literature", "Neuroscience", "Philosophy", "Accounting", "MCAT prep", "Microbiology"];

type Plan = "free" | "pro" | "max";

export default function Home() {
  const { t, locale } = useI18n();
  const plans = buildPlans(t);
  const faqs = buildFaqs(t);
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
      // eslint-disable-next-line react-hooks/set-state-in-effect -- dev-only preview seed, stripped from prod builds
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

    // Awaited, not statically imported. This is the page a first-time visitor
    // from search or an ad lands on, and it used to spend 60 KB over the wire
    // on an auth SDK before it could become interactive — to establish that
    // the visitor has no account.
    void loadSupabase().then(async (supabase) => {
      const { data } = await supabase.auth.getUser();
      if (!data.user) { setLoggedIn(false); return; }
      const uid = data.user.id;
      setUserId(uid);
      setUserEmail(data.user.email ?? null);

      const [profileRes, packsRes, progressRes, sessionsRes, streakVal] = await Promise.all([
        readProfile<{ plan?: string; username?: string; customer_portal_url?: string }>(
          supabase, uid, "plan, username, customer_portal_url"),
        supabase.from("packs").select("id, title, flashcards, created_at").eq("user_id", uid).order("created_at", { ascending: false }),
        // Paged: PostgREST caps a select at 1000 rows silently, and cards due
        // is the number on the button people come back for. Truncated, it reads
        // low for exactly the users with the most to review.
        fetchAllRows<{ next_review?: string }>((from, to) =>
          supabase.from("card_progress").select("next_review").eq("user_id", uid).range(from, to)
        ),
        fetchAllRows<{ studied_at: string }>((from, to) =>
          supabase.from("study_sessions").select("studied_at").eq("user_id", uid).range(from, to)
        ),
        getStreak(uid),
      ]);

      setPlan((profileRes.row?.plan as Plan) ?? "free");
      setPortalUrl(profileRes.row?.customer_portal_url ?? null);
      const uname: string = profileRes.row?.username || "";
      setUsername(uname ? uname.charAt(0).toUpperCase() + uname.slice(1) : "");

      const packs = packsRes.data ?? [];
      setPacksCount(packs.length);
      setTotalCards(packs.reduce((n, p) => n + storedCardCount(p.flashcards), 0));
      if (packs[0]) setLastPack({ id: packs[0].id, title: packs[0].title, cards: storedCardCount(packs[0].flashcards) });

      const today = localDateKey();
      setDueCount(progressRes.rows.filter((c) => c.next_review && c.next_review <= today).length);
      setStudiedDates(new Set(sessionsRes.rows.map((s) => s.studied_at)));
      setStreak(streakVal ?? 0);
      setReviewedToday(getReviewedToday());
      setLoggedIn(true);
    })
      // Without this, a rejected promise leaves `loggedIn` null forever. That
      // used to mean a permanently blank page; now it means a permanently
      // hidden one, because the data-auth hint says "in". Either way the
      // honest answer to "we couldn't check" is to show the marketing page.
      .catch((error) => {
        console.error("[home] session check failed:", error);
        setLoggedIn(false);
      });
  }, []);

  // Tell the pre-hydration hint in app/layout.tsx what turned out to be true.
  // It guesses from a token in localStorage, which can be expired, revoked, or
  // (after the sign-out button below) gone. One effect covers every way
  // `loggedIn` settles, so the guess can never outlive the answer.
  useEffect(() => {
    if (loggedIn === null) return;
    document.documentElement.setAttribute("data-auth", loggedIn ? "in" : "out");
  }, [loggedIn]);

  // No `return null` while auth is unknown. `loggedIn` starts null and only the
  // effect above resolves it, so on the server it is ALWAYS null — this page
  // shipped an empty <body> to every crawler and to every first-time visitor,
  // while page.tsx next door advertised FAQPage and SoftwareApplication markup
  // describing copy that wasn't in the HTML at all.
  //
  // Unknown now renders the marketing page. That's the right answer for a
  // crawler and for a visitor who turns out to be signed out; a visitor who
  // turns out to be signed in never sees it, because the data-auth hint keeps
  // it hidden until this component knows which page it's showing.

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
  const greeting = hour < 12 ? t("home.goodMorning") : hour < 18 ? t("home.goodAfternoon") : t("home.goodEvening");
  const dateStr = new Date().toLocaleDateString(locale === "si" ? "si-LK" : "en-US", { weekday: "long", month: "long", day: "numeric" });

  // ── Logged-in home ───────────────────────────────────────────────
  const TOOLKIT = [
    { href: "/dashboard", icon: Books, title: t("home.tkPacksTitle"), desc: t("home.tkPacksDesc"), access: "free" },
    { href: "/knowledge", icon: MapTrifold, title: t("home.tkKnowledgeTitle"), desc: t("home.tkKnowledgeDesc"), access: "free" },
    { href: "/notes", icon: Microphone, title: t("home.tkNotesTitle"), desc: t("home.tkNotesDesc"), access: "free" },
    { href: "#ai-tutor", icon: ChatCircleDots, title: t("home.tkTutorTitle"), desc: t("home.tkTutorDesc"), access: "pro" },
    { href: "/deepdive", icon: Flask, title: t("home.tkDeepDiveTitle"), desc: t("home.tkDeepDiveDesc"), access: "pro" },
    { href: "/friends", icon: Users, title: t("home.tkFriendsTitle"), desc: t("home.tkFriendsDesc"), access: "pro" },
    { href: "/leaderboard", icon: Trophy, title: t("home.tkLeaderboardTitle"), desc: t("home.tkLeaderboardDesc"), access: "pro" },
    { href: "/podcast", icon: Headphones, title: t("home.tkPodcastTitle"), desc: t("home.tkPodcastDesc"), access: "max" },
  ];

  function canAccess(access: string) {
    if (access === "free") return true;
    if (access === "pro") return plan === "pro" || plan === "max";
    if (access === "max") return plan === "max";
    return false;
  }

  if (loggedIn) {
    const quickActions = [
      { href: "/upload", icon: NotePencil, label: t("home.qaNewPack") },
      { href: "/review", icon: Lightning, label: t("home.qaDailyReview") },
      { href: "/weak-spots", icon: Target, label: t("home.qaWeakSpots") },
      { href: "/solve", icon: Camera, label: t("home.qaPhotoSolver") },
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
              {plan === "free" ? t("common.free") : plan === "pro" ? "Pro" : "Max"}
            </div>
            <Link href="/profile" className="hidden sm:block btn-ghost rounded-full px-4 py-2 text-sm font-medium"
              style={{ border: `1px solid ${S.border}`, color: S.accent }}>{t("home.profile")}</Link>
            <LanguageSelector />
            <Link href="/settings" aria-label={t("nav.settings")} className="btn-ghost rounded-full p-2.5 flex items-center justify-center"
              style={{ border: `1px solid ${S.border}`, color: S.accent }}>
              <GearSix size={16} />
            </Link>
            <button onClick={async () => { await (await loadSupabase()).auth.signOut(); setLoggedIn(false); }}
              className="btn-ghost rounded-full px-4 py-2 text-sm font-medium whitespace-nowrap"
              style={{ border: `1px solid ${S.border}`, color: S.accent }}>{t("home.signOut")}</button>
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
                <p className="text-xs font-medium uppercase tracking-[0.2em] mb-3" style={{ color: S.primary }}>{t("home.today")}</p>
                <h2 className="font-display text-2xl sm:text-[2.1rem] font-bold leading-tight" style={{ color: S.text }}>
                  {dueCount > 0
                    ? dueCount === 1 ? t("home.dueHeadingOne") : t("home.dueHeading", { count: dueCount })
                    : packsCount === 0
                      ? t("home.firstPackHeading")
                      : t("home.allClearHeading")}
                </h2>
                <p className="mt-3 text-sm sm:text-base max-w-md leading-relaxed" style={{ color: S.muted }}>
                  {dueCount > 0
                    ? streak > 0
                      ? t("home.dueStreakSub", { streak, mins: Math.max(2, Math.ceil(dueCount / 6)) })
                      : t("home.dueNoStreakSub")
                    : packsCount === 0
                      ? t("home.firstPackSub")
                      : streak > 0
                        ? t("home.aheadStreakSub")
                        : t("home.aheadNoStreakSub")}
                </p>
                <div className="mt-6 flex flex-wrap gap-3">
                  {dueCount > 0 ? (
                    <>
                      <Link href="/review" className="btn-glow inline-flex items-center gap-2 rounded-full px-6 py-3 text-sm"
                        style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                        {t("home.startReview")} <ArrowRight size={15} weight="bold" />
                      </Link>
                      <Link href="/upload" className="btn-ghost inline-flex items-center rounded-full px-5 py-3 text-sm font-medium"
                        style={{ border: `1px solid ${S.border}`, color: S.accent }}>
                        {t("home.newPackPlus")}
                      </Link>
                    </>
                  ) : (
                    <>
                      <Link href="/upload" className="btn-glow inline-flex items-center gap-2 rounded-full px-6 py-3 text-sm"
                        style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                        {packsCount === 0 ? t("home.createFirstPack") : t("home.newPackPlus")} <ArrowRight size={15} weight="bold" />
                      </Link>
                      {packsCount > 0 && (
                        <Link href="/dashboard" className="btn-ghost inline-flex items-center rounded-full px-5 py-3 text-sm font-medium"
                          style={{ border: `1px solid ${S.border}`, color: S.accent }}>
                          {t("home.browsePacks")}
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
                  <p className="text-[10px] uppercase tracking-wide" style={{ color: S.muted }}>{t("home.reviewedToday")}</p>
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
                <p className="text-[11px] font-medium uppercase tracking-wider" style={{ color: S.muted }}>{t("home.continueStudying")}</p>
                <p className="text-sm sm:text-base font-semibold truncate" style={{ color: S.text }}>{lastPack.title}</p>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <span className="hidden sm:block text-xs" style={{ color: S.muted }}>{t("home.cardsLabel", { count: lastPack.cards })}</span>
                <ArrowRight size={16} color="var(--primary)" className="transition-transform group-hover:translate-x-0.5" />
              </div>
            </Link>
          )}

          {/* Quick actions */}
          <div>
          <p className="text-xs font-medium uppercase tracking-[0.2em] mb-4 mt-1" style={{ color: S.muted }}>{t("home.quickActions")}</p>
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
              <p className="text-xs font-medium uppercase tracking-[0.2em] mb-3" style={{ color: S.muted }}>{t("home.momentum")}</p>
              <div className="flex items-baseline gap-2">
                <span className="font-display text-5xl font-bold leading-none" style={{ color: S.text, fontVariantNumeric: "tabular-nums" }}>
                  {streak}
                </span>
                <span className="text-sm font-medium" style={{ color: S.muted }}>
                  {t("home.dayStreak")} {streak > 0 && <Flame size={14} weight="fill" color="var(--primary)" style={{ display: "inline", verticalAlign: "-2px" }} />}
                </span>
              </div>
              <p className="mt-1.5 text-xs" style={{ color: S.muted }}>
                {reviewedToday > 0 ? t("home.cardsReviewedToday", { count: reviewedToday }) : t("home.nothingReviewed")}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              {[[packsCount, t("home.packsBuilt")], [totalCards, t("home.cardsCreated")]].map(([n, label]) => (
                <div key={label as string} className="rounded-xl px-3.5 py-3" style={{ background: S.bg, border: `1px solid ${S.border}` }}>
                  <p className="font-display text-xl font-bold leading-tight" style={{ color: S.text, fontVariantNumeric: "tabular-nums" }}>{n}</p>
                  <p className="text-[11px] mt-0.5" style={{ color: S.muted }}>{label}</p>
                </div>
              ))}
            </div>

            <div className="pt-5" style={{ borderTop: `1px solid ${S.border}` }}>
              <p className="text-[11px] font-medium uppercase tracking-wider mb-3" style={{ color: S.muted }}>{t("home.studyActivity")}</p>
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
                {nextLevel ? t("home.xpToNext", { xp: toNext.toLocaleString(), level: `${nextLevel.emoji} ${nextLevel.name}` }) : t("home.maxLevel")}
              </p>
            </div>
          </aside>
          </div>{/* end action zone grid */}

          {/* Toolkit */}
          <p className="text-xs font-medium uppercase tracking-[0.2em] mb-4" style={{ color: S.muted }}>{t("home.yourToolkit")}</p>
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
                    {badge === "Max" && plan === "pro" ? t("home.switchToMaxProrated") : t("home.upgradeTo", { badge: badge ?? "" })} <ArrowRight size={11} weight="bold" />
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
                <p className="font-semibold" style={{ color: S.text }}>{t("home.planBannerTitle")}</p>
                <p className="text-sm mt-0.5" style={{ color: S.muted }}>{t("home.planBannerSub")}</p>
              </div>
              <div className="flex gap-3 flex-wrap">
                <a href={proCheckout} target="_blank" rel="noopener noreferrer"
                  className="rounded-full px-4 py-2 text-sm transition"
                  style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                  {t("home.upgradePro")}
                </a>
                <a href={maxCheckout} target="_blank" rel="noopener noreferrer"
                  className="btn-ghost rounded-full px-4 py-2 text-sm font-medium"
                  style={{ border: `1px solid ${S.border}`, color: S.accent }}>
                  {t("home.upgradeMax")}
                </a>
              </div>
            </div>
          )}
          {plan === "pro" && (
            <p className="text-xs" style={{ color: S.muted }}>
              {t("home.onProPrefix")}{" "}
              <a href={portalUrl ?? MANAGE_SUBSCRIPTION} target="_blank" rel="noopener noreferrer" className="underline" style={{ color: S.accent }}>
                {t("home.onProLink")}
              </a>{" "}
              {t("home.onProSuffix")}
            </p>
          )}
        </main>
      </div>
    );
  }

  // ── Marketing page ───────────────────────────────────────────────
  // data-anon-home is what globals.css hides while the auth hint says a
  // returning user is signed in. It stays in the HTML either way, which is the
  // whole point: crawlers read the DOM, not the stylesheet.
  return (
    <div data-anon-home className="min-h-screen font-sans overflow-x-clip" style={{ background: S.bg, color: S.text }}>

      {/* Keyboard users can jump straight past the nav */}
      <a href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[70] rounded-full px-4 py-2 text-sm font-medium"
        style={{ background: S.primary, color: S.primaryDark }}>
        {t("landing.skipToContent")}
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
        {/* px-4 below sm: at 375px the brand + language + theme + CTA row added up
            to exactly the viewport width, so the wordmark was being clipped to
            "Styd". The narrower gutter plus dropping the wordmark under 420px
            leaves real slack instead of relying on the row fitting to the pixel. */}
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 sm:px-6 py-4">
          <div className="flex items-center gap-2.5">
            <NavLogo size={32} />
            <span className="hidden min-[420px]:block text-lg font-semibold tracking-tight font-display">Stydra</span>
          </div>
          <div className="hidden xl:flex items-center gap-6 text-sm whitespace-nowrap" style={{ color: S.muted }}>
            <a href="#how" className="transition hover:opacity-70" style={{ color: S.accent }}>{t("landing.nav.howItWorks")}</a>
            <a href="#toolkit" className="transition hover:opacity-70" style={{ color: S.accent }}>{t("landing.nav.toolkit")}</a>
            <a href="#pricing" className="transition hover:opacity-70" style={{ color: S.accent }}>{t("landing.nav.pricing")}</a>
            <a href="#faq" className="transition hover:opacity-70" style={{ color: S.accent }}>{t("landing.nav.faq")}</a>
          </div>
          <div className="flex items-center gap-2.5 sm:gap-3">
            <LanguageSelector />
            <ThemePicker />
            <Link href="/auth" className="hidden sm:block text-sm font-medium transition whitespace-nowrap" style={{ color: S.accent }}>{t("landing.nav.login")}</Link>
            <Link href="/auth" className="btn-glow rounded-full px-5 py-2.5 text-sm whitespace-nowrap"
              style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
              {t("landing.nav.getStarted")}
            </Link>
          </div>
        </div>
      </nav>

      {/* Everything the skip link skips TO, and the landmark screen readers
          jump to with a single keystroke — the page had neither.

          tabIndex={-1} is the part that makes the skip link work. Without it
          the browser scrolls here but leaves focus on the link itself, so the
          next Tab resumes from the top of the nav: exactly the block the link
          exists to bypass. -1 keeps it out of the tab order and focusable
          programmatically, which is all a skip target needs. */}
      <main id="main" tabIndex={-1}>

        {/* Hero */}
        <section className="relative z-10 mx-auto max-w-6xl px-6 pt-14 pb-16 sm:pt-24 sm:pb-20">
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
                  {t("landing.hero.eyebrow")}
                </p>
              </Reveal>

              <Reveal delay={70}>
                <h1 className="font-display text-[2.75rem] leading-[1.02] sm:text-6xl lg:text-[4.5rem] font-bold" style={{ color: S.text }}>
                  {t("landing.hero.titleLine1")}
                  <br />
                  {t("landing.hero.titleStart")}<span className="text-gradient">{t("landing.hero.titleHighlight")}</span>
                </h1>
              </Reveal>

              <Reveal delay={150}>
                <p className="mt-6 text-base sm:text-lg leading-relaxed max-w-[36rem] text-pretty" style={{ color: S.muted }}>
                  {t("landing.hero.subtitle")}
                </p>
              </Reveal>

              <Reveal delay={230}>
                <div className="mt-8 flex flex-col sm:flex-row sm:items-center gap-4">
                  <Link href="/auth"
                    className="btn-glow inline-flex items-center justify-center gap-2 rounded-full px-7 py-3.5 text-base"
                    style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                    {t("landing.hero.ctaPrimary")} <ArrowRight size={17} weight="bold" />
                  </Link>
                  <a href="#how" className="btn-ghost inline-flex items-center justify-center gap-2 rounded-full px-7 py-3.5 text-base font-medium"
                    style={{ border: `1px solid ${S.border}`, color: S.accent }}>
                    {t("landing.hero.ctaSecondary")}
                  </a>
                </div>
              </Reveal>

              <Reveal delay={300}>
                <p className="mt-5 text-xs" style={{ color: S.muted }}>
                  {t("landing.hero.reassurance")}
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
                      <p className="text-xs font-medium" style={{ color: S.text }}>{t("landing.badges.generate")}</p>
                    </div>
                    <div className="absolute -bottom-4 -left-3 flex items-center gap-2 rounded-full px-3.5 py-2 shadow-xl"
                      style={{ background: S.surface, border: `1px solid ${S.border}`, animation: "popIn 0.5s ease 1.3s both" }}>
                      <Flame size={14} weight="fill" color="var(--primary)" />
                      <p className="text-xs font-medium" style={{ color: S.text }}>{t("landing.badges.streak")}</p>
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
                <p className="text-xs font-medium uppercase tracking-[0.2em] mb-4" style={{ color: S.primary }}>{t("landing.how.eyebrow")}</p>
                <h2 className="font-display text-3xl sm:text-4xl font-bold leading-tight" style={{ color: S.text }}>
                  {t("landing.how.title")}
                </h2>
                <p className="mt-4 text-sm sm:text-base leading-relaxed" style={{ color: S.muted }}>
                  {t("landing.how.desc")}
                </p>
              </Reveal>
            </div>
            <div className="lg:col-span-8">
              {[
                { n: "01", icon: ClipboardText, title: t("landing.how.step1Title"), desc: t("landing.how.step1Desc") },
                { n: "02", icon: Lightning, title: t("landing.how.step2Title"), desc: t("landing.how.step2Desc") },
                { n: "03", icon: CalendarCheck, title: t("landing.how.step3Title"), desc: t("landing.how.step3Desc") },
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
              <p className="text-xs font-medium uppercase tracking-[0.2em] mb-4" style={{ color: S.primary }}>{t("landing.toolkit.eyebrow")}</p>
              <h2 className="font-display text-3xl sm:text-5xl font-bold leading-tight" style={{ color: S.text }}>
                {t("landing.toolkit.title")}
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
                    <h3 className="text-lg font-semibold" style={{ color: S.text }}>{t("landing.toolkit.reviewTitle")}</h3>
                  </div>
                  <p className="text-sm leading-relaxed max-w-sm" style={{ color: S.muted }}>
                    {t("landing.toolkit.reviewDesc")}
                  </p>
                </div>
                {/* mini mock */}
                <div className="rounded-xl p-4 w-full sm:w-56 shrink-0" style={{ background: S.bg, border: `1px solid ${S.border}` }}>
                  <p className="text-[11px] font-medium uppercase tracking-wider mb-3" style={{ color: S.muted }}>{t("landing.toolkit.dueToday")}</p>
                  {[["Orgo Ch. 4", 8], ["Microecon", 5], ["Spanish vocab", 3]].map(([t, n]) => (
                    <div key={t as string} className="flex items-center justify-between py-2" style={{ borderTop: `1px solid ${S.border}` }}>
                      <span className="text-xs" style={{ color: S.text }}>{t}</span>
                      <span className="text-[11px] font-mono px-1.5 py-0.5 rounded" style={{ background: TINT, color: S.primary }}>{n}</span>
                    </div>
                  ))}
                  <div className="mt-3 rounded-lg py-2 text-center text-xs font-semibold" style={{ background: S.primary, color: S.primaryDark }}>
                    {t("landing.toolkit.reviewCards")}
                  </div>
                </div>
              </div>
            </Reveal>

            {/* Tall tile: AI tutor */}
            <Reveal delay={80} className="md:row-span-2">
              <div className="rounded-2xl p-7 h-full flex flex-col" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
                <div className="flex items-center gap-2.5 mb-3">
                  <ChatCircleDots size={20} weight="duotone" color="var(--primary)" />
                  <h3 className="text-lg font-semibold" style={{ color: S.text }}>{t("landing.toolkit.tutorTitle")}</h3>
                </div>
                <p className="text-sm leading-relaxed mb-6" style={{ color: S.muted }}>
                  {t("landing.toolkit.tutorDesc")}
                </p>
                <div className="mt-auto space-y-3">
                  <div className="rounded-xl rounded-br-sm p-3 ml-6" style={{ background: TINT, border: `1px solid ${S.border}` }}>
                    <p className="text-xs leading-relaxed" style={{ color: S.text }}>{t("landing.toolkit.demoQ1")}</p>
                  </div>
                  <div className="rounded-xl rounded-bl-sm p-3 mr-6" style={{ background: S.bg, border: `1px solid ${S.border}` }}>
                    <p className="text-xs leading-relaxed" style={{ color: S.muted }}>
                      {t("landing.toolkit.demoA1")}
                    </p>
                  </div>
                  <div className="rounded-xl rounded-br-sm p-3 ml-6" style={{ background: TINT, border: `1px solid ${S.border}` }}>
                    <p className="text-xs leading-relaxed" style={{ color: S.text }}>{t("landing.toolkit.demoQ2")}</p>
                  </div>
                </div>
              </div>
            </Reveal>

            {/* Quiz tile */}
            <Reveal delay={120}>
              <div className="rounded-2xl p-7 h-full flex flex-col" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
                <div className="flex items-center gap-2.5 mb-3">
                  <Brain size={20} weight="duotone" color="var(--primary)" />
                  <h3 className="text-base font-semibold" style={{ color: S.text }}>{t("landing.toolkit.quizTitle")}</h3>
                </div>
                <p className="text-sm leading-relaxed" style={{ color: S.muted }}>
                  {t("landing.toolkit.quizDesc")}
                </p>
                <div className="mt-5 space-y-2">
                  <div className="rounded-lg px-3 py-2 text-xs flex items-center justify-between"
                    style={{ background: "color-mix(in srgb, #EF4444 10%, var(--bg))", border: "1px solid color-mix(in srgb, #EF4444 30%, transparent)", color: S.text }}>
                    <span>{t("landing.toolkit.demoWrong")}</span>
                    <span style={{ color: "color-mix(in srgb, #EF4444 75%, var(--text))" }}>✕</span>
                  </div>
                  <div className="rounded-lg px-3 py-2 text-xs leading-relaxed"
                    style={{ background: TINT, border: `1px solid ${S.border}`, color: S.muted }}>
                    <span style={{ color: S.primary, fontWeight: 600 }}>{t("landing.toolkit.demoWhyLabel")}</span>{" "}
                    {t("landing.toolkit.demoWhy")}
                  </div>
                </div>
              </div>
            </Reveal>

            {/* Photo solver tile */}
            <Reveal delay={160}>
              <div className="rounded-2xl p-7 h-full flex flex-col" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
                <div className="flex items-center gap-2.5 mb-3">
                  <Camera size={20} weight="duotone" color="var(--primary)" />
                  <h3 className="text-base font-semibold" style={{ color: S.text }}>{t("landing.toolkit.solverTitle")}</h3>
                </div>
                <p className="text-sm leading-relaxed" style={{ color: S.muted }}>
                  {t("landing.toolkit.solverDesc")}
                </p>
                <div className="mt-5 rounded-lg p-3" style={{ background: S.bg, border: `1px dashed ${S.border}` }}>
                  <p className="font-mono text-xs" style={{ color: S.text }}>∫ 2x · eˣ² dx = ?</p>
                  <div className="mt-2.5 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium"
                    style={{ background: TINT, border: `1px solid ${TINT_BORDER}`, color: S.primary }}>
                    {t("landing.toolkit.demoHint")}
                  </div>
                </div>
              </div>
            </Reveal>

            {/* Audio recap tile */}
            <Reveal delay={200}>
              <div className="rounded-2xl p-7 h-full flex flex-col" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
                <div className="flex items-center gap-2.5 mb-3">
                  <Headphones size={20} weight="duotone" color="var(--primary)" />
                  <h3 className="text-base font-semibold" style={{ color: S.text }}>{t("landing.toolkit.audioTitle")}</h3>
                </div>
                <p className="text-sm leading-relaxed" style={{ color: S.muted }}>
                  {t("landing.toolkit.audioDesc")}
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
                    <h3 className="text-lg font-semibold" style={{ color: S.text }}>{t("landing.toolkit.weakspotsTitle")}</h3>
                  </div>
                  <p className="text-sm leading-relaxed max-w-md" style={{ color: S.muted }}>
                    {t("landing.toolkit.weakspotsDesc")}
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
                <p className="text-xs font-medium uppercase tracking-[0.2em] mb-4" style={{ color: S.primary }}>{t("landing.difference.eyebrow")}</p>
                <h2 className="font-display text-3xl sm:text-4xl font-bold leading-tight" style={{ color: S.text }}>
                  {t("landing.difference.title")}
                </h2>
                <p className="mt-4 text-sm sm:text-base leading-relaxed" style={{ color: S.muted }}>
                  {t("landing.difference.desc")}
                </p>
              </Reveal>
            </div>
            <div className="lg:col-span-8">
              {[
                {
                  icon: ListChecks,
                  title: t("landing.difference.row1Title"),
                  body: t("landing.difference.row1Body"),
                  them: t("landing.difference.row1Them"),
                },
                {
                  icon: Target,
                  title: t("landing.difference.row2Title"),
                  body: t("landing.difference.row2Body"),
                  them: t("landing.difference.row2Them"),
                },
                {
                  icon: CalendarCheck,
                  title: t("landing.difference.row3Title"),
                  body: t("landing.difference.row3Body"),
                  them: t("landing.difference.row3Them"),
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
              <p className="text-xs font-medium uppercase tracking-[0.2em] mb-4" style={{ color: S.primary }}>{t("landing.comparison.eyebrow")}</p>
              <h2 className="font-display text-3xl sm:text-4xl font-bold leading-tight" style={{ color: S.text }}>
                {t("landing.comparison.title")}
              </h2>
            </div>
          </Reveal>
          <Reveal delay={100}><ComparisonTable /></Reveal>
          {/* Internal link into the /vs page — it targets English search intent,
              so the label stays English rather than going through the dicts. */}
          {locale === "en" && (
            <Reveal delay={160}>
              <p className="mt-6 text-sm">
                <Link href="/vs/turbolearn" className="underline underline-offset-4" style={{ color: S.primary }}>
                  Read the longer Stydra vs TurboLearn AI comparison →
                </Link>
              </p>
            </Reveal>
          )}
        </section>

        {/* Why it works — replaces the old testimonial wall. Stydra has no real
            users to quote yet, and invented quotes are both a legal risk and the
            first thing a sceptical student spots. The method is the proof. */}
        <section className="relative z-10 mx-auto max-w-6xl px-6 py-20 sm:py-28">
          <Reveal>
            <div className="max-w-2xl mb-12">
              <p className="text-xs font-medium uppercase tracking-[0.2em] mb-4" style={{ color: S.primary }}>{t("growth.proof.eyebrow")}</p>
              <h2 className="font-display text-3xl sm:text-4xl font-bold leading-tight" style={{ color: S.text }}>
                {t("growth.proof.title")}
              </h2>
            </div>
          </Reveal>
          {/* Featured statement + supporting three — hierarchy instead of a flat grid */}
          <Reveal>
            <div className="relative rounded-2xl p-8 sm:p-12 mb-4 overflow-hidden"
              style={{ background: S.surface, border: `1px solid ${S.border}` }}>
              <div className="pointer-events-none absolute inset-0" aria-hidden
                style={{ background: "radial-gradient(480px 260px at 6% 0%, color-mix(in srgb, var(--primary) 9%, transparent), transparent 70%)" }} />
              <p className="relative font-display text-xl sm:text-3xl font-medium leading-snug max-w-3xl text-balance" style={{ color: S.text }}>
                {t("growth.proof.statement")}
              </p>
              <div className="relative mt-7 flex items-center gap-3">
                <div className="h-10 w-10 rounded-full flex items-center justify-center shrink-0"
                  style={{ background: TINT, border: `1px solid ${TINT_BORDER}`, color: S.primary }}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <path d="M12 3v18M5 8l7-5 7 5M5 8v8l7 5 7-5V8" />
                  </svg>
                </div>
                <div>
                  <p className="text-sm font-semibold" style={{ color: S.text }}>{t("growth.proof.attribution")}</p>
                  <p className="text-xs" style={{ color: S.muted }}>{t("growth.proof.attributionSub")}</p>
                </div>
              </div>
            </div>
          </Reveal>
          <div className="grid gap-4 sm:grid-cols-3">
            {[
              { title: t("growth.proof.c1Title"), body: t("growth.proof.c1Body") },
              { title: t("growth.proof.c2Title"), body: t("growth.proof.c2Body") },
              { title: t("growth.proof.c3Title"), body: t("growth.proof.c3Body") },
            ].map((card, i) => (
              <Reveal key={card.title} delay={80 + i * 70}>
                <div className="rounded-2xl p-7 h-full flex flex-col" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
                  <p className="font-display text-base font-semibold mb-2" style={{ color: S.text }}>{card.title}</p>
                  <p className="text-sm leading-relaxed flex-1" style={{ color: S.muted }}>{card.body}</p>
                </div>
              </Reveal>
            ))}
          </div>
          {/* Saying "we're new" outright converts better than faking traction. */}
          <Reveal delay={220}>
            <div className="mt-8 rounded-2xl p-6 sm:p-7 flex flex-col sm:flex-row sm:items-center gap-5"
              style={{ background: TINT, border: `1px solid ${TINT_BORDER}` }}>
              <p className="text-sm leading-relaxed flex-1" style={{ color: S.text }}>{t("growth.proof.honest")}</p>
              <Link href="/try" className="btn-ghost rounded-full px-5 py-2.5 text-sm font-semibold shrink-0 text-center">
                {t("growth.proof.honestCta")}
              </Link>
            </div>
          </Reveal>
        </section>

        {/* Pricing */}
        <section id="pricing" className="relative z-10 mx-auto max-w-6xl px-6 py-20 sm:py-28 scroll-mt-20">
          <Reveal>
            <div className="text-center mb-4">
              <p className="text-xs font-medium uppercase tracking-[0.2em] mb-4" style={{ color: S.primary }}>{t("landing.pricing.eyebrow")}</p>
              <h2 className="font-display text-3xl sm:text-5xl font-bold text-balance" style={{ color: S.text }}>{t("landing.pricing.title")}</h2>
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
                      style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>{t("landing.pricing.mostPopular")}</div>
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
                        {p.period}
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
                <span style={{ color: S.text, fontWeight: 600 }}>{t("landing.pricing.riskTitle")}</span>{" "}
                {t("landing.pricing.riskBody")}
              </p>
            </div>
          </Reveal>
        </section>

        {/* FAQ — answers visible up front, no accordion to dig through */}
        <section id="faq" className="relative z-10 mx-auto max-w-5xl px-6 py-20 sm:py-28 scroll-mt-20">
          <div className="grid lg:grid-cols-12 gap-10 lg:gap-16">
            <div className="lg:col-span-4">
              <Reveal>
                <p className="text-xs font-medium uppercase tracking-[0.2em] mb-4" style={{ color: S.primary }}>{t("landing.faq.eyebrow")}</p>
                <h2 className="font-display text-3xl sm:text-4xl font-bold" style={{ color: S.text }}>{t("landing.faq.title")}</h2>
                <p className="mt-4 text-sm leading-relaxed" style={{ color: S.muted }}>
                  {t("landing.faq.askPrefix")}{" "}
                  <Link href="/feedback" className="underline underline-offset-2 transition hover:opacity-70" style={{ color: S.accent }}>
                    {t("landing.faq.askLink")}
                  </Link>{" "}
                  {t("landing.faq.askSuffix")}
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
                  {t("landing.finalCta.titleLine1")}<br />
                  <span className="text-gradient">{t("landing.finalCta.titleHighlight")}</span>
                </h2>
                <p className="mx-auto mt-5 max-w-md text-sm sm:text-base leading-relaxed" style={{ color: S.muted }}>
                  {t("landing.finalCta.subtitle")}
                </p>
                <div className="mt-9">
                  <Link href="/auth" className="btn-glow inline-flex items-center gap-2 rounded-full px-9 py-4 text-base"
                    style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                    {t("landing.finalCta.button")} <ArrowRight size={17} weight="bold" />
                  </Link>
                </div>
              </div>
            </div>
          </Reveal>
        </section>
      </main>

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
                {t("landing.footer.tagline")}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium uppercase tracking-wider mb-4" style={{ color: S.muted }}>{t("landing.footer.product")}</p>
              <div className="space-y-2.5 text-sm">
                <a href="#how" className="block transition hover:opacity-70" style={{ color: S.accent }}>{t("landing.nav.howItWorks")}</a>
                <a href="#toolkit" className="block transition hover:opacity-70" style={{ color: S.accent }}>{t("landing.nav.toolkit")}</a>
                <a href="#pricing" className="block transition hover:opacity-70" style={{ color: S.accent }}>{t("landing.nav.pricing")}</a>
                <a href="#faq" className="block transition hover:opacity-70" style={{ color: S.accent }}>{t("landing.nav.faq")}</a>
                <Link href="/feedback" className="block transition hover:opacity-70" style={{ color: S.accent }}>{t("landing.footer.feedback")}</Link>
                {/* Guides target English search intent, so — like the /vs link
                    above — they stay English rather than going through the
                    dictionaries. Linking them from the homepage is also how a
                    crawler discovers them without relying on the sitemap. */}
                {locale === "en" && (
                  <>
                    <Link href="/free-flashcard-maker" className="block transition hover:opacity-70" style={{ color: S.accent }}>Free flashcard maker</Link>
                    <Link href="/pdf-to-flashcards" className="block transition hover:opacity-70" style={{ color: S.accent }}>PDF to flashcards</Link>
                    <Link href="/youtube-to-notes" className="block transition hover:opacity-70" style={{ color: S.accent }}>YouTube to notes</Link>
                  </>
                )}
              </div>
            </div>
            <div>
              <p className="text-xs font-medium uppercase tracking-wider mb-4" style={{ color: S.muted }}>{t("landing.footer.accountLegal")}</p>
              <div className="space-y-2.5 text-sm">
                <Link href="/auth" className="block transition hover:opacity-70" style={{ color: S.accent }}>{t("landing.nav.login")}</Link>
                <Link href="/auth" className="block transition hover:opacity-70" style={{ color: S.accent }}>{t("landing.nav.getStarted")}</Link>
                <Link href="/privacy" className="block transition hover:opacity-70" style={{ color: S.accent }}>{t("landing.footer.privacy")}</Link>
                <Link href="/terms" className="block transition hover:opacity-70" style={{ color: S.accent }}>{t("landing.footer.terms")}</Link>
              </div>
            </div>
          </div>
          <div className="mt-12 pt-6 flex items-center justify-between flex-wrap gap-3" style={{ borderTop: `1px solid ${S.border}` }}>
            <p className="text-xs" style={{ color: S.muted }}>{t("landing.footer.copyright")}</p>
            <p className="text-xs" style={{ color: S.muted }}>{t("landing.footer.builtFor")}</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
