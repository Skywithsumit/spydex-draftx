"use client";
import { AnimatePresence, motion } from "framer-motion";
import { Sparkles, X } from "lucide-react";
import XpProgress from "./XpProgress";

/** Level-up celebration modal — shown when an XP award pushes the current
 * user over a 100-XP boundary. Current user only; guests never level up. */
export default function LevelUpModal({ level, xp, onClose }: { level: number; xp: number; onClose: () => void }) {
  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4"
        role="dialog"
        aria-modal="true"
        aria-label={`Level ${level} reached`}
        onClick={onClose}
      >
        <motion.div
          initial={{ scale: 0.85, y: 24, opacity: 0 }}
          animate={{ scale: 1, y: 0, opacity: 1 }}
          exit={{ scale: 0.9, opacity: 0 }}
          transition={{ type: "spring", stiffness: 260, damping: 20 }}
          className="relative w-full max-w-sm rounded-3xl border border-[#F59E0B]/50 bg-[#151522] p-8 text-center shadow-[0_0_60px_rgba(245,158,11,0.35)]"
          onClick={(e) => e.stopPropagation()}
        >
          <button type="button" onClick={onClose} aria-label="Close" className="absolute right-4 top-4 rounded-full p-1 text-[#9CA3AF] hover:bg-white/10 hover:text-white">
            <X size={18} />
          </button>
          <motion.div
            initial={{ rotate: -12, scale: 0.6 }}
            animate={{ rotate: 0, scale: 1 }}
            transition={{ type: "spring", stiffness: 200, damping: 12, delay: 0.1 }}
            className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-br from-[#F59E0B] to-[#EC4899] shadow-lg"
          >
            <Sparkles size={30} className="text-white" />
          </motion.div>
          <p className="mt-4 text-xs font-black tracking-[0.3em] text-[#FCD34D]">LEVEL UP!</p>
          <p className="mt-1 text-5xl font-black text-white">Level {level}</p>
          <p className="mt-2 text-sm text-[#9CA3AF]">You earned enough XP to reach Level {level}. Keep drafting — the next level is 100 XP away.</p>
          <div className="mt-5">
            <XpProgress xp={xp} />
          </div>
          <button type="button" onClick={onClose} className="gradient-bg mt-6 w-full rounded-xl px-6 py-3 font-black text-white transition hover:-translate-y-0.5">
            Keep playing
          </button>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}
