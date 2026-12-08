"use client";
import { useEffect, useRef } from "react";
import { usePreferences } from "@/lib/preferences";

// Full-page anime atmosphere for the homepage: falling pink sakura petals
// drifting and swaying, plus fine rain streaks, drawn on one lightweight
// canvas. pointer-events: none, so it never blocks clicks. It respects
// prefers-reduced-motion (renders a few still petals, no animation) and
// pauses when the tab is hidden.
//
// It is also gated by the stored display preferences (lib/preferences):
// the "Sakura petals" setting turns it off entirely, and "Reduce effects"
// turns it off too. The homepage renders its own instance; EffectsProvider
// renders one on every other route — never both on the same page.
type Petal = {
  x: number; y: number; size: number; speed: number; sway: number;
  swaySpeed: number; phase: number; rot: number; rotSpeed: number;
  color: string; alpha: number;
};
type Drop = { x: number; y: number; len: number; speed: number; alpha: number };

const PETAL_COLORS = ["#F9A8D4", "#F472B6", "#EC4899", "#FBCFE8", "#F5D0FE"];

function drawPetal(ctx: CanvasRenderingContext2D, p: Petal) {
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(p.rot);
  ctx.globalAlpha = p.alpha;
  ctx.fillStyle = p.color;
  // Five soft petals around a centre — a simple sakura blossom.
  for (let i = 0; i < 5; i++) {
    ctx.save();
    ctx.rotate((i * Math.PI * 2) / 5);
    ctx.beginPath();
    ctx.ellipse(0, -p.size * 0.55, p.size * 0.32, p.size * 0.62, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.beginPath();
  ctx.arc(0, 0, p.size * 0.16, 0, Math.PI * 2);
  ctx.fillStyle = "#FDE68A";
  ctx.fill();
  ctx.restore();
}

export default function SakuraRain({ className = "pointer-events-none fixed inset-0 z-[1]" }: { className?: string } = {}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const prefs = usePreferences();
  const enabled = prefs.petals && !prefs.reduce;

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let w = 0;
    let h = 0;
    let raf = 0;
    let petals: Petal[] = [];
    let drops: Drop[] = [];
    let running = true;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const petalCount = Math.min(42, Math.max(18, Math.floor(w / 32)));
      petals = Array.from({ length: petalCount }, (_, i) => ({
        x: Math.random() * w,
        y: Math.random() * h,
        size: 6 + Math.random() * 9,
        speed: 0.35 + Math.random() * 0.75,
        sway: 18 + Math.random() * 34,
        swaySpeed: 0.004 + Math.random() * 0.008,
        phase: Math.random() * Math.PI * 2,
        rot: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 0.012,
        color: PETAL_COLORS[i % PETAL_COLORS.length],
        alpha: 0.45 + Math.random() * 0.45,
      }));
      const dropCount = Math.min(80, Math.max(30, Math.floor(w / 18)));
      drops = Array.from({ length: dropCount }, () => ({
        x: Math.random() * w,
        y: Math.random() * h,
        len: 10 + Math.random() * 16,
        speed: 5 + Math.random() * 6,
        alpha: 0.05 + Math.random() * 0.09,
      }));
    };

    const tick = () => {
      if (!running) return;
      ctx.clearRect(0, 0, w, h);
      const t = performance.now();
      // Rain: thin, fast, very faint pink-white streaks.
      ctx.lineWidth = 1;
      for (const d of drops) {
        ctx.strokeStyle = `rgba(249, 168, 212, ${d.alpha})`;
        ctx.beginPath();
        ctx.moveTo(d.x, d.y);
        ctx.lineTo(d.x - 2, d.y + d.len);
        ctx.stroke();
        d.y += d.speed;
        d.x -= 0.4;
        if (d.y > h + d.len) {
          d.y = -d.len;
          d.x = Math.random() * (w + 40);
        }
      }
      // Sakura petals: fall, sway side to side, slowly spin.
      for (const p of petals) {
        p.y += p.speed;
        p.rot += p.rotSpeed;
        const x = p.x + Math.sin(t * p.swaySpeed + p.phase) * p.sway;
        drawPetal(ctx, { ...p, x });
        if (p.y > h + 24) {
          p.y = -24;
          p.x = Math.random() * w;
        }
      }
      raf = requestAnimationFrame(tick);
    };

    const onVisibility = () => {
      if (document.hidden) {
        running = false;
        cancelAnimationFrame(raf);
      } else if (!reduced) {
        running = true;
        raf = requestAnimationFrame(tick);
      }
    };

    resize();
    window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", onVisibility);
    if (reduced) {
      // Still frame: petals + rain once, no motion.
      ctx.clearRect(0, 0, w, h);
      for (const d of drops) {
        ctx.strokeStyle = `rgba(249, 168, 212, ${d.alpha})`;
        ctx.beginPath();
        ctx.moveTo(d.x, d.y);
        ctx.lineTo(d.x - 2, d.y + d.len);
        ctx.stroke();
      }
      for (const p of petals) drawPetal(ctx, p);
    } else {
      raf = requestAnimationFrame(tick);
    }
    return () => {
      running = false;
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [enabled]); // Re-run when the petals setting flips: the canvas only exists while enabled.

  return enabled ? (
    <canvas
      ref={ref}
      aria-hidden="true"
      className={className}
    />
  ) : null;
}
