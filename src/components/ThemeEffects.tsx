// Theme background effects (2026-12-10 premium theme system).
// ONE decorative layer per theme, rendered by EffectsProvider behind the
// UI (fixed inset-0, z-[1], pointer-events none — same stacking as the
// sakura layer). Two kinds of effect:
//  - CSS layers (.fx-* in themes.css): grain, sunlight, aura, grid,
//    waves, moon, clouds, mist — cheap, no JS.
//  - Canvas particles: stars, snow, embers, fireflies, gold, red — one
//    small canvas, pre-rendered nothing (plain circles), counts scaled
//    down on small screens, paused when the tab is hidden.
// Petals + branches are NOT here — the existing SakuraRain / SakuraBranch
// canvases render those (gated by theme in EffectsProvider).
// Gated by the stored preferences: the "Sakura petals" setting is the
// master decorative-effects switch, and an explicit "Reduce effects" ON
// hides the layer. OS-level prefers-reduced-motion renders one still
// frame (same pattern as SakuraRain).
"use client";
import { useEffect, useRef } from "react";
import { usePreferences } from "@/lib/preferences";
import { getTheme, type CanvasEffect } from "@/lib/themes";

type Particle = {
  x: number; y: number; size: number; vy: number; vx: number;
  swayAmp: number; swayFreq: number; phase: number;
  alpha: number; alphaBase: number; color: string; twinkle: boolean;
};

interface ParticleCfg {
  count: number; colors: string[]; size: [number, number];
  vy: [number, number]; vx: [number, number];
  sway: number; twinkle: boolean; alpha: [number, number];
}

const CANVAS_CONFIGS: Record<CanvasEffect, ParticleCfg> = {
  stars: { count: 90, colors: ["#ffffff", "#D8B4FE", "#f5f0e3"], size: [1, 2.2], vy: [0, 0.08], vx: [-0.03, 0.03], sway: 0, twinkle: true, alpha: [0.3, 1] },
  snow: { count: 70, colors: ["#ffffff"], size: [2, 4.5], vy: [0.4, 1.2], vx: [-0.2, 0.2], sway: 24, twinkle: false, alpha: [0.5, 0.95] },
  embers: { count: 45, colors: ["#F97316", "#FBC078", "#ef4444"], size: [1.5, 3.5], vy: [-1.1, -0.4], vx: [-0.25, 0.25], sway: 18, twinkle: true, alpha: [0.4, 1] },
  fireflies: { count: 30, colors: ["#D5E8B9", "#bef264", "#f5f0e3"], size: [1.5, 3], vy: [-0.15, 0.15], vx: [-0.2, 0.2], sway: 30, twinkle: true, alpha: [0.2, 1] },
  gold: { count: 50, colors: ["#D4AF37", "#F8E9C5", "#f59e0b"], size: [1.5, 3.5], vy: [0.08, 0.35], vx: [-0.1, 0.1], sway: 16, twinkle: true, alpha: [0.35, 0.95] },
  red: { count: 40, colors: ["#FF788F", "#C92848", "#f2a0bc"], size: [1.5, 3.5], vy: [-0.35, -0.1], vx: [-0.15, 0.15], sway: 20, twinkle: true, alpha: [0.35, 0.95] },
};

const CSS_LAYERS: Record<string, string[]> = {
  grain: ["fx-grain", "fx-vignette"],
  sunlight: ["fx-sunlight"],
  aura: ["fx-aura"],
  grid: ["fx-grid"],
  waves: ["fx-waves", "fx-waves-2"],
  moon: ["fx-moon"],
  clouds: ["fx-clouds"],
  mist: ["fx-mist"],
};

export default function ThemeEffects() {
  const prefs = usePreferences();
  const theme = getTheme(prefs.theme);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cfg = theme.effect.canvas ? CANVAS_CONFIGS[theme.effect.canvas] : null;
  const cssLayers = theme.effect.css ? CSS_LAYERS[theme.effect.css] ?? [] : [];
  // Master decorative-effects switch (the "Sakura petals" setting) +
  // explicit "Reduce effects" ON hide the layer entirely.
  const enabled = prefs.petals && !prefs.reduceExplicit && (!!cfg || cssLayers.length > 0);

  useEffect(() => {
    if (!cfg) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let w = 0, h = 0, raf = 0, running = true;
    let parts: Particle[] = [];

    const make = (initial: boolean): Particle => {
      const [s0, s1] = cfg.size;
      const [v0, v1] = cfg.vy;
      const [u0, u1] = cfg.vx;
      const [a0, a1] = cfg.alpha;
      return {
        x: Math.random() * w,
        y: initial ? Math.random() * h : (v1 < 0 ? h + 10 : -10),
        size: s0 + Math.random() * (s1 - s0),
        vy: v0 + Math.random() * (v1 - v0),
        vx: u0 + Math.random() * (u1 - u0),
        swayAmp: Math.random() * cfg.sway,
        swayFreq: (Math.PI * 2) / (2500 + Math.random() * 3000),
        phase: Math.random() * Math.PI * 2,
        alpha: a0 + Math.random() * (a1 - a0),
        alphaBase: a0 + Math.random() * (a1 - a0),
        color: cfg.colors[Math.floor(Math.random() * cfg.colors.length)],
        twinkle: cfg.twinkle,
      };
    };

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // Mobile performance: fewer particles on small screens.
      const scale = w <= 480 ? 0.45 : w <= 820 ? 0.7 : 1;
      const count = Math.max(12, Math.round(cfg.count * scale));
      parts = Array.from({ length: count }, () => make(true));
      canvas.setAttribute("data-particle-count", String(count));
      canvas.setAttribute("data-particle-effect", theme.effect.canvas ?? "");
    };

    const draw = (t: number) => {
      ctx.clearRect(0, 0, w, h);
      for (const p of parts) {
        const a = p.twinkle ? p.alphaBase * (0.55 + 0.45 * Math.sin(t * 0.002 + p.phase)) : p.alpha;
        ctx.globalAlpha = Math.max(0.05, Math.min(1, a));
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x + Math.sin(t * p.swayFreq + p.phase) * p.swayAmp, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };

    const tick = () => {
      if (!running) return;
      const t = performance.now();
      for (const p of parts) {
        p.y += p.vy;
        p.x += p.vx;
        if (p.vy > 0 && p.y > h + 12) { Object.assign(p, make(false)); }
        else if (p.vy < 0 && p.y < -12) { Object.assign(p, make(false)); }
        else if (p.vy === 0 && (p.x < -12 || p.x > w + 12)) { Object.assign(p, make(false)); }
      }
      draw(t);
      raf = requestAnimationFrame(tick);
    };

    const onVisibility = () => {
      if (document.hidden) { running = false; cancelAnimationFrame(raf); }
      else if (!reduced) { running = true; raf = requestAnimationFrame(tick); }
    };

    resize();
    window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", onVisibility);
    if (reduced) draw(performance.now());
    else raf = requestAnimationFrame(tick);
    return () => {
      running = false;
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", onVisibility);
    };
    // Re-run when the canvas effect or the enabled gate changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg?.count, theme.effect.canvas, enabled]);

  if (!enabled) return null;
  return (
    <div aria-hidden="true" data-testid="theme-effects" data-theme-effect={theme.effect.canvas ?? theme.effect.css ?? "none"} className="pointer-events-none fixed inset-0 z-[1]">
      {cssLayers.map((c) => <div key={c} className={`sdx-fx ${c}`} />)}
      {cfg && <canvas ref={canvasRef} data-testid="theme-effects-canvas" className="pointer-events-none fixed inset-0" />}
    </div>
  );
}
