"use client";

import { useRef } from "react";
import { useScroll, useSpring, useTransform, type MotionValue } from "motion/react";
import { MOTION_KIT } from "@/components/motion-kit";
import {
  STEP_RANGES,
  StoryView,
  TRACKS,
  cardTracks,
  type CardValues,
  type StoryValues,
  type Track,
} from "@/components/ScrollStory";

/**
 * The scroll story's animated half: the same drawing as components/ScrollStory.tsx,
 * with every value tied to the scroll. Reached only through the `import()` of
 * components/motion-live.ts, so `motion` is never part of what `/` needs before
 * its links work.
 */
function useTrack(progress: MotionValue<number>, tr: Track) {
  return useTransform(progress, tr.at, tr.to);
}

function useCard(progress: MotionValue<number>, index: number): CardValues {
  const c = cardTracks(index);
  return {
    opacity: useTrack(progress, c.opacity),
    x: useTrack(progress, c.x),
    y: useTrack(progress, c.y),
    rotate: useTrack(progress, c.rotate),
    scale: useTrack(progress, c.scale),
  };
}

export default function ScrollStoryMotion() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({
    target: wrapRef,
    offset: ["start start", "end end"],
  });
  // One spring-smoothed progress drives every element: keeps all values in
  // perfect sync (main-thread) and gives the scrub a cinematic eased feel.
  const progress = useSpring(scrollYProgress, { stiffness: 160, damping: 28, mass: 0.4 });

  const v: StoryValues = {
    lineScale: useTrack(progress, TRACKS.lineScale),
    notesOpacity: useTrack(progress, TRACKS.notesOpacity),
    notesY: useTrack(progress, TRACKS.notesY),
    notesScale: useTrack(progress, TRACKS.notesScale),
    chipPdfO: useTrack(progress, TRACKS.chipPdfO),
    chipPdfY: useTrack(progress, TRACKS.chipPdfY),
    chipYtO: useTrack(progress, TRACKS.chipYtO),
    chipYtY: useTrack(progress, TRACKS.chipYtY),
    guideO: useTrack(progress, TRACKS.guideO),
    guideY: useTrack(progress, TRACKS.guideY),
    reviewO: useTrack(progress, TRACKS.reviewO),
    reviewX: useTrack(progress, TRACKS.reviewX),
    streakO: useTrack(progress, TRACKS.streakO),
    streakY: useTrack(progress, TRACKS.streakY),
    doneO: useTrack(progress, TRACKS.doneO),
    doneScale: useTrack(progress, TRACKS.doneScale),
    st1: useTrack(progress, TRACKS.st1),
    st2: useTrack(progress, TRACKS.st2),
    st3: useTrack(progress, TRACKS.st3),
    hintO: useTrack(progress, TRACKS.hintO),
    stageScale: useTrack(progress, TRACKS.stageScale),
  };
  const cards = [useCard(progress, 0), useCard(progress, 1), useCard(progress, 2), useCard(progress, 3)];
  const steps = [
    useTransform(progress, STEP_RANGES[0].at, STEP_RANGES[0].opacity),
    useTransform(progress, STEP_RANGES[1].at, STEP_RANGES[1].opacity),
    useTransform(progress, STEP_RANGES[2].at, STEP_RANGES[2].opacity),
  ];

  return <StoryView K={MOTION_KIT} v={v} cards={cards} steps={steps} wrapRef={wrapRef} />;
}
