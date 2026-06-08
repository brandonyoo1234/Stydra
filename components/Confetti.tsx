"use client";

import { useEffect, useRef } from "react";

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

    // Respect reduced motion — just call onDone without animating.
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      onDone?.();
      return;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = window.innerWidth * dpr;
    canvas.height = window.innerHeight * dpr;
    ctx.scale(dpr, dpr);
    const W = window.innerWidth;
    const H = window.innerHeight;

    const palette = colors ?? ["#10B981", "#34D399", "#86EFAC", "#FBBF24", "#60A5FA", "#F472B6", "#FFFFFF"];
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
  return <canvas ref={canvasRef} className="fixed inset-0 z-[100] pointer-events-none" aria-hidden />;
}
