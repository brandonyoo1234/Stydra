"use client";

import { useEffect, useRef } from "react";

import { prefersReducedMotion } from "@/lib/reduced-motion";

/**
 * Dependency-free canvas confetti burst. Renders nothing until `fire` is true,
 * then plays a single burst and calls `onDone`. Respects reduced-motion.
 */
export function Confetti({
  fire,
  onDone,
  colors,
}: {
  fire: boolean;
  onDone?: () => void;
  colors?: string[];
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!fire) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx2d = canvas.getContext("2d");
    if (!ctx2d) return;
    const ctx = ctx2d; // non-null binding preserved inside the animation closure

    // Respect reduced motion — just call onDone without animating. Through
    // lib/reduced-motion.ts, which is where that question is spelled now; the
    // copy that used to be here answered by throwing on a browser with no
    // matchMedia, and being one of two spellings is how the landing page's reel
    // came to be a third that never asked at all.
    if (prefersReducedMotion()) {
      onDone?.();
      return;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = window.innerWidth * dpr;
    canvas.height = window.innerHeight * dpr;
    ctx.scale(dpr, dpr);
    const W = window.innerWidth;
    const H = window.innerHeight;

    // Canvas takes colours, not custom properties, so the two theme ones are
    // read off <html> at burst time. The default palette used to lead with
    // #10B981 and #86EFAC — forest's primary and accent, written out by hand —
    // so every celebration in the app was green, including the four themes
    // that are not. :root carries forest, so these always resolve to something.
    const themed = ["--primary", "--accent"]
      .map((p) => getComputedStyle(document.documentElement).getPropertyValue(p).trim())
      .filter(Boolean);
    // No hardcoded fallback for those two: writing one down is the bug. :root
    // carries forest, so the only way they come back empty is globals.css not
    // loading at all, and then the burst is the four fixed ones — which still
    // reads as a burst. The four stay fixed because a burst wants to be a
    // rainbow, and two shades of one hue plus white is not one.
    const palette = colors ?? [...themed, "#FBBF24", "#60A5FA", "#F472B6", "#FFFFFF"];
    const N = 160;

    // Two launch points (left-ish and right-ish) for a fuller burst.
    const parts = Array.from({ length: N }, (_, i) => {
      const fromLeft = i % 2 === 0;
      const originX = fromLeft ? W * 0.3 : W * 0.7;
      const angle = (fromLeft ? -1 : 1) * (Math.random() * 0.5) - Math.PI / 2;
      const speed = 9 + Math.random() * 11;
      return {
        x: originX,
        y: H * 0.42,
        vx: Math.cos(angle) * speed + (Math.random() - 0.5) * 4,
        vy: Math.sin(angle) * speed,
        g: 0.28 + Math.random() * 0.16,
        size: 6 + Math.random() * 7,
        rot: Math.random() * Math.PI,
        vr: (Math.random() - 0.5) * 0.35,
        color: palette[Math.floor(Math.random() * palette.length)],
      };
    });

    let raf = 0;
    let t = 0;
    const LIFE = 180;

    function frame() {
      t++;
      ctx.clearRect(0, 0, W, H);
      for (const p of parts) {
        p.vy += p.g;
        p.vx *= 0.99;
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vr;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.globalAlpha = Math.max(0, 1 - t / LIFE);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.55);
        ctx.restore();
      }
      if (t < LIFE) {
        raf = requestAnimationFrame(frame);
      } else {
        ctx.clearRect(0, 0, W, H);
        onDone?.();
      }
    }
    frame();

    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fire]);

  if (!fire) return null;
  // `h-full w-full`, because `inset-0` does not size a canvas. An absolutely
  // positioned *replaced* element with `left: 0; right: 0` and `width: auto`
  // takes its intrinsic width — for a canvas, its `width` attribute — rather
  // than stretching to its containing block. That attribute is set to
  // `innerWidth * dpr` a few lines up, so on any 2x phone the element laid
  // itself out at 640x1624 CSS pixels over a 320x812 screen: the buffer mapped
  // to CSS pixels one for one, the burst drew at twice its size, and the right
  // half of every celebration in the app was off the side of the screen. At
  // dpr 1 the attribute happens to equal the viewport, which is why a desktop
  // never showed it. Sized here, the buffer is the viewport again in the
  // coordinates `ctx.scale(dpr, dpr)` already assumes.
  return <canvas ref={canvasRef} className="fixed inset-0 h-full w-full z-[100] pointer-events-none" aria-hidden />;
}
