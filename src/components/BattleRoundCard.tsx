// BattleRoundCard — one revealed round, with its attack motion (presentation
// only). The attacker is the round winner's fighter; the damage number is
// the REAL score delta parsed from the simulator's round text (never any
// other value). Normal rounds stay quick; special rounds (delta >= 8) get
// the full cinematic treatment: full-card transition glow, energy charge,
// expanding particles, large shockwave, per-category colour theme.
"use client";
import { motion, useReducedMotion } from "framer-motion";
import { Zap } from "lucide-react";
import type { Character } from "@/lib/data";
import { Avatar } from "@/components/CharacterCard";
import AnimatedNumber from "@/components/AnimatedNumber";
import { CATEGORY_THEME, isSpecialRound, roundDelta, type AttackCategory, type AnimQuality, type RoundScores } from "@/lib/battle-presentation";

export default function BattleRoundCard({ round, scores, category, winnerChar, loserChar, quality, cumulative, totalRounds }: {
  round: { round: number; text: string };
  scores: RoundScores | null;
  category: AttackCategory;
  winnerChar: Character | null;
  loserChar: Character | null;
  quality: AnimQuality;
  cumulative: { a: number; b: number };
  totalRounds: number;
}) {
  const reduce = useReducedMotion();
  const special = isSpecialRound(scores);
  const delta = roundDelta(scores);
  const theme = CATEGORY_THEME[category];
  const staticMotion = reduce || quality === "low";
  const showStreaks = !reduce && quality !== "low";
  const showParticles = !reduce && quality === "high";
  const winnerSide = scores ? (scores.aScore >= scores.bScore ? "A" : "B") : "A";
  const total = Math.max(1, cumulative.a + cumulative.b);

  return (
    <motion.div
      data-testid={`battle-round-${round.round}`}
      data-special={special ? "true" : "false"}
      data-category={category}
      initial={staticMotion ? { opacity: 1 } : { opacity: 0, x: -16, scale: 0.98 }}
      animate={{ opacity: 1, x: 0, scale: 1 }}
      transition={{ type: "spring", stiffness: 240, damping: 22 }}
      className={`glass rounded-xl p-4 text-sm relative overflow-hidden ${special ? "battle-special" : ""}`}
      style={special ? { borderColor: `${theme.color}88`, boxShadow: `0 0 32px ${theme.color}44` } : undefined}
    >
      {/* Special-round cinematic wash (full-card transition glow). */}
      {special && !reduce && <div aria-hidden className="battle-special-wash absolute inset-0 pointer-events-none" style={{ background: `radial-gradient(420px 160px at 50% 50%, ${theme.color}33, transparent 70%)` }} />}
      {/* Directional motion streaks toward the defender side. */}
      {showStreaks && (
        <div aria-hidden className="absolute inset-x-0 top-1/2 pointer-events-none">
          {[0, 1, 2].map((i) => (
            <span key={i} className="battle-streak absolute h-[2px] rounded-full" style={{ top: `${-8 + i * 8}px`, width: 72, background: theme.color, opacity: 0.55, [winnerSide === "A" ? "left" : "right"]: "12%" }} />
          ))}
        </div>
      )}
      {/* Shockwave ring at the impact point. */}
      {!staticMotion && <span aria-hidden className="battle-shockwave absolute rounded-full border-2 pointer-events-none" style={{ borderColor: theme.color, width: 46, height: 46, right: winnerSide === "A" ? 18 : undefined, left: winnerSide === "B" ? 18 : undefined, top: 14 }} />}

      {/* ROUND N title banner + category + special badge. */}
      <div className="relative flex flex-wrap items-center gap-2">
        <span className="gaming-title text-base md:text-lg" style={{ color: theme.color }}>ROUND {round.round}</span>
        <span className="text-[11px] font-black tracking-widest px-2 py-0.5 rounded-full" style={{ background: `${theme.color}22`, color: theme.color }}>
          {theme.label.toUpperCase()}
        </span>
        {special && (
          <span className="text-[11px] font-black tracking-widest px-2 py-0.5 rounded-full bg-[#F59E0B]/20 text-[#F59E0B] flex items-center gap-1">
            <Zap size={11} /> SPECIAL
          </span>
        )}
        <span className="ml-auto text-xs font-bold text-[#9CA3AF]">Round {round.round} of {totalRounds}</span>
      </div>

      {/* Attacker zoom + defender flinch row. */}
      <div className="relative mt-3 flex items-center gap-3">
        {winnerChar && (
          <motion.div
            initial={staticMotion ? { scale: 1 } : { scale: 1.18, x: winnerSide === "A" ? -8 : 8 }}
            animate={{ scale: 1, x: 0 }}
            transition={{ type: "spring", stiffness: 300, damping: 15 }}
            className="flex items-center gap-2 shrink-0"
          >
            <span className="rounded-full" style={{ boxShadow: `0 0 16px ${theme.color}88` }}>
              <Avatar name={winnerChar.name} color={theme.color} size={40} image={winnerChar.image} />
            </span>
            <span className="font-bold text-xs max-w-[110px] leading-tight">{winnerChar.name}</span>
          </motion.div>
        )}
        <motion.p
          initial={staticMotion ? { opacity: 1 } : { opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.15 }}
          className="flex-1 min-w-0"
        >
          {round.text}
        </motion.p>
        {/* Defender reaction: quick x-shift + opacity dip (flinch). */}
        {loserChar && (
          <motion.div
            initial={staticMotion ? { opacity: 0.55 } : { opacity: 1, x: 0 }}
            animate={staticMotion ? { opacity: 0.55 } : { opacity: [1, 0.45, 0.85], x: [0, winnerSide === "A" ? 10 : -10, 0] }}
            transition={{ duration: 0.45, delay: 0.2 }}
            className="hidden sm:flex items-center gap-2 shrink-0 opacity-70"
          >
            <Avatar name={loserChar.name} color="#6B7280" size={36} image={loserChar.image} />
          </motion.div>
        )}
        {/* Floating damage number — the real delta, in the winner's colour. */}
        {scores && (
          <motion.span
            data-testid={`battle-damage-${round.round}`}
            data-damage={delta.toFixed(1)}
            initial={staticMotion ? { opacity: 1, y: 0 } : { opacity: 0, y: 10, scale: 0.6 }}
            animate={{ opacity: 1, y: 0, scale: [0.6, 1.15, 1] }}
            transition={staticMotion ? { duration: 0.01 } : { duration: 0.6, delay: 0.25 }}
            className="battle-damage font-num font-black text-xl md:text-2xl shrink-0"
            style={{ color: theme.color, textShadow: `0 0 14px ${theme.color}` }}
          >
            +{delta.toFixed(1)}
          </motion.span>
        )}
      </div>

      {/* Health / momentum bars = cumulative round points, animated. */}
      <div className="relative mt-3 flex items-center gap-3">
        <div className="flex-1">
          <div className="flex justify-between text-[11px] font-bold text-[#9CA3AF]"><span>TEAM A</span><span><AnimatedNumber value={cumulative.a} /></span></div>
          <div className="h-2 rounded-full bg-white/10 overflow-hidden mt-1">
            <div className="h-full rounded-full bg-[#FF4567] transition-all duration-500" style={{ width: `${(cumulative.a / total) * 100}%` }} />
          </div>
        </div>
        <span className="font-num font-black text-sm"><AnimatedNumber value={cumulative.a} /> – <AnimatedNumber value={cumulative.b} /></span>
        <div className="flex-1">
          <div className="flex justify-between text-[11px] font-bold text-[#9CA3AF]"><span>TEAM B</span><span><AnimatedNumber value={cumulative.b} /></span></div>
          <div className="h-2 rounded-full bg-white/10 overflow-hidden mt-1">
            <div className="h-full rounded-full bg-[#38BDF8] transition-all duration-500" style={{ width: `${(cumulative.b / total) * 100}%` }} />
          </div>
        </div>
      </div>

      {/* Special-round expanding particles. */}
      {special && showParticles && [6, 22, 38, 55, 71, 86].map((left, i) => (
        <span key={i} aria-hidden className="battle-particle absolute rounded-full" style={{ left: `${left}%`, top: "52%", width: 6, height: 6, background: theme.color, boxShadow: `0 0 10px ${theme.color}` }} />
      ))}
    </motion.div>
  );
}
