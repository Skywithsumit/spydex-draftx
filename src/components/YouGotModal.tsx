// "YOU GOT!" celebration — shown when the LOCAL player wins an auction lot.
// Framer Motion only, no external assets. The overlay never blocks play:
// the wrapper is pointer-events-none (clicks pass through to the next lot),
// only the card itself takes clicks, and it auto-dismisses. Under reduced
// motion the card appears still, with no confetti.
"use client";
import { useEffect, useMemo } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import Image from "next/image";
import { PartyPopper, X } from "lucide-react";
import { universeColor } from "@/lib/data";
import type { Character } from "@/lib/data";

const CONFETTI_COLORS = ["#f2a0bc", "#FCD34D", "#f4afc7", "#edf0f3", "#00E89D", "#FF4567"];

// Deterministic confetti (fixed seed — same pieces every render, no
// hydration flicker). 24 pieces, random-ish x / delay / colour / size.
function confettiPieces() {
  let s = 42;
  const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
  return Array.from({ length: 24 }, (_, i) => ({
    id: i,
    left: rnd() * 100,
    delay: rnd() * 0.7,
    duration: 1.6 + rnd() * 1.2,
    size: 7 + rnd() * 8,
    color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
    round: rnd() > 0.5,
  }));
}

export default function YouGotModal({ character, amount, onClose }: { character: Character; amount: number; onClose: () => void }) {
  const reduce = useReducedMotion();
  const pieces = useMemo(() => confettiPieces(), []);
  useEffect(() => {
    const t = setTimeout(onClose, 4000);
    return () => clearTimeout(t);
  }, [onClose]);
  return (
    <AnimatePresence>
      {/* Defect 4: top-anchored (not centred) — the card sits under the
          navbar, clear of the mid-page bid box and the bottom sticky
          bar, so it can never cover a live +$1 / PASS button. It lives
          out its own 4 s timer (or the player's dismiss click). */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="pointer-events-none fixed inset-0 z-[90] flex items-start justify-center p-4 pt-20"
        role="dialog"
        aria-modal="false"
        aria-label={`You got ${character.name} for $${amount}`}
      >
        {/* Confetti — falls from the top of the screen, behind the card. */}
        {!reduce && pieces.map((p) => (
          <motion.span
            key={p.id}
            aria-hidden
            className="absolute top-0"
            style={{ left: `${p.left}%`, width: p.size, height: p.size * 0.6, background: p.color, borderRadius: p.round ? "50%" : 2 }}
            initial={{ y: -30, opacity: 1, rotate: 0 }}
            animate={{ y: "105vh", opacity: [1, 1, 0.6], rotate: 540 }}
            transition={{ duration: p.duration, delay: p.delay, ease: "easeIn" }}
          />
        ))}
        <motion.div
          initial={reduce ? { opacity: 1 } : { scale: 0.6, y: 40, opacity: 0, rotate: -3 }}
          animate={{ scale: 1, y: 0, opacity: 1, rotate: 0 }}
          exit={reduce ? { opacity: 0 } : { scale: 0.85, opacity: 0 }}
          transition={{ type: "spring", stiffness: 300, damping: 18 }}
          className="pointer-events-auto relative w-full max-w-sm rounded-xl border border-[#FCD34D]/60 bg-[#3c4043] p-6 text-center"
        >
          <button type="button" onClick={onClose} aria-label="Dismiss celebration" className="absolute right-4 top-4 rounded-full p-1 text-muted hover:bg-white/10 hover:text-white">
            <X size={18} />
          </button>
          <motion.div
            initial={reduce ? undefined : { rotate: -14, scale: 0.5 }}
            animate={{ rotate: 0, scale: 1 }}
            transition={{ type: "spring", stiffness: 220, damping: 11, delay: 0.08 }}
            className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[#FCD34D] shadow-lg"
          >
            <PartyPopper size={30} className="text-[#2b1d22]" />
          </motion.div>
          <p className="mt-4 text-sm font-black tracking-[0.35em] text-gold">YOU GOT!</p>
          <div className="relative mx-auto mt-4 h-36 w-36 overflow-hidden rounded-2xl border border-white/15" style={{ boxShadow: `0 0 40px ${universeColor(character.universe)}66` }}>
            {character.image ? (
              <Image src={character.image} alt={character.name} fill className="object-cover object-top" sizes="144px" />
            ) : (
              <div className="flex h-full w-full items-center justify-center font-black text-3xl" style={{ background: `linear-gradient(160deg, ${universeColor(character.universe)}, #3c4043)`, textShadow: "0 1px 6px rgba(0,0,0,.55)" }}>
                {character.name.split(" ").map((p) => p[0]).join("").slice(0, 2).toUpperCase()}
              </div>
            )}
          </div>
          <p className="mt-3 text-2xl font-black">{character.name}</p>
          <p className="mt-1 text-sm text-muted">won for <b className="font-num text-2xl text-white">${amount}</b> — they&apos;re on your team now.</p>
          <button type="button" onClick={onClose} className="gradient-bg mt-5 w-full rounded-xl px-6 py-3 font-black transition hover:-translate-y-0.5">
            Next lot →
          </button>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}
