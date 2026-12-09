"use client";
import { useEffect, useRef } from "react";
import { usePreferences } from "@/lib/preferences";

// THE global sakura layer (EffectsProvider renders one instance on every
// route, including "/"): 15 soft pastel pink sakura petals drifting slowly
// downward and diagonally right-to-left, plus faint rain streaks, plus the
// corner branches (SakuraBranch). This is Sumit's spec from 2026-12-09
// ("old wla flawer animation hata ke yah wla karo"): subtle, ambient,
// weightless — a single soft pastel pink petal on the dark sage-green
// background (reference: workspace/user/media_library/image/image-29d5f1fb.png).
// It SUPERSEDES the earlier "petals a bit faster" instruction: the old
// system (28–90 petals at 1.5x fall speed, leaves, sparkles) is gone.
// The RAIN is back per Sumit 2026-12-09 19:45 ("Naye slow petals (15,
// tumhare spec wale) rain effect wla") — recovered from the pre-redesign
// version (commit 0aac80d) but thinned (24–60 streaks, alpha 0.08–0.18)
// so the calm scene stays calm and the slow petals remain the focus.
// Petals + rain + branches. No leaves, no sparkles.
//
// Per petal (all derived from its own 12–16s fall duration, so the spec
// holds at any viewport height):
//  - count: exactly 15, varying sizes (12–24px), opacity 0.5–0.85
//  - fall: vy = (h + 2*MARGIN) / (duration * 60) px/frame at 60fps —
//    one full viewport-height fall takes 12–16s, slow and weightless
//  - diagonal: vx drifts left by 60–180px over one fall (right to left)
//  - sine wobble: horizontal sway, period 2.5–4.5s, amplitude 14–30px
//  - 3D tumble: slow in-plane spin + a flip around the petal's vertical
//    axis, rendered as a scaleX of |cos(tumble)| (0.35..1) with a slight
//    scaleY breathing — the petal narrows and widens as it tumbles
//  - shape: drawn to match the reference — rounded petal with a notched
//    top edge, pointed base, soft gradient (pale pink at the top, deeper
//    pink toward the base/centre) with faint vein streaks — pre-rendered
//    once per (gradient variant, rounded size) to an offscreen sprite,
//    so the hot loop is a cheap drawImage per petal.
//
// Branches sway 4s infinite ease-in-out, ±1.5deg (`.sakura-branch-sway`
// in globals.css). pointer-events: none, so it never blocks clicks;
// z-[1] puts it above page backgrounds and hero art but below the
// navbar (z-50), menus (z-60/70) and modals (z-90/100).
//
// Gated by the stored display preferences (lib/preferences): the
// "Sakura petals" setting turns it off entirely, and an explicit
// "Reduce effects" ON turns it off too. An OS-level prefers-reduced-motion
// (no explicit setting) renders a still frame — the 15 petals drawn once,
// no animation loop — so the theme stays visible without moving. The
// loop also pauses when the tab is hidden.

const PETAL_COUNT = 15;
const MARGIN = 40;

type Petal = {
  x: number; y: number; size: number;
  duration: number; // seconds for one full-height fall: 12–16
  drift: number; // px drifted left over one fall: 60–180
  vy: number; vx: number; // px/frame, derived from duration + viewport
  wobbleAmp: number; wobbleFreq: number; // rad/ms, period 2.5–4.5s
  phase: number;
  rot: number; rotSpeed: number; // slow in-plane spin
  tumble: number; tumbleSpeed: number; // rad/frame, period 3–6s
  variant: number;
  alpha: number; // 0.5–0.85
};

// Faint rain streaks — Sumit 2026-12-09 19:45 asked the rain effect back
// alongside the new slow petals. Recovered from the pre-redesign version
// (commit 0aac80d) but THINNED for the calm scene: 24–60 streaks (was
// 45–110) at alpha 0.08–0.18 (was 0.10–0.22). Same fast fall (5–11
// px/frame — rain is naturally much faster than the ~1 px/frame petals)
// and the same thin diagonal shape, so it reads as light background rain
// while the slow petals stay the focus.
type Drop = { x: number; y: number; len: number; speed: number; alpha: number };

// Soft pastel gradients (pale top → deeper base), one per variant —
// the reference petal's gradient, three close siblings for variety.
// Peach Blossom theme retints the same petal shape peach.
const PETAL_GRADIENTS: Record<"pink" | "peach", Array<[string, string, string]>> = {
  pink: [
    ["#FDE9F2", "#f4afc7", "#f2a0bc"],
    ["#FCE7F3", "#f2a0bc", "#f2a0bc"],
    ["#FFF1F7", "#FBD5E8", "#F8A9CC"],
  ],
  peach: [
    ["#FFF1E6", "#FBC4A6", "#F2A58A"],
    ["#FFEBDD", "#F2A58A", "#DE7786"],
    ["#FFF6EC", "#FBD9C4", "#F0A58C"],
  ],
};
const RAIN_RGB: Record<"pink" | "peach", string> = { pink: "242, 168, 188", peach: "242, 165, 138" };

// Perf: each petal shape is pre-rendered once per (variant, rounded size)
// to an offscreen sprite, so the hot loop is a cheap drawImage per petal
// instead of a bezier path + gradient per petal per frame.
const spriteCache = new Map<string, HTMLCanvasElement>();
function petalSprite(variant: number, size: number, tint: "pink" | "peach" = "pink"): HTMLCanvasElement {
  const key = `${tint}|${variant}|${Math.round(size)}`;
  let s = spriteCache.get(key);
  if (s) return s;
  const half = Math.ceil(size * 1.35);
  s = document.createElement("canvas");
  s.width = half * 2;
  s.height = half * 2;
  const c = s.getContext("2d");
  if (c) {
    c.translate(half, half);
    // The reference petal: rounded body, a V-notch at the top centre,
    // tapering to a pointed base. Drawn pointing up (base tip at the
    // bottom); the caller rotates it for the tumble.
    const g = c.createLinearGradient(0, -size, 0, size);
    const [top, mid, base] = PETAL_GRADIENTS[tint][variant % PETAL_GRADIENTS[tint].length];
    g.addColorStop(0, top);
    g.addColorStop(0.55, mid);
    g.addColorStop(1, base);
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(0, size); // pointed base tip
    c.bezierCurveTo(-size * 0.78, size * 0.35, -size * 0.88, -size * 0.28, -size * 0.56, -size * 0.74); // left edge up to the left lobe
    c.quadraticCurveTo(-size * 0.26, -size * 0.96, 0, -size * 0.6); // left lobe into the notch
    c.quadraticCurveTo(size * 0.26, -size * 0.96, size * 0.56, -size * 0.74); // notch out to the right lobe
    c.bezierCurveTo(size * 0.88, -size * 0.28, size * 0.78, size * 0.35, 0, size); // right edge back to the base
    c.closePath();
    c.fill();
    // Faint veins fanning up from the base, like the reference.
    c.strokeStyle = "rgba(219, 113, 159, 0.30)";
    c.lineWidth = Math.max(1, size * 0.05);
    c.lineCap = "round";
    const veins: Array<[number, number]> = [[-0.3, -0.45], [0, -0.55], [0.3, -0.45]];
    for (const [vx, vy] of veins) {
      c.beginPath();
      c.moveTo(0, size * 0.72);
      c.quadraticCurveTo(vx * size * 0.4, size * 0.1, vx * size, vy * size);
      c.stroke();
    }
  }
  spriteCache.set(key, s);
  return s;
}

function drawPetal(ctx: CanvasRenderingContext2D, p: Petal, tint: "pink" | "peach" = "pink") {
  const sprite = petalSprite(p.variant, p.size, tint);
  const half = Math.ceil(p.size * 1.35);
  // 3D tumble: the petal flips around its vertical axis (scaleX follows
  // |cos(tumble)|, never below 0.35 so it never vanishes edge-on) with a
  // slight vertical breathing, on top of its slow in-plane rotation.
  const tumble = Math.abs(Math.cos(p.tumble));
  const sx = 0.35 + 0.65 * tumble;
  const sy = 0.92 + 0.08 * Math.sin(p.tumble * 0.7);
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(p.rot);
  ctx.scale(sx, sy);
  ctx.globalAlpha = p.alpha;
  ctx.drawImage(sprite, -half, -half);
  ctx.restore();
}

export default function SakuraRain({ className = "pointer-events-none fixed inset-0 z-[1]", tint = "pink" }: { className?: string; tint?: "pink" | "peach" } = {}) {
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
    let running = true;

    const makePetal = (initial: boolean): Petal => {
      const duration = 12 + Math.random() * 4; // 12–16s per fall
      const tumblePeriodS = 3 + Math.random() * 3; // 3–6s per tumble
      const wobblePeriodMs = 2500 + Math.random() * 2000; // 2.5–4.5s
      return {
        x: Math.random() * w,
        // Initial petals spread over the whole screen, so all 15 are
        // visible the moment the page opens; respawns start at the top.
        y: initial ? -MARGIN + Math.random() * (h + MARGIN) : -MARGIN,
        size: 12 + Math.random() * 12, // 12–24px
        duration,
        drift: 60 + Math.random() * 120, // px drifted left per fall
        vy: 0, vx: 0, // set by applySpeeds (needs the viewport height)
        wobbleAmp: 14 + Math.random() * 16, // 14–30px
        wobbleFreq: (Math.PI * 2) / wobblePeriodMs,
        phase: Math.random() * Math.PI * 2,
        rot: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 0.004,
        tumble: Math.random() * Math.PI * 2,
        tumbleSpeed: (Math.PI * 2) / (tumblePeriodS * 60),
        variant: Math.floor(Math.random() * PETAL_GRADIENTS[tint].length),
        alpha: 0.5 + Math.random() * 0.35, // 0.5–0.85
      };
    };

    // Speeds from the spec durations, so a fall always takes 12–16s
    // whatever the viewport height is. Re-applied on resize.
    const applySpeeds = () => {
      for (const p of petals) {
        p.vy = (h + 2 * MARGIN) / (p.duration * 60);
        p.vx = -p.drift / (p.duration * 60);
      }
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
      // Exactly 15 petals, per Sumit's spec — no viewport scaling, no
      // leaves, no sparkles. Petals + rain + branches.
      petals = Array.from({ length: PETAL_COUNT }, () => makePetal(true));
      applySpeeds();
      // Rain, thinned vs the old version: 24–60 streaks (was 45–110),
      // alpha 0.08–0.18 (was 0.10–0.22) — faint background rain, so the
      // slow petals stay the focus.
      const dropCount = Math.min(60, Math.max(24, Math.floor(w / 24)));
      drops = Array.from({ length: dropCount }, () => ({
        x: Math.random() * w,
        y: Math.random() * h,
        len: 10 + Math.random() * 16,
        speed: 5 + Math.random() * 6,
        alpha: 0.08 + Math.random() * 0.10,
      }));
      // Spec facts the E2E suites assert (durations 12–16s, opacity
      // 0.5–0.85) — read off the live petals, not hard-coded.
      canvas.setAttribute("data-petal-tint", tint);
      canvas.setAttribute("data-petal-count", String(PETAL_COUNT));
      canvas.setAttribute("data-petal-durations", JSON.stringify(petals.map((p) => Math.round(p.duration * 10) / 10)));
      canvas.setAttribute("data-petal-opacities", JSON.stringify(petals.map((p) => Math.round(p.alpha * 100) / 100)));
      canvas.setAttribute("data-rain-count", String(dropCount));
      canvas.setAttribute("data-rain-alphas", JSON.stringify(drops.map((d) => Math.round(d.alpha * 100) / 100)));
      canvas.setAttribute("data-rain-speeds", JSON.stringify(drops.map((d) => Math.round(d.speed * 10) / 10)));
    };

    const tick = () => {
      if (!running) return;
      ctx.clearRect(0, 0, w, h);
      const t = performance.now();
      // Rain first (background layer): thin, fast, very faint pink-white
      // diagonal streaks — the petals draw on top of them.
      ctx.lineWidth = 1;
      for (const d of drops) {
        ctx.strokeStyle = `rgba(${RAIN_RGB[tint]}, ${d.alpha})`;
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
      // 15 petals: fall slowly, drift left, sway side to side on a sine
      // wave, and tumble gently in 3D. A petal that falls off the bottom
      // or drifts off the left edge respawns at the top.
      for (const p of petals) {
        p.y += p.vy;
        p.x += p.vx;
        p.rot += p.rotSpeed;
        p.tumble += p.tumbleSpeed;
        const x = p.x + Math.sin(t * p.wobbleFreq + p.phase) * p.wobbleAmp;
        drawPetal(ctx, { ...p, x }, tint);
        if (p.y > h + MARGIN || p.x < -MARGIN) {
          p.y = -MARGIN;
          p.x = Math.random() * (w + MARGIN);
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
      // Still frame: the 15 petals + rain drawn once, no motion.
      ctx.clearRect(0, 0, w, h);
      for (const d of drops) {
        ctx.strokeStyle = `rgba(${RAIN_RGB[tint]}, ${d.alpha})`;
        ctx.beginPath();
        ctx.moveTo(d.x, d.y);
        ctx.lineTo(d.x - 2, d.y + d.len);
        ctx.stroke();
      }
      for (const p of petals) drawPetal(ctx, p, tint);
    } else {
      raf = requestAnimationFrame(tick);
    }
    return () => {
      running = false;
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [enabled, tint]); // Re-run when the petals setting flips or the tint changes (theme switch).

  return enabled ? (
    <canvas
      ref={ref}
      aria-hidden="true"
      data-testid="sakura-rain-canvas"
      className={className}
    />
  ) : null;
}
