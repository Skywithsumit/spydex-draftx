"use client";
import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { Play, Swords, Crown, Users, ChevronRight } from "lucide-react";
import SakuraBackground from "@/components/SakuraBackground";
import LandingMenu from "@/components/LandingMenu";
import SignInModal from "@/components/SignInModal";
import { playAsGuest, useAuth } from "@/lib/auth";
import { markEntered } from "@/lib/entered";

// Landing redesign (reference image, 2026-12-09): full-bleed dark violet
// hero — the ORIGINAL landing-hero.jpg (new wordmark-free swordsman + moon
// + sakura + pagoda art; the old logo-banner.png does NOT fit here because
// its baked-in "SPYDEX DRAFTX" wordmark sits centre-right and collides
// with the overlaid headline) — with a metallic crown + SPYDEX DRAFTX
// wordmark, the "ANIME DRAFTING UNIVERSE" pill, "DRAFT. BATTLE. DOMINATE.",
// the reference subtext, a hexagon PLAY NOW button and three real feature
// cards. The sage SakuraBackground stays as the base layer underneath
// (the hero art sits on top of it); the minimal footer (AppChrome) carries
// the reference footer text. No navbar, no dead links, no social icons
// (no real SPYDEX accounts exist behind them — open item for Sumit).
//
// The auth modal opens ONLY when the visitor asks to play — PLAY NOW,
// the menu's PLAY, or Log in (2026-12-09: login-on-play; the old
// once-per-tab auto-open is gone, so the landing always loads clean).
// The modal is always dismissible (Escape / backdrop / X). If a session
// already exists, PLAY NOW skips the modal and stays on the homepage
// (entered FullHome) with all options + PLAY — never /dashboard
// (Sumit 2026-12-09: after login, the home page must show everything).
const FEATURE_CARDS = [
  { href: "/create", testid: "landing-feature-draft", Icon: Swords, title: "Draft", desc: "Build Your Team" },
  { href: "/solo-role-draft", testid: "landing-feature-battle", Icon: Crown, title: "Battle", desc: "Compete & Win" },
  { href: "/leaderboard", testid: "landing-feature-dominate", Icon: Users, title: "Dominate", desc: "Rank & Be the Best" },
];

// Silver crown with a violet gem — the reference's crown above the logo,
// drawn as inline SVG so it stays crisp at any size.
function CrownMark() {
  return (
    <svg viewBox="0 0 64 40" className="h-8 w-12 drop-shadow-[0_2px_10px_rgba(168,85,247,0.7)] sm:h-10 sm:w-14" aria-hidden="true">
      <defs>
        <linearGradient id="landing-crown-silver" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset="0.55" stopColor="#D8CCF5" />
          <stop offset="1" stopColor="#8B7BC7" />
        </linearGradient>
        <linearGradient id="landing-crown-gem" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#E9D5FF" />
          <stop offset="1" stopColor="#9333EA" />
        </linearGradient>
      </defs>
      <path d="M6 34 L2 10 L18 20 L32 4 L46 20 L62 10 L58 34 Z" fill="url(#landing-crown-silver)" />
      <path d="M32 12 L37 20 L32 28 L27 20 Z" fill="url(#landing-crown-gem)" />
      <rect x="6" y="34" width="52" height="4" rx="2" fill="url(#landing-crown-silver)" />
    </svg>
  );
}

// Purple energy swoosh under the wordmark, like the reference's slash.
function Swoosh() {
  return (
    <svg viewBox="0 0 320 28" className="mt-1 h-5 w-[min(78vw,320px)] sm:h-6" aria-hidden="true">
      <defs>
        <linearGradient id="landing-swoosh" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#A855F7" stopOpacity="0" />
          <stop offset="0.35" stopColor="#C084FC" />
          <stop offset="0.7" stopColor="#D946EF" />
          <stop offset="1" stopColor="#A855F7" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d="M8 20 C 90 4, 210 4, 312 14" fill="none" stroke="url(#landing-swoosh)" strokeWidth="4" strokeLinecap="round" />
      <path d="M30 24 C 110 12, 210 12, 290 20" fill="none" stroke="url(#landing-swoosh)" strokeWidth="2" strokeLinecap="round" opacity="0.6" />
    </svg>
  );
}

export default function LandingView({ onEntered }: { onEntered: () => void }) {
  const { user, loading, signOut } = useAuth();
  const [authOpen, setAuthOpen] = useState(false);
  // PLAY tapped while the session is still restoring: don't open the
  // auth modal yet — a signed-in user would see a login screen for no
  // reason (the "login page on open" complaint). Wait for the restore
  // to settle, then enter directly if signed in, else open the modal.
  const [playPending, setPlayPending] = useState(false);
  useEffect(() => {
    if (!playPending || loading) return;
    // Deferred so the setStates below are not synchronous setState-in-
    // effect (React Compiler lint) — same pattern as the join page's
    // prefill and the dashboard's local read.
    queueMicrotask(() => {
      setPlayPending(false);
      if (user) { markEntered(); onEntered(); }
      else setAuthOpen(true);
    });
  }, [playPending, loading, user, onEntered]);

  const handlePlay = () => {
    if (loading) { setPlayPending(true); return; }
    if (user) {
      markEntered();
      onEntered();
      return;
    }
    setAuthOpen(true);
  };

  // Menu "Continue as Guest": same flow as the modal's guest button —
  // mint the guest session and stay on the homepage (entered FullHome)
  // with all options + PLAY. If guest play fails, fall back to the
  // auth modal instead of stranding the user. Already signed in? Just
  // enter — never mint a second (guest) session over a real account.
  const handleGuest = async () => {
    if (user) { markEntered(); onEntered(); return; }
    const res = await playAsGuest();
    if (!res.ok) { setAuthOpen(true); return; }
    markEntered();
    onEntered();
  };

  return (
    <div className="relative">
      <SakuraBackground />
      {/* Full-bleed hero art (fixed, above the sage base layer, below the
          content): the moon stays centred on desktop; on mobile the crop
          keeps the moon in frame (55% horizontal anchor). The gradients +
          scrim keep the centred text legible over the bright moon. */}
      <div aria-hidden="true" data-testid="landing-hero-art" className="pointer-events-none fixed inset-0 z-0">
        <Image
          src="/images/landing-hero.jpg"
          alt=""
          fill
          priority
          sizes="100vw"
          className="object-cover object-[55%_center] md:object-center"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#0B0618]/70 via-[#0B0618]/20 to-[#0B0618]/85" />
        <div className="landing-scrim absolute inset-0" />
      </div>
      <LandingMenu onPlay={handlePlay} onLogin={() => setAuthOpen(true)} onGuest={handleGuest} user={user} loading={loading} onLogout={signOut} />
      <section className="relative z-[2] mx-auto flex min-h-[calc(100svh-100px)] w-full max-w-5xl flex-col items-center justify-center px-4 pb-8 pt-14 text-center">
        <div className="flex flex-col items-center">
          <CrownMark />
          <span className="landing-metallic -skew-x-6 font-display text-[clamp(2.6rem,8vw,4.5rem)] font-black italic leading-[0.95] tracking-tight drop-shadow-[0_2px_14px_rgba(0,0,0,0.65)]">
            SPYDEX
            <span className="block">DRAFTX</span>
          </span>
          <Swoosh />
        </div>
        <span className="mt-5 inline-flex items-center gap-2 rounded-full border border-[#C084FC]/50 bg-[#1B1033]/60 px-4 py-1.5 text-caption font-black tracking-[0.3em] text-lilac backdrop-blur-sm sm:text-xs">
          <span aria-hidden="true">✦</span> ANIME DRAFTING UNIVERSE <span aria-hidden="true">✦</span>
        </span>
        <h1 className="mt-5 text-[clamp(2.5rem,8vw,5.5rem)] font-black uppercase italic leading-[0.95] tracking-tight">
          <span className="block text-white drop-shadow-[0_2px_14px_rgba(0,0,0,0.7)]">Draft. Battle.</span>
          <span className="dominate-purple dominate-purple-animated block">Dominate.</span>
        </h1>
        <p className="mt-5 max-w-xl text-base text-lilac drop-shadow-[0_1px_8px_rgba(0,0,0,0.8)] sm:text-lg">
          Draft legendary anime characters with friends, build your dream team, share the code, and battle for the multiverse.
        </p>
        <span className="landing-hex-glow mt-6">
          <button
            type="button"
            data-testid="landing-play-now"
            onClick={handlePlay}
            className="landing-hex inline-flex items-center gap-3 bg-gradient-to-r from-[#7C3AED] via-[#A855F7] to-[#D946EF] px-12 py-4 text-lg font-black tracking-wide text-white transition hover:brightness-110 focus-visible:brightness-125 sm:px-14"
          >
            <Play size={22} fill="currentColor" /> PLAY NOW
          </button>
        </span>
        <div className="mt-8 grid w-full max-w-2xl grid-cols-3 gap-2 sm:gap-4">
          {FEATURE_CARDS.map(({ href, testid, Icon, title, desc }) => (
            <Link
              key={href + title}
              href={href}
              data-testid={testid}
              className="group flex flex-col items-center rounded-2xl border border-white/15 bg-[#150A26]/70 px-2 py-4 backdrop-blur-sm transition hover:-translate-y-0.5 hover:border-[#A855F7]/60 hover:bg-[#1B1033]/85 hover:shadow-[0_0_28px_rgba(168,85,247,0.35)] sm:py-5"
            >
              <Icon size={24} className="text-grape transition group-hover:scale-110" />
              <span className="mt-2 text-sm font-black text-white sm:text-base">{title}</span>
              <span className="mt-0.5 text-center text-caption leading-tight text-lavender sm:text-xs">{desc}</span>
              <ChevronRight size={14} className="mt-1 text-violet opacity-0 transition group-hover:opacity-100" aria-hidden="true" />
            </Link>
          ))}
        </div>
      </section>
      <SignInModal open={authOpen} onClose={() => setAuthOpen(false)} prominentGuest />
    </div>
  );
}
