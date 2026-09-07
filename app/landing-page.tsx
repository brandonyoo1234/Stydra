"use client";

import { loadSupabase } from "@/lib/supabase-lazy";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useEffect, useState, useRef } from "react";
import { AnimatePresence, MotionConfig, motion, useScroll, useTransform, useReducedMotion } from "motion/react";
import { S } from "@/lib/theme-tokens";
import { loginPath, signupPath } from "@/lib/auth-intent";
import { authAttrFor } from "@/lib/auth-hint";
import { ThemePicker } from "@/components/ThemePicker";
import LanguageSelector from "@/components/LanguageSelector";
import { useI18n } from "@/app/language-provider";
import { NavLogo } from "@/components/NavLogo";
import { ScrollStory } from "@/components/ScrollStory";
import { useScrolled } from "@/lib/use-scrolled";
import { useFunnelOnce } from "@/lib/use-funnel";
import { useIsMobile } from "@/lib/use-is-mobile";
import { CAPABILITIES, RIVALS, capabilityKey, rivalHas } from "@/lib/comparison";
import { LANDING_FAQ } from "@/lib/faq";
import { playReel, REEL_BEATS, type ReelFrame } from "@/lib/preview-reel";
import { Icon, type IconName } from "@/components/Icon";

/**
 * The signed-in home is a different page that happens to share a URL. Loading
 * it here rather than importing it keeps the whole dashboard — heatmap,
 * progress ring, checkout links, gamification, the paged Supabase reads — out
 * of the bundle a signed-out visitor downloads, which is most of the traffic
 * this route gets. `ssr: false` because it renders nothing a crawler should
 * see and needs a session that only exists in the browser.
 */
const SignedInHome = dynamic(() => import("./signed-in-home"), { ssr: false });



// Tinted fills derived from the active theme — keeps every theme coherent
const TINT = "color-mix(in srgb, var(--primary) 10%, transparent)";
const TINT_BORDER = "color-mix(in srgb, var(--primary) 35%, transparent)";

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
  const [{ phase, stepCount, cardCount }, show] = useState<ReelFrame>(REEL_BEATS[0].frame);

  // The panel used to keep its own timers, which is how it came to be the one
  // piece of motion on this page that never asked. `MotionConfig` below covers
  // what Framer animates; a loop rewriting state every nine seconds isn't that,
  // so a visitor with reduced motion turned on had no way to stop the hero
  // restarting itself for as long as they stayed. The schedule and the question
  // both live in lib/preview-reel.ts now, which is why there is nothing to pass
  // here — see its header.
  useEffect(() => playReel({ show }), []);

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
    {/* The same window chrome that tells a sighted visitor this is a screenshot
        — three grey dots and a title bar — says nothing to anyone who is
        listening, and what is inside it is an imaginary student's pack: notes
        they never pasted, four cards about the French Revolution, and finally
        "Pack saved — quiz & review schedule ready" to a reader who has no
        account and nothing saved. It is a drawing, so it is hidden; the hero's
        own sentences beside it are the ones making the claims, and they stay
        read. Every string under `landing.preview` is inside here, which is what
        tests/preview-is-a-picture.test.ts checks. */}
    <div aria-hidden className="rounded-2xl relative overflow-hidden" style={{ background: S.surface, border: `1px solid ${S.border}`, height: "380px" }}>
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
              <Icon name="checklist" aria-hidden size={14} color="var(--primary)" />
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
              <Icon name="brain" aria-hidden size={14} color="var(--primary)" />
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
                <Icon name="check" weight={2.25} aria-hidden size={14} color="var(--primary)" />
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
/**
 * Rendered from lib/comparison.ts, which is where the claims about other
 * products live and where the note explaining why they live in one place is.
 * The short version: this table used to say Turbo AI can't make flashcards,
 * Anki has no spaced repetition and Solvely has no photo solver.
 */
function ComparisonTable() {
  const { t } = useI18n();
  const Cell = ({ on, hero }: { on: boolean; hero?: boolean }) => (
    <td className="px-4 py-3.5 text-center" style={hero ? { background: TINT } : undefined}>
      {on ? (
        <Icon name="check" weight={2.25} aria-hidden size={16} color={hero ? "var(--primary)" : "var(--accent)"} style={{ display: "inline" }} />
      ) : (
        // No fade. This mark is the whole content of the cell — it is what
        // says the competitor does not have the row — and at 0.5 it sat at
        // 2.25:1 where WCAG 1.4.11 asks 3:1 of a graphic that carries meaning.
        <Icon name="minus" aria-hidden size={14} color="var(--muted)" style={{ display: "inline" }} />
      )}
      {/* The mark being the whole content of the cell cuts both ways: it is
          also the whole content for a reader who gets no pixels, and an <svg>
          with no name is nothing at all. Every one of these forty cells read
          as empty, so the table that exists to say how Stydra differs said,
          to a screen reader, only that ten features exist. #192 fixed this
          for the ✓ glyph; an icon component was the same bug wearing a shape
          \p{Extended_Pictographic} cannot see. */}
      <span className="sr-only">{t(on ? "landing.comparison.has" : "landing.comparison.lacks")}</span>
    </td>
  );
  return (
    <div>
      {/* `tabIndex` because a box that scrolls has to be scrollable by
          somebody who isn't holding a mouse — a keyboard-only reader can
          otherwise reach every cell by tabbing and still never see the two
          columns past the right edge (WCAG 2.1.1). The <caption> below is what
          names it, so no `role`/`aria-label` here would only say it twice. */}
      <div className="rounded-2xl overflow-x-auto" tabIndex={0} style={{ border: `1px solid ${S.border}` }}>
        <table className="w-full min-w-[560px]">
          {/* The heading above this is an <h2> in the section, not the table's
              own name, and "table, 5 columns, 11 rows" is what a reader gets
              without one. `scope` is what makes a cell announce its row and
              column rather than a bare "Yes" — the two headers are the whole
              of what a cell means here. */}
          <caption className="sr-only">{t("landing.comparison.title")}</caption>
          <thead>
            <tr style={{ background: S.surface }}>
              <th scope="col" className="text-left px-4 py-4 text-xs font-medium uppercase tracking-wider" style={{ color: S.muted }}>{t("landing.comparison.capability")}</th>
              <th scope="col" className="px-4 py-4 text-sm font-semibold" style={{ color: S.primary, background: TINT }}>Stydra</th>
              {RIVALS.map((rival) => (
                <th scope="col" key={rival.name} className="px-4 py-4 text-sm font-medium" style={{ color: S.muted }}>{rival.name}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {CAPABILITIES.map((capability) => (
              <tr key={capability} style={{ borderTop: `1px solid ${S.border}` }}>
                <th scope="row" className="text-left font-normal px-4 py-3.5 text-xs sm:text-sm" style={{ color: S.text }}>
                  {t(`landing.comparison.${capabilityKey(capability)}`)}
                </th>
                <Cell on hero />
                {RIVALS.map((rival) => (
                  <Cell key={rival.name} on={rivalHas(rival, capability)} />
                ))}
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

/**
 * The pricing table, in the reader's language — including the number on it.
 *
 * The price was two English literals here, so the one screen that asks for the
 * money was the one screen that would not say it in the reader's notation. A
 * German reader read "$7.99" on the card and "7,99 $" on the upgrade button one
 * click later; a Portuguese reader read "$7.99" and then "US$ 7,99". Every
 * other price in the app is a translated string and had been for as long as the
 * translations existed — this was the copy nobody translated because it did not
 * look like words.
 *
 * The amount is not the translator's to choose. It lives in PRICE_USD in
 * lib/plan.ts, and tests/price-truth.test.ts holds each of these keys, in each
 * of the ten languages, to it.
 */
const buildPlans = (t: TFn) => {
  // No plan is sold on a trial (TRIAL_DAYS in lib/plan.ts is all zeros), so
  // the cards carry no trial badge. tests/trial-length.test.ts holds this
  // page to that table: reintroducing a trial means rebuilding the badge, not
  // just raising a number.
  return [
    {
      name: t("landing.pricing.freeName"), price: t("landing.pricing.priceFree"), period: t("landing.pricing.forever"), desc: t("landing.pricing.freeDesc"), href: signupPath(),
      features: [t("landing.pricing.freeF1"), t("landing.pricing.freeF2"), t("landing.pricing.freeF3"), t("landing.pricing.freeF4"), t("landing.pricing.freeF5"), t("landing.pricing.freeF6")],
      cta: t("landing.pricing.freeCta"), highlight: false,
    },
    {
      // Signup first — upgrades happen in-app so the purchase is tied to the
      // account and the webhook can set the plan automatically.
      name: t("landing.pricing.proName"), price: t("landing.pricing.pricePro"), period: t("landing.pricing.perMonth"), desc: t("landing.pricing.proDesc"), href: signupPath(),
      features: [t("landing.pricing.proF1"), t("landing.pricing.proF2"), t("landing.pricing.proF3"), t("landing.pricing.proF4"), t("landing.pricing.proF5"), t("landing.pricing.proF6")],
      cta: t("landing.pricing.proCta"), highlight: true,
    },
    {
      name: t("landing.pricing.maxName"), price: t("landing.pricing.priceMax"), period: t("landing.pricing.perMonth"), desc: t("landing.pricing.maxDesc"), href: signupPath(),
      features: [t("landing.pricing.maxF1"), t("landing.pricing.maxF2"), t("landing.pricing.maxF3"), t("landing.pricing.maxF4"), t("landing.pricing.maxF5"), t("landing.pricing.maxF6"), t("landing.pricing.maxF7")],
      cta: t("landing.pricing.maxCta"), highlight: false,
    },
  ];
};

/**
 * The same list `app/page.tsx` hands to Google, in the reader's language.
 *
 * Those two were separate enumerations — five keys written here, `[1..5]`
 * written there — so the FAQ a visitor read and the FAQ a crawler read were
 * held together by nobody. `LANDING_FAQ` carries both the dotted key and the
 * English words, and each surface takes the pair it needs.
 */
const buildFaqs = (t: TFn) =>
  LANDING_FAQ.map((f) => ({ q: t(f.qKey), a: t(f.aKey) }));

/**
 * The subject ticker, in the reader's language.
 *
 * It was eighteen English strings, which made it the only prose a Sinhala,
 * Japanese or German visitor met on an otherwise fully translated page — and
 * one of them was "MCAT prep", an American exam, offered to eight locales that
 * do not sit it. The dictionary localises rather than translates: the language
 * slot names the foreign language that locale's students actually study, and
 * the exam slot is whichever exam they are actually revising for.
 */
const buildSubjects = (t: TFn) =>
  Array.from({ length: 18 }, (_, i) => t(`landing.subjects.s${i + 1}`));


export default function Home() {
  const { t, locale } = useI18n();
  const plans = buildPlans(t);
  const faqs = buildFaqs(t);
  const subjects = buildSubjects(t);
  const [loggedIn, setLoggedIn] = useState<boolean | null>(null);
  const [user, setUser] = useState<{ id: string; email: string | null; createdAt: string | null } | null>(null);
  const isMobile = useIsMobile();
  const scrolled = useScrolled();

  // The denominator for everything downstream, and only for the visitors it is
  // a denominator of: `loggedIn === false` is this page rendering as the
  // marketing page rather than as the signed-in home below. A returning
  // student's visit is not a landing, and counting it as one deflates every
  // rate measured against it. Null — auth not yet settled — is not false.
  //
  // First-party only. `page_view` has no Meta name; the pixel reports its own
  // PageView from the head script, on its own list of routes.
  useFunnelOnce("page_view", loggedIn === false, { locale });

  // Scroll-linked motion (marketing page): top progress bar + hero parallax
  const reduced = useReducedMotion();
  const { scrollY, scrollYProgress } = useScroll();
  const previewY = useTransform(scrollY, [0, 800], [0, 80]);
  const heroTextY = useTransform(scrollY, [0, 800], [0, -36]);
  const parallaxOn = !isMobile && !reduced;

  useEffect(() => {
    // Dev-only design preview: /?mockhome renders the logged-in home with sample
    // data so the layout can be inspected without auth (stripped from prod builds).
    // signed-in-home.tsx reads the same flag and seeds itself, so the id here is
    // never dereferenced.
    if (process.env.NODE_ENV === "development" &&
        typeof window !== "undefined" && new URLSearchParams(window.location.search).has("mockhome")) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- dev-only preview seed, stripped from prod builds
      setUser({ id: "mock", email: null, createdAt: null }); setLoggedIn(true);
      return;
    }

    // Awaited, not statically imported. This is the page a first-time visitor
    // from search or an ad lands on, and it used to spend 60 KB over the wire
    // on an auth SDK before it could become interactive — to establish that
    // the visitor has no account.
    //
    // One question only: is anyone signed in? Their packs, streak and plan are
    // signed-in-home.tsx's business, and answering this fast is what lets that
    // chunk start downloading.
    void loadSupabase().then(async (supabase) => {
      const { data } = await supabase.auth.getUser();
      if (!data.user) { setLoggedIn(false); return; }
      setUser({ id: data.user.id, email: data.user.email ?? null, createdAt: data.user.created_at });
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
  // (after the sign-out button in signed-in-home.tsx) gone. One effect covers
  // every way `loggedIn` settles, so the guess can never outlive the answer.
  //
  // It also covers the state before `loggedIn` settles, and that is not the
  // same as leaving the attribute alone. This page is reached by client-side
  // navigation as often as by a document load — the logo in every signed-in
  // header is a <Link href="/"> — and on those there is no second run of the
  // script, so whatever the attribute says is the answer to a question asked in
  // some earlier document. Sign in at /auth and that answer is "out". See
  // authAttrFor: unknown re-asks the storage rather than inheriting.
  useEffect(() => {
    document.documentElement.setAttribute("data-auth", authAttrFor(loggedIn));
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

  if (loggedIn && user) {
    return <SignedInHome userId={user.id} userEmail={user.email} accountCreated={user.createdAt} />;
  }

  // ── Marketing page ───────────────────────────────────────────────
  // data-anon-home is what globals.css hides while the auth hint says a
  // returning user is signed in. It stays in the HTML either way, which is the
  // whole point: crawlers read the DOM, not the stylesheet.
  return (
    <div data-anon-home className="min-h-screen font-sans overflow-x-clip" style={{ background: S.bg, color: S.text }}>

      {/* Scroll progress bar */}
      {!reduced && (
        <motion.div
          className="fixed top-0 left-0 right-0 h-[2px] z-[60] origin-left safe-top-offset"
          style={{ scaleX: scrollYProgress, background: S.primary }}
        />
      )}

      {/* Nav */}
      <nav className="sticky top-0 z-50 safe-top"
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
            {/* Only the signup links are marked: /auth reads the mark to pick
                its heading and which of the two buttons Enter presses, and an
                unmarked /auth already means the returning student this is. */}
            <Link href={loginPath()} className="relative tap hidden sm:block text-sm font-medium transition whitespace-nowrap" style={{ color: S.accent }}>{t("landing.nav.login")}</Link>
            <Link href={signupPath()} className="btn-glow rounded-full px-5 py-2.5 text-sm whitespace-nowrap"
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
                  <Link href={signupPath()}
                    className="btn-glow inline-flex items-center justify-center gap-2 rounded-full px-7 py-3.5 text-base"
                    style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                    {t("landing.hero.ctaPrimary")} <Icon name="arrowRight" weight={2.25} aria-hidden size={17} />
                  </Link>
                  {/* The demo, not an anchor. This slot is what a visitor who
                      isn't ready to hand over an email presses, and pointing it
                      at #how gave them three paragraphs about the product
                      instead of the product. The whole argument against
                      TurboLearn is that you can see ours work first; the
                      homepage was the one public entry point not making it —
                      /vs and the three search pages have offered /try in the
                      hero since they were written. Secondary rather than
                      primary on purpose: every anonymous run costs tokens
                      against no account, so this is the way out for the
                      unconvinced, not the default path for everyone. */}
                  <Link href="/try" className="btn-ghost inline-flex items-center justify-center gap-2 rounded-full px-7 py-3.5 text-base font-medium"
                    style={{ border: `1px solid ${S.border}`, color: S.accent }}>
                    {t("landing.hero.ctaSecondary")}
                  </Link>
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
                      <Icon name="clock" aria-hidden size={14} color="var(--primary)" />
                      <p className="text-xs font-medium" style={{ color: S.text }}>{t("landing.badges.generate")}</p>
                    </div>
                    <div className="absolute -bottom-4 -left-3 flex items-center gap-2 rounded-full px-3.5 py-2 shadow-xl"
                      style={{ background: S.surface, border: `1px solid ${S.border}`, animation: "popIn 0.5s ease 1.3s both" }}>
                      <Icon name="flame" weight={2.5} aria-hidden size={14} color="var(--primary)" />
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
              {[...subjects, ...subjects].map((s, i) => (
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
        {/* `id="how"` lives on this wrapper because it is the only thing here
            that is in the layout at every width. Both of the things inside it
            are conditional: the scrubbed story is `display:none` below 1024px
            and isn't rendered at all under reduced motion, and the rows are
            `display:none` from 1024px up. The footer's "How it works" link is
            shown at every width, so an anchor on either one is dead for the
            half of the visitors reading at the other breakpoint — they tap it,
            the URL gains `#how`, and the page does not move. Smooth scrolling
            means there isn't even a jump to explain it. An element with no box
            is not somewhere a browser can scroll to; a wrapper always has one. */}
        <div id="how" className="scroll-mt-20">
          {!reduced && (
            <div id="how-desktop" className="hidden lg:block relative z-10">
              <ScrollStory />
            </div>
          )}

          <section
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
                  { n: "01", icon: "doc", title: t("landing.how.step1Title"), desc: t("landing.how.step1Desc") },
                  { n: "02", icon: "bolt", title: t("landing.how.step2Title"), desc: t("landing.how.step2Desc") },
                  { n: "03", icon: "calendar", title: t("landing.how.step3Title"), desc: t("landing.how.step3Desc") },
                ].map((s, i) => {
                  return (
                    <Reveal key={s.n} delay={i * 100}>
                      <div className="flex gap-6 sm:gap-10 py-8 items-start" style={{ borderTop: i === 0 ? "none" : `1px solid ${S.border}` }}>
                        <span className="font-display text-4xl sm:text-5xl font-bold shrink-0 leading-none" style={{ color: S.border }}>{s.n}</span>
                        <div className="flex-1 pt-1">
                          <div className="flex items-center gap-2.5 mb-2">
                            <Icon name={s.icon as IconName} aria-hidden size={18} color="var(--primary)" />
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
        </div>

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
                    <Icon name="target" aria-hidden size={20} color="var(--primary)" />
                    <h3 className="text-lg font-semibold" style={{ color: S.text }}>{t("landing.toolkit.reviewTitle")}</h3>
                  </div>
                  <p className="text-sm leading-relaxed max-w-sm" style={{ color: S.muted }}>
                    {t("landing.toolkit.reviewDesc")}
                  </p>
                </div>
                {/* mini mock — the third drawing of the app on this page, and
                    the same invented queue the scroll story's stage shows: due
                    today, 8, 5, 3, review sixteen cards. The tile's heading and
                    paragraph above are what tell a reader what daily review is;
                    this is the illustration of it, so it is hidden like the
                    other two. */}
                <div aria-hidden className="rounded-xl p-4 w-full sm:w-56 shrink-0" style={{ background: S.bg, border: `1px solid ${S.border}` }}>
                  <p className="text-[11px] font-medium uppercase tracking-wider mb-3" style={{ color: S.muted }}>{t("landing.toolkit.dueToday")}</p>
                  {/* Pack names, not labels — but a reader still reads them, so
                      they come from the dictionary like everything else on this
                      page. `title` rather than `t`: destructuring `t` here
                      shadowed the i18n t() for the whole callback. */}
                  {[[t("landing.toolkit.duePack1"), 8], [t("landing.toolkit.duePack2"), 5], [t("landing.toolkit.duePack3"), 3]].map(([title, n]) => (
                    <div key={title as string} className="flex items-center justify-between py-2" style={{ borderTop: `1px solid ${S.border}` }}>
                      <span className="text-xs" style={{ color: S.text }}>{title}</span>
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
                  <Icon name="chat" aria-hidden size={20} color="var(--primary)" />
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
                  <Icon name="brain" aria-hidden size={20} color="var(--primary)" />
                  <h3 className="text-base font-semibold" style={{ color: S.text }}>{t("landing.toolkit.quizTitle")}</h3>
                </div>
                <p className="text-sm leading-relaxed" style={{ color: S.muted }}>
                  {t("landing.toolkit.quizDesc")}
                </p>
                <div className="mt-5 space-y-2">
                  <div className="rounded-lg px-3 py-2 text-xs flex items-center justify-between"
                    style={{ background: "color-mix(in srgb, #EF4444 10%, var(--bg))", border: "1px solid color-mix(in srgb, #EF4444 30%, transparent)", color: S.text }}>
                    <span>{t("landing.toolkit.demoWrong")}</span>
                    <Icon name="x" size={16} weight={2} style={{ color: "color-mix(in srgb, #EF4444 75%, var(--text))" }} />
                    <span className="sr-only">{t("quiz.answerWrong")}</span>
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
                  <Icon name="camera" aria-hidden size={20} color="var(--primary)" />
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
                  <Icon name="headphones" aria-hidden size={20} color="var(--primary)" />
                  <h3 className="text-base font-semibold" style={{ color: S.text }}>{t("landing.toolkit.audioTitle")}</h3>
                </div>
                <p className="text-sm leading-relaxed" style={{ color: S.muted }}>
                  {t("landing.toolkit.audioDesc")}
                </p>
                <div className="mt-5 rounded-lg px-3.5 py-3 flex items-center gap-3" style={{ background: S.bg, border: `1px solid ${S.border}` }}>
                  {/* A picture of a player, not a player: the whole row is a
                      still illustration of the podcast feature, and the bars
                      beside it are already hidden. */}
                  <div className="h-7 w-7 rounded-full flex items-center justify-center shrink-0 text-[10px]" aria-hidden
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
                    <Icon name="flame" aria-hidden size={20} color="var(--primary)" />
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
                  icon: "checklist",
                  title: t("landing.difference.row1Title"),
                  body: t("landing.difference.row1Body"),
                  them: t("landing.difference.row1Them"),
                },
                {
                  icon: "target",
                  title: t("landing.difference.row2Title"),
                  body: t("landing.difference.row2Body"),
                  them: t("landing.difference.row2Them"),
                },
                {
                  icon: "calendar",
                  title: t("landing.difference.row3Title"),
                  body: t("landing.difference.row3Body"),
                  them: t("landing.difference.row3Them"),
                },
              ].map((row, i) => {
                return (
                  <Reveal key={row.title} delay={i * 100}>
                    <div className="py-7" style={{ borderTop: i === 0 ? "none" : `1px solid ${S.border}` }}>
                      <div className="flex items-start gap-4">
                        <div className="h-10 w-10 rounded-xl flex items-center justify-center shrink-0"
                          style={{ background: TINT, border: `1px solid ${S.border}` }}>
                          {/* Decoration: the h3 beside it says the same thing
                              in words. Unlike the table's marks, nothing is
                              lost by hiding it — and it is the only other icon
                              on this page alone in its box. */}
                          <Icon name={row.icon as IconName} aria-hidden size={20} color="var(--primary)" />
                        </div>
                        <div className="flex-1">
                          <h3 className="font-semibold text-base sm:text-lg mb-1.5" style={{ color: S.text }}>{row.title}</h3>
                          <p className="text-sm leading-relaxed max-w-xl" style={{ color: S.muted }}>{row.body}</p>
                          <p className="mt-2.5 text-xs flex items-center gap-1.5" style={{ color: S.muted }}>
                            <Icon name="minus" aria-hidden size={12} /> {row.them}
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
                    <h3 className="text-base font-semibold" style={{ color: S.text }}>{p.name}</h3>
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
                        <Icon name="check" weight={2.25} aria-hidden size={15} color="var(--primary)" className="mt-0.5 shrink-0" /> {f}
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
              <Icon name="shield" aria-hidden size={26} color="var(--primary)" className="shrink-0" />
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
                <div className="mt-9 flex flex-col sm:flex-row sm:justify-center items-center gap-4">
                  <Link href={signupPath()} className="btn-glow inline-flex items-center gap-2 rounded-full px-9 py-4 text-base"
                    style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                    {t("landing.finalCta.button")} <Icon name="arrowRight" weight={2.25} aria-hidden size={17} />
                  </Link>
                  {/* Somebody who read the whole page and still didn't press
                      the button at the top is exactly who this is for. */}
                  <Link href="/try" className="btn-ghost inline-flex items-center justify-center gap-2 rounded-full px-7 py-3.5 text-base font-medium"
                    style={{ border: `1px solid ${S.border}`, color: S.accent }}>
                    {t("landing.hero.ctaSecondary")}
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
                <Link href="/try" className="block transition hover:opacity-70" style={{ color: S.accent }}>{t("landing.nav.tryFree")}</Link>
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
                <Link href={loginPath()} className="block transition hover:opacity-70" style={{ color: S.accent }}>{t("landing.nav.login")}</Link>
                <Link href={signupPath()} className="block transition hover:opacity-70" style={{ color: S.accent }}>{t("landing.nav.getStarted")}</Link>
                <Link href="/privacy" className="block transition hover:opacity-70" style={{ color: S.accent }}>{t("landing.footer.privacy")}</Link>
                <Link href="/terms" className="block transition hover:opacity-70" style={{ color: S.accent }}>{t("landing.footer.terms")}</Link>
                {/* The standing way back to the ad-measurement switch, for the
                    reader the consent strip never asks and the one who already
                    answered it. components/PrivacyChoices.tsx is what the
                    anchor lands on; /try's micro-footer carries the same key. */}
                <Link href="/privacy#choices" className="block transition hover:opacity-70" style={{ color: S.accent }}>{t("common.privacyChoices")}</Link>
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
