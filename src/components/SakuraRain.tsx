"use client";
import { useEffect, useRef } from "react";
import { usePreferences } from "@/lib/preferences";

// THE global sakura layer (EffectsProvider renders one instance on every
// route, including "/"): falling pink sakura petals drifting diagonally
// down-left with a sway and spin, plus fine rain streaks and a few
// twinkling sparkles, drawn on one lightweight canvas. This is the theme
// from Sumit's reference video — branches in the corners (SakuraBranch),
// petals falling across the whole screen, a few subtle sparkles — visible
// the moment you enter the site, on every page.
//
// Fall speed is ~1.5x the old rain ("thoda fast", graceful not frantic):
// blossoms 0.6–1.95 px/frame (was 0.4–1.3), leaves 0.45–1.2 px/frame
// (was 0.3–0.8) at 60fps, plus a gentle leftward drift like the video.
// pointer-events: none, so it never blocks clicks; z-[1] puts it above
// page backgrounds and hero art but below the navbar (z-50), menus
// (z-60/70) and modals (z-90/100).
//
// It is gated by the stored display preferences (lib/preferences): the
// "Sakura petals" setting turns it off entirely, and an explicit
// "Reduce effects" ON turns it off too. An OS-level prefers-reduced-motion
// (no explicit setting) renders a still frame — petals + sparkles drawn
// once, no animation loop — so the theme stays visible without moving.
// The loop also pauses when the tab is hidden. Lush by design: 28–90
// petals (desktop ~90, mobile ~28) at 0.65–1.0 alpha plus 45–110 faint
// rain streaks and ~8 sparkles, so the blossom rain is clearly visible,
// not a whisper.
//
// A share of the petals visibly falls FROM the corner sakura branches
// (see SakuraBranch.tsx — top-right and bottom-left): those petals spawn
// in the branch-tip zones and respawn there, so the fall reads as "leaves
// falling from the tree", not only random rain from the top edge. About a
// fifth of the falling shapes are small oval leaves (pale green / pink)
// mixed in with the blossom petals.
type Petal = {
  x: number; y: number; size: number; speed: number; vx: number; sway: number;
  swaySpeed: number; phase: number; rot: number; rotSpeed: number;
  color: string; alpha: number;
  origin: "top" | "tr" | "bl"; kind: "blossom" | "leaf";
};
type Drop = { x: number; y: number; len: number; speed: number; alpha: number };
/** Subtle 4-point star sparkles, like the reference video (a few near the
 * bottom-right, the rest scattered). They twinkle slowly; never flash. */
type Spark = { x: number; y: number; size: number; phase: number; speed: number };

/** Fall-speed multiplier vs the old rain — Sumit asked the leaves to
 * animate a bit faster ("thoda fast"): 1.5x, graceful not frantic. */
const FALL_SPEED = 1.5;

const PETAL_COLORS = ["#F9A8D4", "#F472B6", "#EC4899", "#FBCFE8", "#F5D0FE"];
const LEAF_COLORS = ["#B7E4C7", "#A8D5A2", "#F9A8D4"];

// Perf: each blossom is pre-rendered once per (colour, rounded size) to an
// offscreen sprite, so the hot loop is a cheap drawImage per petal instead
// of 5 ellipse paths per petal per frame (450+ path fills at 90 petals).
const spriteCache = new Map<string, HTMLCanvasElement>();
function blossomSprite(color: string, size: number): HTMLCanvasElement {
  const key = `${color}|${Math.round(size)}`;
  let s = spriteCache.get(key);
  if (s) return s;
  const half = Math.ceil(size * 1.2);
  s = document.createElement("canvas");
  s.width = half * 2;
  s.height = half * 2;
  const c = s.getContext("2d");
  if (c) {
    c.translate(half, half);
    c.fillStyle = color;
    for (let i = 0; i < 5; i++) {
      c.save();
      c.rotate((i * Math.PI * 2) / 5);
      c.beginPath();
      c.ellipse(0, -size * 0.55, size * 0.32, size * 0.62, 0, 0, Math.PI * 2);
      c.fill();
      c.restore();
    }
    c.beginPath();
    c.arc(0, 0, size * 0.16, 0, Math.PI * 2);
    c.fillStyle = "#FDE68A";
    c.fill();
  }
  spriteCache.set(key, s);
  return s;
}

function drawPetal(ctx: CanvasRenderingContext2D, p: Petal) {
  const sprite = p.kind === "leaf" ? leafSprite(p.color, p.size) : blossomSprite(p.color, p.size);
  const half = Math.ceil(p.size * 1.2);
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(p.rot);
  ctx.globalAlpha = p.alpha;
  ctx.drawImage(sprite, -half, -half);
  ctx.restore();
}

// One 4-point star sparkle (concave diamond): pale pink-white, twinkling
// via the caller's alpha. Slow and subtle, like the video's sparkles.
function drawSpark(ctx: CanvasRenderingContext2D, s: Spark, alpha: number) {
  const r = s.size;
  ctx.save();
  ctx.translate(s.x, s.y);
  ctx.globalAlpha = Math.max(0, Math.min(0.75, alpha));
  ctx.fillStyle = "#FBCFE8";
  ctx.beginPath();
  ctx.moveTo(0, -r);
  ctx.quadraticCurveTo(0, 0, r, 0);
  ctx.quadraticCurveTo(0, 0, 0, r);
  ctx.quadraticCurveTo(0, 0, -r, 0);
  ctx.quadraticCurveTo(0, 0, 0, -r);
  ctx.fill();
  ctx.restore();
}

// Leaves: a small pointed oval with a centre vein, pre-rendered like the
// blossoms so the hot loop stays a cheap drawImage.
const leafCache = new Map<string, HTMLCanvasElement>();
function leafSprite(color: string, size: number): HTMLCanvasElement {
  const key = `${color}|${Math.round(size)}`;
  let s = leafCache.get(key);
  if (s) return s;
  const half = Math.ceil(size * 1.2);
  s = document.createElement("canvas");
  s.width = half * 2;
  s.height = half * 2;
  const c = s.getContext("2d");
  if (c) {
    c.translate(half, half);
    c.fillStyle = color;
    // Pointed oval: two quadratic curves meeting at the tips.
    c.beginPath();
    c.moveTo(0, -size * 0.75);
    c.quadraticCurveTo(size * 0.55, -size * 0.1, 0, size * 0.75);
    c.quadraticCurveTo(-size * 0.55, -size * 0.1, 0, -size * 0.75);
    c.fill();
    c.strokeStyle = "rgba(0,0,0,0.18)";
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(0, -size * 0.6);
    c.lineTo(0, size * 0.6);
    c.stroke();
  }
  leafCache.set(key, s);
  return s;
}

export default function SakuraRain({ className = "pointer-events-none fixed inset-0 z-[1]" }: { className?: string } = {}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const prefs = usePreferences();
  // Petals setting OFF hides the layer; an explicit "Reduce effects" ON
  // hides it too. An OS-level prefers-reduced-motion (no explicit
  // setting) keeps the layer as a still frame — see `reduced` below.
  // The gate reads prefs.reduceExplicit (from the usePreferences
  // snapshot), NOT localStorage directly: a direct read during render
  // returns null on the client while SSR rendered the canvas, a
  // hydration mismatch React 19 does not clean up (SSR canvas stays
  // in the DOM, effect never runs). Snapshot-driven, hydration matches
  // SSR and the post-hydration snapshot re-render hides the layer —
  // the same path the petals-off toggle already takes.
  const enabled = prefs.petals && !prefs.reduceExplicit;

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
    let sparks: Spark[] = [];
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
      // Lush and clearly visible: 28–90 petals, scaled by viewport width
      // (desktop 1440px → 90, mobile 390px → 28), larger + more opaque.
      // Origins: ~22% spawn at the top-right branch tips, ~16% at the
      // bottom-left branch tips (same corner zones SakuraBranch draws in),
      // the rest fall from the top like before. ~18% of petals are leaves.
      const petalCount = Math.min(90, Math.max(28, Math.floor(w / 16)));
      const zoneW = Math.min(420, w * 0.38);
      const zoneH = Math.min(280, h * 0.32);
      const spawn = (origin: Petal["origin"]): { x: number; y: number } => {
        if (origin === "tr") return { x: w - zoneW + Math.random() * (zoneW - 20), y: Math.random() * zoneH * 0.8 };
        if (origin === "bl") return { x: Math.random() * zoneW, y: h - zoneH + Math.random() * zoneH * 0.8 };
        return { x: Math.random() * w, y: Math.random() * h };
      };
      petals = Array.from({ length: petalCount }, (_, i) => {
        const origin: Petal["origin"] = i < petalCount * 0.22 ? "tr" : i < petalCount * 0.38 ? "bl" : "top";
        const kind: Petal["kind"] = i % 11 < 2 ? "leaf" : "blossom";
        const { x, y } = spawn(origin);
        const leaf = kind === "leaf";
        return {
          x, y, origin, kind,
          size: leaf ? 6 + Math.random() * 6 : 8 + Math.random() * 11,
          // ~1.5x the old fall speed (blossom was 0.4–1.3, leaf 0.3–0.8),
          // plus a gentle leftward drift like the reference video.
          speed: (leaf ? 0.3 + Math.random() * 0.5 : 0.4 + Math.random() * 0.9) * FALL_SPEED,
          vx: leaf ? -(0.05 + Math.random() * 0.15) : -(0.08 + Math.random() * 0.22),
          sway: leaf ? 24 + Math.random() * 28 : 18 + Math.random() * 34,
          swaySpeed: 0.004 + Math.random() * 0.008,
          phase: Math.random() * Math.PI * 2,
          rot: Math.random() * Math.PI * 2,
          rotSpeed: (Math.random() - 0.5) * 0.014,
          color: leaf ? LEAF_COLORS[i % LEAF_COLORS.length] : PETAL_COLORS[i % PETAL_COLORS.length],
          alpha: 0.65 + Math.random() * 0.35,
        };
      });
      const dropCount = Math.min(110, Math.max(45, Math.floor(w / 13)));
      drops = Array.from({ length: dropCount }, () => ({
        x: Math.random() * w,
        y: Math.random() * h,
        len: 10 + Math.random() * 16,
        speed: 5 + Math.random() * 6,
        alpha: 0.10 + Math.random() * 0.12,
      }));
      // ~8 twinkling sparkles; two biased to the bottom-right quadrant
      // like the reference video, the rest scattered across the screen.
      sparks = Array.from({ length: 8 }, (_, i) => ({
        x: i < 2 ? w * (0.7 + Math.random() * 0.25) : Math.random() * w,
        y: i < 2 ? h * (0.7 + Math.random() * 0.25) : Math.random() * h,
        size: 3 + Math.random() * 4,
        phase: Math.random() * Math.PI * 2,
        speed: 0.0006 + Math.random() * 0.001,
      }));
      canvas.setAttribute("data-petal-count", String(petalCount));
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
      // Sakura petals: fall (faster now), drift left, sway side to side,
      // slowly spin. Branch-origin petals respawn at their branch tips, so
      // leaves keep falling from the tree; top-origin petals respawn at
      // the top edge. A petal that drifts off the left edge respawns too.
      for (const p of petals) {
        p.y += p.speed;
        p.x += p.vx;
        p.rot += p.rotSpeed;
        const x = p.x + Math.sin(t * p.swaySpeed + p.phase) * p.sway;
        drawPetal(ctx, { ...p, x });
        if (p.y > h + 24 || p.x < -24) {
          if (p.origin === "top") {
            p.y = -24;
            p.x = Math.random() * w;
          } else {
            const zoneW = Math.min(420, w * 0.38);
            const zoneH = Math.min(280, h * 0.32);
            if (p.origin === "tr") {
              p.x = w - zoneW + Math.random() * (zoneW - 20);
              p.y = Math.random() * zoneH * 0.8;
            } else {
              p.x = Math.random() * zoneW;
              p.y = h - zoneH + Math.random() * zoneH * 0.8;
            }
          }
        }
      }
      // Sparkles: slow twinkle, never a flash.
      for (const s of sparks) {
        drawSpark(ctx, s, 0.12 + 0.5 * Math.abs(Math.sin(t * s.speed + s.phase)));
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
      // Still frame: petals + rain + sparkles once, no motion.
      ctx.clearRect(0, 0, w, h);
      for (const d of drops) {
        ctx.strokeStyle = `rgba(249, 168, 212, ${d.alpha})`;
        ctx.beginPath();
        ctx.moveTo(d.x, d.y);
        ctx.lineTo(d.x - 2, d.y + d.len);
        ctx.stroke();
      }
      for (const p of petals) drawPetal(ctx, p);
      for (const s of sparks) drawSpark(ctx, s, 0.4);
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
      data-testid="sakura-rain-canvas"
      className={className}
    />
  ) : null;
}
