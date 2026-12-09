"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { Play, Flower2 } from "lucide-react";
import SakuraBackground from "@/components/SakuraBackground";
import LandingMenu from "@/components/LandingMenu";
import SignInModal from "@/components/SignInModal";
import { playAsGuest, useAuth } from "@/lib/auth";
import { hasAuthBeenShown, markAuthShown, markEntered } from "@/lib/entered";

// Clean landing ("/" before Play): sage sakura background, logo banner +
// headline + short tagline, ONE big Play button, the minimalist Menu
// button, and the minimal footer (rendered by AppChrome). No navbar, no
// sections, no ModeButtons grid — those live in the main-app home.
//
// The auth modal auto-opens once per tab for anonymous visitors (flag
// `sdx-auth-shown`) and is always dismissible (Escape / backdrop / X);
// Play reopens it. If a session already exists, Play skips the modal,
// marks the tab entered and goes straight to /dashboard.
export default function LandingView({ onEntered }: { onEntered: () => void }) {
  const router = useRouter();
  const { user, loading } = useAuth();
  const [authOpen, setAuthOpen] = useState(false);

  useEffect(() => {
    if (loading || user) return;
    if (hasAuthBeenShown()) return;
    markAuthShown();
    // Defer a tick: opening the modal is a post-mount UI transition,
    // not a synchronous state sync (avoids a cascading render).
    const t = setTimeout(() => setAuthOpen(true), 0);
    return () => clearTimeout(t);
  }, [loading, user]);

  const handlePlay = () => {
    if (user) {
      markEntered();
      onEntered();
      router.push("/dashboard");
      return;
    }
    setAuthOpen(true);
  };

  // Menu "Continue as Guest": same flow as the modal's guest button —
  // mint the guest session, mark the tab entered, go to /dashboard. If
  // guest play fails, fall back to the auth modal instead of stranding
  // the user.
  const handleGuest = async () => {
    const res = await playAsGuest();
    if (!res.ok) { setAuthOpen(true); return; }
    markEntered();
    onEntered();
    router.push("/dashboard");
  };

  return (
    <div className="relative">
      <SakuraBackground />
      <LandingMenu onPlay={handlePlay} onLogin={() => setAuthOpen(true)} onGuest={handleGuest} />
      <section className="relative z-[2] mx-auto flex min-h-[calc(100vh-120px)] w-full max-w-3xl flex-col items-center justify-center px-4 py-16 text-center">
        <div className="w-full max-w-[560px] overflow-hidden rounded-2xl ring-1 ring-white/15 shadow-[0_0_36px_rgba(139,92,246,0.35)]">
          <Image src="/images/logo-banner.png" alt="SPYDEX DRAFTX — original logo banner" width={2352} height={1008} loading="eager" sizes="(max-width: 640px) 100vw, 560px" className="h-auto w-full" />
        </div>
        <span className="mt-6 inline-flex items-center gap-2 rounded-full border border-[#EC4899]/40 bg-[#EC4899]/15 px-4 py-1.5 text-[10px] font-black tracking-[0.25em] text-[#F9A8D4] sm:text-xs">
          <Flower2 size={14} className="sakura-float" /> SAKURA SEASON IN THE MULTIVERSE
        </span>
        <h1 className="mt-5 text-[clamp(2.75rem,12.5vw,6rem)] font-black uppercase leading-[0.88] tracking-tight">
          <span className="block text-[#FFF3D6]">Draft. Battle.</span>
          <span className="dominate-shimmer dominate-animated block">Dominate.</span>
        </h1>
        <p className="mt-5 max-w-xl text-lg text-[#E4EFE4]">Draft legendary anime characters with friends, anywhere — make a room, share the code, and battle for the multiverse.</p>
        <button
          type="button"
          onClick={handlePlay}
          className="gradient-bg glow mt-10 inline-flex items-center gap-3 rounded-2xl px-10 py-4 text-lg font-black transition hover:-translate-y-0.5"
        >
          <Play size={22} /> PLAY
        </button>
        <p className="mt-4 text-sm text-[#CFE3D6]">Free points-based play — no cash, no betting.</p>
      </section>
      <SignInModal open={authOpen} onClose={() => setAuthOpen(false)} prominentGuest />
    </div>
  );
}
