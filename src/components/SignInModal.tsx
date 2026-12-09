"use client";
import { useEffect } from "react";
import SignInCard from "./SignInCard";

/** Sign-in modal over the current page, like the reference: backdrop blur,
 * Escape / backdrop click / X to close. */
export default function SignInModal({ open, onClose, prominentGuest = false }: { open: boolean; onClose: () => void; prominentGuest?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Sign in or sign up">
      <button aria-label="Close sign-in" onClick={onClose} className="absolute inset-0 bg-black/70 backdrop-blur-sm cursor-default" />
      <div className="relative w-full max-w-md">
        <SignInCard onClose={onClose} prominentGuest={prominentGuest} />
      </div>
    </div>
  );
}
