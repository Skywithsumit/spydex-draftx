// BattleIntro — full-screen cinematic VS intro overlay (presentation only).
// Red team (A) enters from the left, blue team (B) from the right;
// portraits pop 0 → 115% → 100% with spring overshoot and a rarity aura;
// the massive VS logo slams centre with lightning, particles and screen
// shake (high quality only). Auto-advance is owned by the battle page;
// this component only renders the overlay + plays the entrance sounds.
"use client";
import { useEffect } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { SkipForward, Swords } from "lucide-react";
import type { Character } from "@/lib/data";
import { overallRating, rarityOf } from "@/lib/rating";
import { Avatar } from "@/components/CharacterCard";
import { playCue } from "@/lib/sound";
import { effectDensity, type AnimQuality } from "@/lib/battle-presentation";

// Deterministic particle seeds (index-based, so renders are stable).
const PARTICLE_SEED = [7, 19, 31, 44, 58, 63, 76, 82, 91, 12, 26, 39, 51, 68];

function IntroPortrait({ c, from, delay, quality }: { c: Character; from: "left" | "right"; delay: number; quality: AnimQuality }) {
  const reduce = useReducedMotion();
  const aura = rarityOf(overallRating(c.stats)).color;
  const staticPop = reduce || quality === "low";
  return (
    <motion.div
      initial={staticPop ? { opacity: 1, scale: 1 } : { opacity: 0, scale: 0, x: from === "left" ? -48 : 48 }}
      animate={{ opacity: 1, scale: 1, x: 0 }}
      transition={staticPop ? { duration: 0.01 } : { type: "spring", stiffness: 260, damping: 13, delay }}
      className="flex flex-col items-center gap-1.5"
    >
      <span className="battle-pop-wrap relative rounded-full" style={{ boxShadow: `0 0 22px ${aura}66, 0 0 0 2px ${aura}` }}>
        <Avatar name={c.name} color={aura} size={64} image={c.image} />
        <span className="absolute -bottom-1 -right-1 rounded-full px-1.5 py-0.5 text-[10px] font-black text-white" style={{ background: aura }}>
          {rarityOf(overallRating(c.stats)).letter}
        </span>
      </span>
      <span className="text-xs font-bold text-center leading-tight max-w-[88px]">{c.name}</span>
      <span className="text-[11px] font-num font-bold" style={{ color: aura }}>{overallRating(c.stats)}</span>
    </motion.div>
  );
}

export default function BattleIntro({ teamAName, teamBName, teamA, teamB, quality, onSkip }: {
  teamAName: string; teamBName: string; teamA: Character[]; teamB: Character[]; quality: AnimQuality; onSkip: () => void;
}) {
  const reduce = useReducedMotion();
  const density = effectDensity(quality);
  const showFx = !reduce && quality !== "low";

  // Entrance whoosh as the teams slide in, VS impact synced with the slam.
  useEffect(() => {
    playCue("whoosh");
    const t = setTimeout(() => playCue("vs-impact"), 350);
    return () => clearTimeout(t);
  }, []);

  return (
    <motion.div
      data-testid="battle-intro"
      role="dialog"
      aria-label="Battle intro"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.3 }}
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center overflow-hidden bg-[#05050c]/97 ${density.shake && !reduce ? "battle-shake" : ""}`}
    >
      {/* Cinematic dark backdrop: radial glows from each side. */}
      <div aria-hidden className="absolute inset-0" style={{ background: "radial-gradient(700px 420px at 12% 50%, rgba(255,69,103,.22), transparent 65%), radial-gradient(700px 420px at 88% 50%, rgba(56,189,248,.22), transparent 65%), radial-gradient(500px 300px at 50% 50%, rgba(139,92,246,.18), transparent 70%)" }} />
      {density.lightning && !reduce && <div aria-hidden className="battle-lightning absolute inset-0" />}
      {/* Floating particles (high: 14, medium: 6, low: 0). */}
      {showFx && PARTICLE_SEED.slice(0, density.particles).map((s, i) => (
        <span
          key={i}
          aria-hidden
          className="battle-particle absolute rounded-full"
          style={{
            left: `${(s * 7) % 96}%`, top: `${(s * 13) % 80 + 6}%`,
            width: 5 + (s % 4), height: 5 + (s % 4),
            background: i % 3 === 0 ? "#F59E0B" : i % 3 === 1 ? "#EC4899" : "#38BDF8",
            boxShadow: "0 0 10px currentColor",
          }}
        />
      ))}

      <div className="relative z-10 flex w-full max-w-4xl flex-col items-center px-4">
        <p className="text-[11px] font-black tracking-[0.35em] text-[#A78BFA] flex items-center gap-2"><Swords size={14} /> BATTLE ARENA</p>
        <div className="mt-6 flex w-full items-center justify-between gap-3">
          <motion.div
            initial={reduce || quality === "low" ? { opacity: 1 } : { opacity: 0, x: -120 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ type: "spring", stiffness: 90, damping: 16 }}
            className="flex-1 text-center"
          >
            <h2 className="gaming-title text-2xl md:text-4xl text-[#FF6B81]">{teamAName}</h2>
            <div className="mt-4 flex flex-wrap justify-center gap-3">
              {teamA.map((c, i) => <IntroPortrait key={c.id} c={c} from="left" delay={0.15 + i * 0.12} quality={quality} />)}
            </div>
          </motion.div>

          <motion.div
            initial={reduce || quality === "low" ? { scale: 1, opacity: 1 } : { scale: 0, rotate: -25, opacity: 0 }}
            animate={{ scale: [0, 1.15, 1], rotate: 0, opacity: 1 }}
            transition={reduce || quality === "low" ? { duration: 0.01 } : { times: [0, 0.7, 1], duration: 0.55, delay: 0.35 }}
            className="shrink-0 text-center"
          >
            <span className="gaming-title gradient-text text-6xl md:text-8xl drop-shadow-[0_0_28px_rgba(139,92,246,.7)]">VS</span>
          </motion.div>

          <motion.div
            initial={reduce || quality === "low" ? { opacity: 1 } : { opacity: 0, x: 120 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ type: "spring", stiffness: 90, damping: 16 }}
            className="flex-1 text-center"
          >
            <h2 className="gaming-title text-2xl md:text-4xl text-[#5AC8FA]">{teamBName}</h2>
            <div className="mt-4 flex flex-wrap justify-center gap-3">
              {teamB.map((c, i) => <IntroPortrait key={c.id} c={c} from="right" delay={0.15 + i * 0.12} quality={quality} />)}
            </div>
          </motion.div>
        </div>
        <p className="mt-8 text-xs font-bold tracking-[0.25em] text-[#9CA3AF]">THE BATTLE BEGINS</p>
      </div>

      <button
        type="button"
        onClick={onSkip}
        className="absolute bottom-6 right-6 z-10 glass rounded-lg px-4 py-2.5 text-sm font-bold flex items-center gap-2 hover:bg-white/10"
      >
        <SkipForward size={16} /> Skip Intro
      </button>
    </motion.div>
  );
}
