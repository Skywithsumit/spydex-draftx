"use client";
import { useEffect } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import SignInCard from "./SignInCard";

/** Sign-in modal over the current page, like the reference: backdrop blur,
 * Escape / backdrop click / X / Back to close. The backdrop is nearly
 * transparent (a faint tint + a whisper of blur) so the home page — and
 * the falling sakura — stay clearly visible behind the login; the card
 * itself keeps its own solid glass background so it stays readable.
 * Close animates out (fade + slight rise) instead of unmounting
 * instantly, so going back to home feels smooth.
 *
 * Rendered through a portal into document.body, NOT inside the navbar /
 * hero tree: an ancestor with a running entrance transform (the home
 * hero section) makes a `fixed` overlay lay out relative to that
 * ancestor instead of the viewport — on mobile the card landed below
 * the fold until the transform finished. A portal has no transformed
 * ancestor, so the modal is always centred on the viewport. */
export default function SignInModal({ open, onClose, prominentGuest = false }: { open: boolean; onClose: () => void; prominentGuest?: boolean }) {
  const reduceMotion = useReducedMotion();
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  // Never evaluated during SSR: `open` starts false on the server, and
  // `document` does not exist there.
  if (typeof document === "undefined") return null;
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[100] flex items-center justify-center p-4"
          role="dialog" aria-modal="true" aria-label="Sign in or sign up"
          initial={reduceMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={reduceMotion ? undefined : { opacity: 0 }}
          transition={{ duration: 0.2 }}
        >
          <button aria-label="Close sign-in" onClick={onClose} className="absolute inset-0 bg-black/20 backdrop-blur-[2px] cursor-default" />
          <motion.div
            className="relative w-full max-w-md"
            initial={reduceMotion ? false : { opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduceMotion ? undefined : { opacity: 0, y: 8, scale: 0.98 }}
            transition={{ duration: 0.25, ease: "easeOut" }}
          >
            <SignInCard onClose={onClose} prominentGuest={prominentGuest} />
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
