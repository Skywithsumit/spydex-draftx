// "SOLD" stamp — shown when the OPPONENT wins a lot (never the YOU GOT
// celebration). A red stamp slams onto the screen, then fades. Like
// YouGotModal it never blocks play: pointer-events-none, auto-dismiss.
"use client";
import { useEffect } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { X } from "lucide-react";

export default function SoldStamp({ characterName, amount, winnerName, onClose }: { characterName: string; amount: number; winnerName: string; onClose: () => void }) {
  const reduce = useReducedMotion();
  useEffect(() => {
    const t = setTimeout(onClose, 2600);
    return () => clearTimeout(t);
  }, [onClose]);
  return (
    <AnimatePresence>
      {/* Defect 4: top-anchored (not centred) — see YouGotModal: the
          stamp sits under the navbar, clear of the bid controls, and
          lives out its own 2.6 s timer (or the player's dismiss click). */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="pointer-events-none fixed inset-0 z-[90] flex items-start justify-center p-4 pt-20"
        role="status"
        aria-label={`${characterName} sold to ${winnerName} for $${amount}`}
      >
        <motion.div
          initial={reduce ? { opacity: 1 } : { scale: 2.2, opacity: 0, rotate: -18 }}
          animate={{ scale: 1, opacity: 1, rotate: -8 }}
          exit={reduce ? { opacity: 0 } : { scale: 0.9, opacity: 0 }}
          transition={{ type: "spring", stiffness: 380, damping: 17 }}
          className="pointer-events-auto relative rounded-2xl border-4 border-[#FF4567] bg-[#3c4043]/95 px-8 py-5 text-center"
        >
          <button type="button" onClick={onClose} aria-label="Dismiss" className="absolute right-2 top-2 rounded-full p-1 text-muted hover:bg-white/10 hover:text-white">
            <X size={16} />
          </button>
          <p className="text-4xl font-black tracking-[0.2em] text-danger">SOLD</p>
          <p className="mt-1 text-sm font-bold text-white">{characterName} → {winnerName}</p>
          <p className="mt-0.5 font-num text-lg font-bold text-muted">${amount}</p>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}
