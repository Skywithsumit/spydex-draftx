"use client";
import { useEffect, useRef, useId } from "react";
import { usePreferences } from "@/lib/preferences";

// Full-screen fixed homepage background — the sage-green sakura scene from
// Sumit's reference video (dark field, minimalist cherry blossom branches
// in the top-right and bottom-left corners, sparse soft petals drifting
// slowly diagonally down-left, centre completely clean for foreground UI).
//
// One element, three layers, all pointer-events-none at -z-10:
//   1. a muted dark sage-green field (#435146) — the homepage background;
//   2. two hand-drawn minimalist SVG branches (own art, no copied assets),
//      each swaying slowly in the breeze (rotate -1.5deg <-> 1.5deg,
//      `.sakura-breeze-sway` in globals.css, ~9s ease-in-out infinite);
//   3. an HTML5 canvas of 15–20 soft pastel pink petals (#f3b8c2,
//      opacity 0.5–0.85) falling slowly downward and diagonally from
//      top-right to bottom-left, with a gentle horizontal sine-wave sway
//      and a 3D tumble (scaleX = cos(tumble) + slow 2D spin).
//
// This REPLACES the old homepage stack (SakuraRain + SakuraBranch) on "/":
// EffectsProvider renders neither on the homepage, so there is never a
// double rain or double branches. Other routes keep the old pair untouched.
//
// Settings (same semantics as SakuraRain/SakuraBranch): the "Sakura petals"
// setting off hides the canvas AND the branches (plain sage field only);
// "Reduce effects" (or the OS prefers-reduced-motion) renders a still
// frame — branches unmoving, petals drawn once, no animation loop.
//
// Perf (60fps target): pre-rendered petal sprites (one drawImage per
// petal per frame), GPU-friendly canvas transforms only, devicePixelRatio
// capped at 1.5, the rAF loop pauses when the tab is hidden, and the whole
// canvas is 15–20 petals — an order of magnitude lighter than the old
// 90-petal rain.
type Petal = {
  x: number; y: number; size: number;
  vy: number; vx: number;
  sway: number; swaySpeed: number; phase: number;
  tumble: number; tumbleSpeed: number;
  rot: number; rotSpeed: number; alpha: number;
};

const PETAL_COLOR = "#f3b8c2";

// One soft petal sprite per rounded size, cached: the hot loop is a cheap
// drawImage instead of a bezier path per petal per frame.
const spriteCache = new Map<number, HTMLCanvasElement>();
function petalSprite(size: number): HTMLCanvasElement {
  const key = Math.round(size);
  let s = spriteCache.get(key);
  if (s) return s;
  const half = Math.ceil(size * 1.4);
  s = document.createElement("canvas");
  s.width = half * 2;
  s.height = half * 2;
  const c = s.getContext("2d");
  if (c) {
    c.translate(half, half);
    // Teardrop petal: rounded top, pointed base, like the video's petals.
    c.fillStyle = PETAL_COLOR;
    c.beginPath();
    c.moveTo(0, -size);
    c.bezierCurveTo(size * 0.85, -size * 0.55, size * 0.7, size * 0.55, 0, size);
    c.bezierCurveTo(-size * 0.7, size * 0.55, -size * 0.85, -size * 0.55, 0, -size);
    c.fill();
    // Faint lighter centre so the petal reads as a petal, not a blob.
    c.fillStyle = "rgba(255,255,255,0.28)";
    c.beginPath();
    c.ellipse(0, -size * 0.08, size * 0.3, size * 0.52, 0, 0, Math.PI * 2);
    c.fill();
  }
  spriteCache.set(key, s);
  return s;
}

// Minimalist branch art (SPYDEX's own drawing, after the reference video:
// a thin brown stem entering from the corner, a few twigs, small 5-petal
// blossom clusters at the tips, a couple of buds and leaves). Drawn once in
// a 420x300 box; the bottom-left corner reuses it mirrored.
function BranchArt({ defId, flip = false }: { defId: string; flip?: boolean }) {
  const art = (
    <>
      <defs>
        {/* One blossom glyph: five soft petals around a gold centre. */}
        <g id={defId}>
          {[0, 72, 144, 216, 288].map((a) => (
            <ellipse key={a} cx="0" cy="-4.6" rx="2.4" ry="4.8" fill="currentColor" transform={`rotate(${a})`} />
          ))}
          <circle r="1.1" fill="#FDE68A" />
        </g>
      </defs>
      {/* Main stem: enters from the top-right corner, sweeps down-left. */}
      <path d="M 428 -8 C 392 52, 344 104, 296 146 C 258 180, 214 208, 168 232" fill="none" stroke="#2E2118" strokeWidth="3.5" strokeLinecap="round" />
      {/* Twigs. */}
      <path d="M 296 146 C 322 116, 344 92, 366 58" fill="none" stroke="#2E2118" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M 340 108 C 364 96, 384 90, 404 84" fill="none" stroke="#2E2118" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M 252 178 C 272 190, 288 204, 300 222" fill="none" stroke="#2E2118" strokeWidth="2" strokeLinecap="round" />
      <path d="M 210 206 C 196 212, 184 218, 174 228" fill="none" stroke="#2E2118" strokeWidth="1.6" strokeLinecap="round" />
      {/* A few small sage leaves on the stems. */}
      <ellipse cx="318" cy="124" rx="4.4" ry="2.3" fill="#7FA98C" transform="rotate(-38 318 124)" />
      <ellipse cx="262" cy="192" rx="4.4" ry="2.3" fill="#7FA98C" transform="rotate(28 262 192)" />
      {/* Blossom cluster A — top-right, near the corner. */}
      <g>
        <use href={`#${defId}`} color="#f3b8c2" transform="translate(378 42) scale(0.9) rotate(12)" />
        <use href={`#${defId}`} color="#F9D3DC" transform="translate(400 66) scale(0.75) rotate(-20)" />
        <use href={`#${defId}`} color="#FFF7FB" transform="translate(352 70) scale(0.7) rotate(40)" />
        <use href={`#${defId}`} color="#E8A7B8" transform="translate(388 96) scale(0.62) rotate(8)" />
        <use href={`#${defId}`} color="#f3b8c2" transform="translate(336 46) scale(0.55) rotate(-35)" />
        <use href={`#${defId}`} color="#FFF7FB" transform="translate(408 100) scale(0.58) rotate(55)" />
      </g>
      {/* Blossom cluster B — mid branch. */}
      <g>
        <use href={`#${defId}`} color="#f3b8c2" transform="translate(300 134) scale(0.8) rotate(18)" />
        <use href={`#${defId}`} color="#FFF7FB" transform="translate(322 152) scale(0.68) rotate(-28)" />
        <use href={`#${defId}`} color="#E8A7B8" transform="translate(280 156) scale(0.62) rotate(48)" />
        <use href={`#${defId}`} color="#F9D3DC" transform="translate(312 116) scale(0.55) rotate(-10)" />
      </g>
      {/* Blossom cluster C — lower-left tip of the main stem. */}
      <g>
        <use href={`#${defId}`} color="#f3b8c2" transform="translate(176 226) scale(0.78) rotate(22)" />
        <use href={`#${defId}`} color="#F9D3DC" transform="translate(196 244) scale(0.65) rotate(-32)" />
        <use href={`#${defId}`} color="#FFF7FB" transform="translate(156 240) scale(0.6) rotate(60)" />
        <use href={`#${defId}`} color="#E8A7B8" transform="translate(210 216) scale(0.52) rotate(-5)" />
      </g>
      {/* Buds on the twigs. */}
      <ellipse cx="358" cy="88" rx="2.6" ry="4.2" fill="#f3b8c2" transform="rotate(-18 358 88)" />
      <ellipse cx="268" cy="168" rx="2.4" ry="3.8" fill="#F9D3DC" transform="rotate(24 268 168)" />
      <ellipse cx="330" cy="120" rx="2.2" ry="3.6" fill="#f3b8c2" transform="rotate(-40 330 120)" />
      {/* Loose petals drifting just off the tips. */}
      <ellipse cx="338" cy="178" rx="4" ry="2.2" fill="#f3b8c2" opacity="0.85" transform="rotate(-30 338 178)" />
      <ellipse cx="256" cy="200" rx="3.6" ry="2" fill="#F9D3DC" opacity="0.8" transform="rotate(24 256 200)" />
      <ellipse cx="214" cy="258" rx="3.6" ry="2" fill="#f3b8c2" opacity="0.75" transform="rotate(-48 214 258)" />
    </>
  );
  return flip ? <g transform="translate(420 0) scale(-1 1)">{art}</g> : <>{art}</>;
}

export default function SakuraBackground() {
  const prefs = usePreferences();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const defId = `sdx-bg-blossom-${id}`;
  // Petals setting gates the canvas + branches (same as SakuraRain /
  // SakuraBranch); the sage field itself is the homepage background and
  // always shows. Reduce-effects renders a still frame (see the effect).
  const showPetals = prefs.petals;
  const reducePref = prefs.reduce;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !showPetals) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduced = reducePref || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let w = 0;
    let h = 0;
    let raf = 0;
    let petals: Petal[] = [];
    let running = true;

    // Petals spawn from the top edge and the right edge (the top-right
    // region) and drift down-left, so the fall reads as coming from the
    // top-right branch toward the bottom-left one.
    const spawn = (): { x: number; y: number } => {
      if (Math.random() < 0.55) return { x: Math.random() * w, y: -20 };
      return { x: w + 20, y: Math.random() * h * 0.55 };
    };
    const makePetal = (): Petal => {
      const { x, y } = spawn();
      return {
        x, y,
        size: 5 + Math.random() * 6,
        vy: 0.22 + Math.random() * 0.35,
        vx: -(0.18 + Math.random() * 0.35),
        sway: 12 + Math.random() * 16,
        swaySpeed: 0.0025 + Math.random() * 0.0035,
        phase: Math.random() * Math.PI * 2,
        tumble: Math.random() * Math.PI * 2,
        tumbleSpeed: (0.004 + Math.random() * 0.008) * (Math.random() < 0.5 ? 1 : -1),
        rot: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 0.004,
        alpha: 0.5 + Math.random() * 0.35,
      };
    };

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // 15–20 petals: desktop 18, mobile 15.
      const count = Math.min(20, Math.max(15, Math.floor(w / 80)));
      petals = Array.from({ length: count }, () => {
        const p = makePetal();
        // Scatter the first frame across the viewport so the scene does
        // not start empty at the top edge.
        p.x = Math.random() * w;
        p.y = Math.random() * h;
        return p;
      });
      canvas.setAttribute("data-petal-count", String(count));
    };

    const drawPetal = (p: Petal, t: number) => {
      const sprite = petalSprite(p.size);
      const half = Math.ceil(p.size * 1.4);
      const x = p.x + Math.sin(t * p.swaySpeed + p.phase) * p.sway;
      ctx.save();
      ctx.translate(x, p.y);
      ctx.rotate(p.rot);
      ctx.scale(Math.cos(p.tumble), 1);
      ctx.globalAlpha = p.alpha;
      ctx.drawImage(sprite, -half, -half);
      ctx.restore();
    };

    const tick = () => {
      if (!running) return;
      ctx.clearRect(0, 0, w, h);
      const t = performance.now();
      for (const p of petals) {
        p.y += p.vy;
        p.x += p.vx;
        p.tumble += p.tumbleSpeed;
        p.rot += p.rotSpeed;
        drawPetal(p, t);
        if (p.y > h + 24 || p.x < -24) Object.assign(p, makePetal());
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
      // Still frame: petals drawn once at their scattered positions.
      ctx.clearRect(0, 0, w, h);
      for (const p of petals) drawPetal(p, performance.now());
    } else {
      raf = requestAnimationFrame(tick);
    }
    return () => {
      running = false;
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [showPetals, reducePref]);

  return (
    <div
      aria-hidden="true"
      data-testid="sakura-background"
      className="pointer-events-none fixed inset-0 -z-10"
      style={{ background: "#435146" }}
    >
      {showPetals && (
        <>
          <div data-testid="sakura-bg-branch" className="absolute right-0 top-0">
            <svg className="sakura-breeze-sway block h-auto w-[min(42vw,400px)]" style={{ transformOrigin: "100% 0" }} viewBox="0 0 420 300" role="presentation">
              <BranchArt defId={defId} />
            </svg>
          </div>
          <div data-testid="sakura-bg-branch" className="absolute bottom-0 left-0">
            <svg className="sakura-breeze-sway block h-auto w-[min(42vw,400px)]" style={{ transformOrigin: "0 100%" }} viewBox="0 0 420 300" role="presentation">
              <BranchArt defId={`${defId}-bl`} flip />
            </svg>
          </div>
          <canvas ref={canvasRef} data-testid="sakura-bg-canvas" className="absolute inset-0 h-full w-full" />
        </>
      )}
    </div>
  );
}
