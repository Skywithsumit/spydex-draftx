// BattleConfetti — victory confetti in pure framer-motion pieces (no
// canvas). Deterministic positions from the piece index so renders are
// stable; the parent only renders it when motion is allowed.
"use client";
import { motion } from "framer-motion";

const COLORS = ["#F59E0B", "#EC4899", "#8B5CF6", "#38BDF8", "#00E89D", "#FCD34D"];
const COUNT = 42;

export default function BattleConfetti() {
  return (
    <div data-testid="battle-confetti" aria-hidden className="absolute inset-0 overflow-hidden pointer-events-none">
      {Array.from({ length: COUNT }, (_, i) => {
        const left = (i * 37 + 11) % 100;
        const delay = (i % 9) * 0.22;
        const dur = 2.4 + (i % 5) * 0.35;
        const size = 6 + (i % 3) * 3;
        return (
          <motion.span
            key={i}
            className="battle-confetti-piece absolute rounded-[2px]"
            style={{ left: `${left}%`, top: -14, width: size, height: size * 0.7, background: COLORS[i % COLORS.length] }}
            initial={{ y: -16, opacity: 0, rotate: 0 }}
            animate={{ y: 420, opacity: [0, 1, 1, 0.6], rotate: 360 + (i % 4) * 90 }}
            transition={{ duration: dur, delay, repeat: Infinity, repeatDelay: 1.6, ease: "easeIn" }}
          />
        );
      })}
    </div>
  );
}
