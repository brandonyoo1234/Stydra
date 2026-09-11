"use client";

import { useRef } from "react";
import { motion, useScroll, useSpring, useTransform, type MotionValue } from "motion/react";
import { S } from "@/lib/theme-tokens";
import { useI18n } from "@/app/language-provider";
import { Icon } from "@/components/Icon";

const TINT = "color-mix(in srgb, var(--primary) 10%, transparent)";
const TINT_BORDER = "color-mix(in srgb, var(--primary) 35%, transparent)";

// The words are `landing.scrollStory.step1Title` and friends — these three
// carried an English copy of them that nothing had read since the rail was
// translated, which is a second place to edit and only one of them ships.
const STEPS = [
  { n: "01", icon: "doc" },
  { n: "02", icon: "bolt" },
  { n: "03", icon: "calendar" },
] as const;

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
  return (
    <div className="relative flex gap-5 py-6">
      {/* A tint, which is a background every theme's text is already checked
          against, and nothing a screen reader should stop at. */}
      <motion.span aria-hidden style={{ opacity: active, background: TINT }}
        className="absolute -inset-x-3 inset-y-2 rounded-xl" />
      <span className="relative mono text-xs leading-6 w-6 shrink-0" style={{ color: S.muted }}>
        {STEPS[index].n}
      </span>
      <div className="relative">
        {/* `items-start` and not `items-center`, because the title wraps. In
            French step 3 is "Révisez jusqu'à ce que ça reste" and runs to two
            lines, and centring put the icon beside the second one, level with
            nothing. The 5px is half the difference between the 28px line box
            of `text-lg` and the 17px glyph, so the icon sits on the optical
            centre of the first line in every language and whether it wraps or
            not. */}
        <div className="flex items-start gap-2 mb-1.5">
          <Icon name={STEPS[index].icon} aria-hidden size={17} color="var(--primary)" className="mt-[5px]" />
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
  // Four 176px cards do not fit across a 720px stage in one row, and the old
  // single-row fan did not admit it: it set their centres 114px apart, so each
  // card covered 62px of the one before and three of the four questions were
  // cut mid-word — "What is the powerh", "Where does glycol", "Products of
  // light" over the top of them. A fan may overlap when the cards behind show
  // an edge and the one in front is whole; this overlapped by the one amount
  // that shows most of a word and none of its ending, which reads as a bug
  // rather than as a stack of cards.
  //
  // Two rows, offset by half a card so no two of them share a column. It also
  // fills the middle of the stage, which the single row left empty above the
  // study guide.
  //
  // The gaps are what keep every word: 182px and 188px between the two cards
  // that share a row, against a card 176px wide; and 114px between the rows,
  // against a card 77px tall in English and about 107px at its tallest, which
  // is three lines of question over two of answer — where German lands.
  const fanX = [-143, 39, -45, 143][index];
  const fanY = [-70, -84, 44, 30][index];
  const fanR = [-5, 4, -4, 6][index];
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
      className="absolute left-1/2 top-[34%] w-44 -ml-22 rounded-xl p-3.5">
      {/* Balanced, because French and Spanish put a space in front of the
          question mark and a plain wrap gave it a line to itself: "Où se
          déroule la glycolyse" and then, alone, "?". Balancing the two lines
          moves a word down instead. No string changes, which matters while the
          landing copy is frozen for the destination split. */}
      <p className="text-[11px] font-medium leading-snug mb-1 text-balance" style={{ color: S.text }}>{q}</p>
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
  const notesOpacity = useTransform(progress, [0, 0.3, 0.38], [1, 1, 0]);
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
              <h2 className="font-display text-3xl xl:text-[2.5rem] font-bold leading-[1.1] mb-6" style={{ color: S.text }}>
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
              <div className="relative overflow-hidden"
                style={{ background: S.surface, border: `1px solid ${S.border}`, height: 560, borderRadius: "var(--r-panel)" }}>

                {/* Stage chrome */}
                <div className="relative flex items-center gap-3 px-5 py-3.5" style={{ borderBottom: `1px solid ${S.border}`, background: S.surface }}>
                  <span className="mono text-[11px]" style={{ color: S.muted }}>stydra</span>
                  <div className="ml-auto relative h-5 w-44">
                    {[
                      { o: st1, label: t("landing.scrollStory.reading"), done: false },
                      { o: st2, label: t("landing.scrollStory.building"), done: false },
                      { o: st3, label: t("landing.scrollStory.scheduled"), done: true },
                    ].map((s, i) => (
                      <motion.span key={i} style={{ opacity: s.o, color: i === 2 ? S.primary : S.muted }}
                        className="absolute inset-0 text-right text-[11px] font-mono leading-5">
                        {s.label}{s.done && <Icon name="check" size={11} weight={2.5} className="ml-1" />}
                      </motion.span>
                    ))}
                  </div>
                </div>

                {/* ── Phase 1: the notes ── */}
                <motion.div style={{ opacity: notesOpacity, y: notesY, scale: notesScale, willChange: "transform" }}
                  className="absolute left-1/2 top-[16%] w-[340px] -translate-x-1/2">
                  <div className="rounded-xl p-5" style={{ background: S.bg, border: `1px solid ${S.border}` }}>
                    <p className="label mb-3">{t("landing.scrollStory.notesFile")}</p>
                    {["w-full", "w-11/12", "w-full", "w-3/4", "w-5/6", "w-2/3"].map((w, i) => (
                      <div key={i} className={`h-2 ${w} rounded-full mb-2.5`} style={{ background: S.border }} />
                    ))}
                  </div>
                </motion.div>
                <motion.div style={{ opacity: chipPdfO, y: chipPdfY }}
                  className="absolute left-[12%] top-[30%] flex items-center gap-2 rounded-lg px-3 py-1.5">
                  <span className="absolute inset-0 rounded-lg" style={{ background: S.bg, border: `1px solid ${S.border}` }} />
                  <Icon name="filePdf" aria-hidden size={14} color="var(--primary)" className="relative" />
                  <span className="relative text-xs font-medium" style={{ color: S.text }}>chapter-12.pdf</span>
                </motion.div>
                <motion.div style={{ opacity: chipYtO, y: chipYtY }}
                  className="absolute right-[10%] top-[48%] flex items-center gap-2 rounded-lg px-3 py-1.5">
                  <span className="absolute inset-0 rounded-lg" style={{ background: S.bg, border: `1px solid ${S.border}` }} />
                  <Icon name="youtube" aria-hidden size={14} color="var(--primary)" className="relative" />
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
                  className="absolute left-1/2 -ml-[150px] bottom-[9%] w-[300px] rounded-xl p-4">
                  <span className="absolute inset-0 rounded-xl" style={{ background: S.bg, border: `1px solid ${S.border}` }} />
                  <p className="relative label mb-2.5" style={{ color: S.primary }}>{t("landing.scrollStory.studyGuide")}</p>
                  {[["01", "w-10/12"], ["02", "w-8/12"], ["03", "w-9/12"]].map(([n, w]) => (
                    <div key={n} className="relative flex items-center gap-3 mb-2">
                      <span className="text-[10px] font-mono" style={{ color: S.muted }}>{n}</span>
                      <div className={`h-1.5 ${w} rounded-full`} style={{ background: TINT, border: `1px solid ${S.border}` }} />
                    </div>
                  ))}
                </motion.div>

                {/* ── Phase 3: the review system ── */}
                <motion.div style={{ opacity: reviewO, x: reviewX, willChange: "transform" }}
                  className="absolute right-[7%] top-[24%] w-60 rounded-xl p-4">
                  <span className="absolute inset-0 rounded-xl" style={{ background: S.bg, border: `1px solid ${TINT_BORDER}` }} />
                  <p className="relative label mb-3">{t("landing.scrollStory.dueToday")}</p>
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
                  className="absolute right-[12%] bottom-[14%] flex items-center gap-2 rounded-lg px-3 py-1.5">
                  <span className="absolute inset-0 rounded-lg" style={{ background: S.bg, border: `1px solid ${S.border}` }} />
                  <Icon name="flame" weight={2.5} aria-hidden size={14} color="var(--primary)" className="relative" />
                  <span className="relative text-xs font-medium" style={{ color: S.text }}>{t("landing.scrollStory.streak12")}</span>
                </motion.div>

                <motion.div style={{ opacity: doneO, scale: doneScale }}
                  className="absolute left-[10%] bottom-[12%] flex items-center gap-2.5 rounded-xl px-4 py-3">
                  <span className="absolute inset-0 rounded-xl" style={{ background: TINT, border: `1px solid ${TINT_BORDER}` }} />
                  <Icon name="check" weight={2.25} aria-hidden size={16} color="var(--primary)" className="relative" />
                  <span className="relative text-sm font-semibold" style={{ color: S.text }}>{t("landing.scrollStory.examReady")}</span>
                </motion.div>
              </div>
            </motion.div>
          </div>

          {/* Scroll hint */}
          <motion.div style={{ opacity: hintO }}
            className="absolute bottom-8 left-1/2 -translate-x-1/2 flex items-center gap-2">
            <Icon name="chevronDown" aria-hidden size={14} color="var(--muted)" />
            <span className="text-xs" style={{ color: S.muted }}>{t("landing.scrollStory.keepScrolling")}</span>
          </motion.div>
        </div>
      </div>
    </div>
  );
}
