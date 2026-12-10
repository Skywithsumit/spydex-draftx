"use client";
import { useCallback, useEffect, useRef } from "react";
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
 * ancestor, so the modal is always centred on the viewport.
 *
 * Browser Back while the modal is open closes the modal and leaves the
 * user on the page behind it (defect #11: the modal used to add no
 * history entry, so Back left the page entirely instead of closing it).
 * Opening pushes a same-URL history entry (marked `sdxSignIn`); Back
 * pops it and the popstate handler closes the modal — no URL change,
 * no navigation. Closing from the UI (Back / X / backdrop / Escape)
 * unwinds that entry with history.back(), so the stack is exactly as
 * it was before the modal opened. Sign-in success takes a different
 * path (onAuthComplete): from any page other than "/" the card
 * navigates with router.replace("/"), which itself replaces the pushed
 * entry; from "/" it unwinds the entry instead, so no duplicate "/"
 * is left in the stack (a duplicate would make the next browser Back
 * land on the same page). */
type ModalHistoryState = { sdxSignIn?: boolean };

export default function SignInModal({ open, onClose, prominentGuest = false }: { open: boolean; onClose: () => void; prominentGuest?: boolean }) {
  const reduceMotion = useReducedMotion();
  const onCloseRef = useRef(onClose);
  // Keep the ref fresh without writing it during render (react-hooks/refs
  // forbids ref writes in the render phase); the popstate handler and
  // closeViaHistory read the latest onClose through this ref.
  useEffect(() => { onCloseRef.current = onClose; });
  // True while the history entry this modal pushed is still on the stack.
  const pushedRef = useRef(false);
  // Opening generation, bumped every time the modal opens. closeViaHistory
  // records the generation it unwinds for, so a popstate queued by that
  // close but delivered after the modal was reopened is ignored instead
  // of closing the fresh opening.
  const openIdRef = useRef(0);
  const pendingBackRef = useRef<number | null>(null);

  useEffect(() => {
    if (!open) return;
    openIdRef.current += 1;
    const myId = openIdRef.current;
    // Push once per opening (the state guard also covers a double-invoked
    // effect): a same-URL entry, so Back returns to this exact page.
    const state = window.history.state as ModalHistoryState | null;
    if (!state?.sdxSignIn) window.history.pushState({ sdxSignIn: true }, "");
    pushedRef.current = true;
    const onPop = () => {
      if (!pushedRef.current) return;
      // A popstate queued by an earlier close (closeViaHistory) that is
      // delivered after the modal was reopened belongs to the old
      // opening — ignore it, and clear the token so a later genuine
      // Back press still closes the modal.
      if (pendingBackRef.current !== null && pendingBackRef.current !== myId) {
        pendingBackRef.current = null;
        return;
      }
      pendingBackRef.current = null;
      pushedRef.current = false;
      onCloseRef.current();
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [open]);

  // Close from the UI: unwind the entry this modal pushed — the popstate
  // it fires closes the modal. If the user already navigated away (e.g.
  // the Terms / Privacy link inside the card), the top entry is no
  // longer ours, so just close in place instead of stepping back.
  const closeViaHistory = useCallback(() => {
    // A back is already in flight (double click / double Escape): the
    // queued popstate will close the modal — a second history.back()
    // would step past the page behind the modal.
    if (pendingBackRef.current !== null) return;
    const state = window.history.state as ModalHistoryState | null;
    if (pushedRef.current && state?.sdxSignIn) {
      // Do NOT clear pushedRef here: the popstate handler needs it set
      // to close the modal (clearing it first made Back / X / backdrop /
      // Escape leave the modal open — the handler early-returned).
      pendingBackRef.current = openIdRef.current;
      window.history.back();
    } else {
      pushedRef.current = false;
      onCloseRef.current();
    }
  }, []);

  // Close after sign-in completes. From any page other than "/": close
  // in place — the caller's router.replace("/") itself replaces the
  // entry this modal pushed, so no unwind is needed. From "/": unwind
  // the pushed entry instead, because replace("/") would swap it for a
  // second "/" and the next browser Back would land on the same page.
  // (The caller also skips its replace when already on "/" — see
  // SignInCard — so the unwind is the only history change.)
  const closeForNavigation = useCallback(() => {
    if (pendingBackRef.current !== null) return;
    const state = window.history.state as ModalHistoryState | null;
    if (pushedRef.current && state?.sdxSignIn && window.location.pathname === "/") {
      // Already on "/": unwind the pushed entry instead of closing in
      // place — the caller's router.replace("/") would otherwise swap
      // the pushed entry for a second "/" and the next browser Back
      // would land on the same page ("back does nothing", defect #11).
      pendingBackRef.current = openIdRef.current;
      window.history.back();
      return;
    }
    pushedRef.current = false;
    pendingBackRef.current = null;
    onCloseRef.current();
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") closeViaHistory(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, closeViaHistory]);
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
          <button aria-label="Close sign-in" onClick={closeViaHistory} className="absolute inset-0 bg-black/20 backdrop-blur-[2px] cursor-default" />
          <motion.div
            className="relative w-full max-w-md"
            initial={reduceMotion ? false : { opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduceMotion ? undefined : { opacity: 0, y: 8, scale: 0.98 }}
            transition={{ duration: 0.25, ease: "easeOut" }}
          >
            <SignInCard onClose={closeViaHistory} onAuthComplete={closeForNavigation} prominentGuest={prominentGuest} />
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
