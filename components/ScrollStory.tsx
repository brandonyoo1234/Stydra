"use client";

import { useRef } from "react";
import { motion, useScroll, useSpring, useTransform, type MotionValue } from "motion/react";
import { S } from "@/lib/theme-tokens";
import { useI18n } from "@/app/language-provider";
import {
  ClipboardText,
  Lightning,
  CalendarCheck,
  FilePdf,
  YoutubeLogo,
  Check,
  Flame,
  CaretDown,
} from "@phosphor-icons/react";

const TINT = "color-mix(in srgb, var(--primary) 10%, transparent)";
const TINT_BORDER = "color-mix(in srgb, var(--primary) 35%, transparent)";

// The words are `landing.scrollStory.step1Title` and friends — these three
// carried an English copy of them that nothing had read since the rail was
// translated, which is a second place to edit and only one of them ships.
const STEPS = [
  { n: "01", icon: ClipboardText },
  { n: "02", icon: Lightning },
  { n: "03", icon: CalendarCheck },
];

/* The highlight behind one step row — full while its phase is on stage, gone
   otherwise. These used to be the row's own opacity, resting at 0.3: on arrival,
   before anyone has scrolled anywhere, two of the three things this page says it
   does sat at 1.5:1 against the page. A reader who cannot find the scroll
   position that lights a row cannot read that row at all, and the three steps
   are the part of the landing page that says what the product does.
   So the fade moved off the words and onto something with none.
   NOTE: scroll-linked input ranges must stay inside [0,1] (WAAPI offsets). */
const STEP_RANGES: { at: number[]; opacity: number[] }[] = [
  { at: [0, 0.02, 0.29, 0.37], opacity: [1, 1, 1, 0] },
  { at: [0.27, 0.35, 0.62, 0.7], opacity: [0, 1, 1, 0] },
  { at: [0.6, 0.68, 0.96, 1], opacity: [0, 1, 1, 1] },
];

function StepItem({ progress, index }: { progress: MotionValue<number>; index: number }) {
  const { t } = useI18n();
  const active = useTransform(progress, STEP_RANGES[index].at, STEP_RANGES[index].opacity);
  const Icon = STEPS[index].icon;
  return (
    <div className="relative flex gap-5 py-6">
      {/* A tint, which is a background every theme's text is already checked
          against, and nothing a screen reader should stop at. */}
      <motion.span aria-hidden style={{ opacity: active, background: TINT }}
        className="absolute -inset-x-3 inset-y-2 rounded-2xl" />
      <span className="relative font-display text-3xl font-bold leading-none shrink-0" style={{ color: S.primary }}>
        {STEPS[index].n}
      </span>
      <div className="relative">
        <div className="flex items-center gap-2 mb-1.5">
          <Icon aria-hidden size={17} weight="duotone" color="var(--primary)" />
          <h3 className="text-lg font-semibold" style={{ color: S.text }}>{t(`landing.scrollStory.step${index + 1}Title`)}</h3>
        </div>
        <p className="text-sm leading-relaxed max-w-[16rem]" style={{ color: S.muted }}>{t(`landing.scrollStory.step${index + 1}Desc`)}</p>
      </div>
    </div>
  );
}

/* A flashcard that flies out of the notes, fans, then settles into a deck */
function FlyingCard({
  progress, index, q, a,
}: { progress: MotionValue<number>; index: number; q: string; a: string }) {
  const fanX = [-170, -56, 58, 172][index];
  const fanY = [14, -10, -10, 14][index];
  const fanR = [-11, -4, 4, 11][index];
  // Settled deck: the three under the top card tuck far enough beneath it that
  // none of their words shows, which is 9px of x and 6px of y against 14px of
  // padding. They used to recede by fading to 0.25 instead, and a card that
  // fades takes its question and its answer with it — 2.2:1 against the card
  // they are printed on, in all five themes.
  const deckX = -161 + index * 3;
  const deckY = 28 - index * 2;
  const deckR = -1.5 + index;

  const t = [0.3 + index * 0.025, 0.42 + index * 0.02, 0.62, 0.74];
  const opacity = useTransform(progress, [t[0], t[0] + 0.04], [0, 1]);
  const x = useTransform(progress, t, [0, fanX, fanX, deckX]);
  const y = useTransform(progress, t, [26, fanY, fanY, deckY]);
  const rotate = useTransform(progress, t, [0, fanR, fanR, deckR]);
  const scale = useTransform(progress, [t[2], t[3]], [1, 0.92]);

  return (
    <motion.div
      style={{ opacity, x, y, rotate, scale, background: S.bg, border: `1px solid ${S.border}`, willChange: "transform" }}
      className="absolute left-1/2 top-[34%] w-44 -ml-22 rounded-xl p-3.5 shadow-xl">
      <p className="text-[11px] font-medium leading-snug mb-1" style={{ color: S.text }}>{q}</p>
      <p className="text-[11px]" style={{ color: S.primary }}>{a}</p>
    </motion.div>
  );
}

/**
 * Pinned scroll-scrubbed product story. The section pins for ~3 screens and
 * the stage plays paste → generate → review as the user scrolls, like a
 * video scrubbed by the thumb. Desktop only — callers hide it on mobile.
 */
export function ScrollStory() {
  const { t } = useI18n();
  const wrapRef = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({
    target: wrapRef,
    offset: ["start start", "end end"],
  });
  // One spring-smoothed progress drives every element: keeps all values in
  // perfect sync (main-thread) and gives the scrub a cinematic eased feel.
  const progress = useSpring(scrollYProgress, { stiffness: 160, damping: 28, mass: 0.4 });

  // Left rail progress line
  const lineScale = useTransform(progress, [0.02, 0.98], [0, 1]);

  // Phase 1 — notes sheet
  const notesOpacity = useTransform(progress, [0.02, 0.08, 0.3, 0.38], [0, 1, 1, 0]);
  const notesY = useTransform(progress, [0.02, 0.38], [30, -70]);
  const notesScale = useTransform(progress, [0.3, 0.4], [1, 0.92]);
  const chipPdfO = useTransform(progress, [0.07, 0.12, 0.3, 0.36], [0, 1, 1, 0]);
  const chipPdfY = useTransform(progress, [0.07, 0.36], [16, -34]);
  const chipYtO = useTransform(progress, [0.1, 0.15, 0.3, 0.36], [0, 1, 1, 0]);
  const chipYtY = useTransform(progress, [0.1, 0.36], [22, -26]);

  // Phase 2 — study guide panel
  const guideO = useTransform(progress, [0.36, 0.43, 0.6, 0.68], [0, 1, 1, 0]);
  const guideY = useTransform(progress, [0.36, 0.68], [36, -28]);

  // Phase 3 — review panel, streak, done
  const reviewO = useTransform(progress, [0.66, 0.74], [0, 1]);
  const reviewX = useTransform(progress, [0.66, 0.76], [120, 0]);
  const streakO = useTransform(progress, [0.8, 0.85], [0, 1]);
  const streakY = useTransform(progress, [0.8, 0.85], [14, 0]);
  const doneO = useTransform(progress, [0.88, 0.93], [0, 1]);
  const doneScale = useTransform(progress, [0.88, 0.95], [0.8, 1]);

  // Stage status chip crossfades
  const st1 = useTransform(progress, [0, 0.3, 0.36], [1, 1, 0]);
  const st2 = useTransform(progress, [0.36, 0.42, 0.6, 0.66], [0, 1, 1, 0]);
  const st3 = useTransform(progress, [0.66, 0.72], [0, 1]);

  const hintO = useTransform(progress, [0, 0.05], [1, 0]);
  const stageScale = useTransform(progress, [0, 0.12], [0.97, 1]);

  return (
    <div ref={wrapRef} style={{ height: "320vh" }} className="relative">
      <div className="sticky top-0 h-screen flex items-center overflow-hidden">
        <div className="mx-auto w-full max-w-6xl px-6">
          <div className="grid grid-cols-12 gap-12 items-center">

            {/* Left rail */}
            <div className="col-span-4">
              <p className="text-xs font-medium uppercase tracking-[0.2em] mb-3" style={{ color: S.primary }}>
                {t("landing.how.eyebrow")}
              </p>
              <h2 className="font-display text-3xl xl:text-4xl font-bold leading-tight mb-4" style={{ color: S.text }}>
                {t("landing.scrollStory.title")}
              </h2>
              <div className="relative mt-2">
                <div className="absolute left-[13px] top-4 bottom-4 w-px" style={{ background: S.border }} />
                <motion.div className="absolute left-[13px] top-4 bottom-4 w-px origin-top"
                  style={{ scaleY: lineScale, background: S.primary }} />
                <div className="pl-12">
                  {STEPS.map((_, i) => (
                    <StepItem key={i} progress={progress} index={i} />
                  ))}
                </div>
              </div>
            </div>

            {/* Stage — a drawing of the app, and only a drawing.
                Every panel in here is mounted at all times and faded in by
                scroll position, so all of them are in the document at every
                scroll position at once. The three status lines are the clearest
                case: one 176px box, three spans on `absolute inset-0`, told
                apart by nothing but an opacity. A reader listening rather than
                looking got "reading your notes…", "building your pack…" and
                "review scheduled" in a row, about the same window, before any
                of it had happened. Behind them came somebody else's account —
                a due queue of 8, 5 and 3, sixteen cards to review, a twelve-day
                streak, exam-ready — read out to a stranger with no packs, in
                whichever of the ten languages they arrived in.
                tests/pricing-truth.ts already lets `scrollStory.reviewCards`
                out of the rule against counting cards in landing copy because
                it is "a picture of the product, not a promise about it". This
                is the same sentence, kept for the half of the audience the
                picture never reached. What says what Stydra does is the rail to
                the left, in prose, and that stays read. */}
            <motion.div aria-hidden className="col-span-8" style={{ scale: stageScale }}>
              <div className="relative rounded-3xl overflow-hidden bg-grid"
                style={{ background: S.surface, border: `1px solid ${S.border}`, height: 560 }}>
                <div className="pointer-events-none absolute inset-0"
                  style={{ background: "radial-gradient(420px 280px at 50% 0%, color-mix(in srgb, var(--primary) 8%, transparent), transparent 70%)" }} />

                {/* Stage chrome */}
                <div className="relative flex items-center gap-3 px-5 py-3.5" style={{ borderBottom: `1px solid ${S.border}`, background: S.surface }}>
                  <div className="flex gap-1.5">
                    {[0, 1, 2].map((i) => (
                      <span key={i} className="h-2.5 w-2.5 rounded-full" style={{ background: S.border }} />
                    ))}
                  </div>
                  <span className="text-xs font-medium" style={{ color: S.muted }}>stydra</span>
                  <div className="ml-auto relative h-5 w-44">
                    {[
                      { o: st1, label: t("landing.scrollStory.reading"), glyph: "" },
                      { o: st2, label: t("landing.scrollStory.building"), glyph: "" },
                      { o: st3, label: t("landing.scrollStory.scheduled"), glyph: " ✓" },
                    ].map((s, i) => (
                      <motion.span key={i} style={{ opacity: s.o, color: i === 2 ? S.primary : S.muted }}
                        className="absolute inset-0 text-right text-[11px] font-mono leading-5">
                        {s.label}<span aria-hidden>{s.glyph}</span>
                      </motion.span>
                    ))}
                  </div>
                </div>

                {/* ── Phase 1: the notes ── */}
                <motion.div style={{ opacity: notesOpacity, y: notesY, scale: notesScale, willChange: "transform" }}
                  className="absolute left-1/2 top-[16%] w-[340px] -translate-x-1/2">
                  <div className="rounded-2xl p-5 shadow-2xl" style={{ background: S.bg, border: `1px solid ${S.border}` }}>
                    <p className="text-[10px] font-medium uppercase tracking-wider mb-3" style={{ color: S.muted }}>{t("landing.scrollStory.notesFile")}</p>
                    {["w-full", "w-11/12", "w-full", "w-3/4", "w-5/6", "w-2/3"].map((w, i) => (
                      <div key={i} className={`h-2 ${w} rounded-full mb-2.5`} style={{ background: S.border }} />
                    ))}
                  </div>
                </motion.div>
                <motion.div style={{ opacity: chipPdfO, y: chipPdfY }}
                  className="absolute left-[12%] top-[30%] flex items-center gap-2 rounded-full px-3.5 py-2 shadow-xl"
                  >
                  <span className="absolute inset-0 rounded-full" style={{ background: S.bg, border: `1px solid ${S.border}` }} />
                  <FilePdf aria-hidden size={14} color="var(--primary)" className="relative" />
                  <span className="relative text-xs font-medium" style={{ color: S.text }}>chapter-12.pdf</span>
                </motion.div>
                <motion.div style={{ opacity: chipYtO, y: chipYtY }}
                  className="absolute right-[10%] top-[48%] flex items-center gap-2 rounded-full px-3.5 py-2 shadow-xl">
                  <span className="absolute inset-0 rounded-full" style={{ background: S.bg, border: `1px solid ${S.border}` }} />
                  <YoutubeLogo aria-hidden size={14} color="var(--primary)" className="relative" />
                  <span className="relative text-xs font-medium" style={{ color: S.text }}>{t("landing.scrollStory.chipYt")}</span>
                </motion.div>

                {/* ── Phase 2: flashcards fan out ── */}
                {[
                  { q: t("landing.scrollStory.c1q"), a: t("landing.scrollStory.c1a") },
                  { q: t("landing.scrollStory.c2q"), a: t("landing.scrollStory.c2a") },
                  { q: t("landing.scrollStory.c3q"), a: t("landing.scrollStory.c3a") },
                  { q: t("landing.scrollStory.c4q"), a: t("landing.scrollStory.c4a") },
                ].map((c, i) => (
                  <FlyingCard key={i} progress={progress} index={i} q={c.q} a={c.a} />
                ))}

                <motion.div style={{ opacity: guideO, y: guideY }}
                  className="absolute left-1/2 -ml-[150px] bottom-[9%] w-[300px] rounded-2xl p-4"
                >
                  <span className="absolute inset-0 rounded-2xl" style={{ background: S.bg, border: `1px solid ${S.border}` }} />
                  <p className="relative text-[10px] font-medium uppercase tracking-wider mb-2.5" style={{ color: S.primary }}>{t("landing.scrollStory.studyGuide")}</p>
                  {[["01", "w-10/12"], ["02", "w-8/12"], ["03", "w-9/12"]].map(([n, w]) => (
                    <div key={n} className="relative flex items-center gap-3 mb-2">
                      <span className="text-[10px] font-mono font-bold" style={{ color: S.primary }}>{n}</span>
                      <div className={`h-1.5 ${w} rounded-full`} style={{ background: TINT, border: `1px solid ${S.border}` }} />
                    </div>
                  ))}
                </motion.div>

                {/* ── Phase 3: the review system ── */}
                <motion.div style={{ opacity: reviewO, x: reviewX, willChange: "transform" }}
                  className="absolute right-[7%] top-[24%] w-60 rounded-2xl p-4 shadow-2xl">
                  <span className="absolute inset-0 rounded-2xl" style={{ background: S.bg, border: `1px solid ${TINT_BORDER}` }} />
                  <p className="relative text-[10px] font-medium uppercase tracking-wider mb-3" style={{ color: S.muted }}>{t("landing.scrollStory.dueToday")}</p>
                  {[[t("landing.scrollStory.rev1"), "8"], [t("landing.scrollStory.rev2"), "5"], [t("landing.scrollStory.rev3"), "3"]].map(([label, n]) => (
                    <div key={label} className="relative flex items-center justify-between py-2" style={{ borderTop: `1px solid ${S.border}` }}>
                      <span className="text-xs" style={{ color: S.text }}>{label}</span>
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded" style={{ background: TINT, color: S.primary }}>{n}</span>
                    </div>
                  ))}
                  <div className="relative mt-3 rounded-lg py-2 text-center text-xs font-semibold"
                    style={{ background: S.primary, color: S.primaryDark }}>
                    {t("landing.scrollStory.reviewCards")}
                  </div>
                </motion.div>

                <motion.div style={{ opacity: streakO, y: streakY }}
                  className="absolute right-[12%] bottom-[14%] flex items-center gap-2 rounded-full px-3.5 py-2 shadow-xl">
                  <span className="absolute inset-0 rounded-full" style={{ background: S.bg, border: `1px solid ${S.border}` }} />
                  <Flame aria-hidden size={14} weight="fill" color="var(--primary)" className="relative" />
                  <span className="relative text-xs font-medium" style={{ color: S.text }}>{t("landing.scrollStory.streak12")}</span>
                </motion.div>

                <motion.div style={{ opacity: doneO, scale: doneScale }}
                  className="absolute left-[10%] bottom-[12%] flex items-center gap-2.5 rounded-2xl px-4 py-3 shadow-2xl">
                  <span className="absolute inset-0 rounded-2xl" style={{ background: TINT, border: `1px solid ${TINT_BORDER}` }} />
                  <Check aria-hidden size={16} weight="bold" color="var(--primary)" className="relative" />
                  <span className="relative text-sm font-semibold" style={{ color: S.text }}>{t("landing.scrollStory.examReady")}</span>
                </motion.div>
              </div>
            </motion.div>
          </div>

          {/* Scroll hint */}
          <motion.div style={{ opacity: hintO }}
            className="absolute bottom-8 left-1/2 -translate-x-1/2 flex items-center gap-2">
            <CaretDown aria-hidden size={14} color="var(--muted)" className="animate-bounce" />
            <span className="text-xs" style={{ color: S.muted }}>{t("landing.scrollStory.keepScrolling")}</span>
          </motion.div>
        </div>
      </div>
    </div>
  );
}
