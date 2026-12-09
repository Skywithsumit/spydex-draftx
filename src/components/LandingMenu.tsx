"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { AnimatePresence, motion } from "framer-motion";
import {
  Menu, X, Play, Trophy, Settings, Users, Globe, CalendarDays,
  Bot, Layers, BookOpen, LogIn, UserRound, ChevronRight, Gamepad2,
} from "lucide-react";

// Landing menu (decision 6, Sumit-approved 2026-12-08 22:58 IST): one fixed
// top-right MENU button on the landing, opening a slide-in panel with the
// FULL real navigation — Characters, Universes, Leaderboard, Daily Draft,
// Solo Role Draft, Collection, How to Play, Settings — plus PLAY and the
// Log in / Continue as Guest auth actions. Rendered on the landing only
// (see LandingView); after Play the full Navbar returns.
//
// Redesign (reference image, 2026-12-09): dark violet panel with glowing
// purple borders, the emblem + SPYDEX DRAFTX header, a hexagon gradient
// PLAY button, and one row per nav item with its icon on the left and an
// ORIGINAL SPYDEX portrait on the right (public/characters/ — the
// reference's thumbnails are copyrighted anime characters and are NOT
// copied). The reference's social-icons row (Discord/YouTube/Instagram/X)
// is OMITTED — no real SPYDEX accounts exist behind it (open item for
// Sumit); the panel footer instead states the free-play rule.
const NAV_ITEMS = [
  { href: "/games", slug: "games", label: "Play Games", desc: "14 party games — 5 live now", Icon: Gamepad2, thumb: "/characters/saitama.jpg", thumbAlt: "Saitama — original SPYDEX portrait" },
  { href: "/characters", slug: "characters", label: "Characters", desc: "Browse the full roster", Icon: Users, thumb: "/characters/luffy-gear5.jpg", thumbAlt: "Luffy (Gear 5) — original SPYDEX portrait" },
  { href: "/anime", slug: "universes", label: "Universes", desc: "22 anime universes", Icon: Globe, thumb: "/characters/kakashi.jpg", thumbAlt: "Kakashi — original SPYDEX portrait" },
  { href: "/leaderboard", slug: "leaderboard", label: "Leaderboard", desc: "Top players & XP", Icon: Trophy, thumb: "/characters/goku-ui.jpg", thumbAlt: "Goku (Ultra Instinct) — original SPYDEX portrait" },
  { href: "/daily", slug: "daily", label: "Daily Draft", desc: "Today's seeded deck", Icon: CalendarDays, thumb: "/characters/ichigo-bankai.jpg", thumbAlt: "Ichigo (Bankai) — original SPYDEX portrait" },
  { href: "/solo-role-draft", slug: "solo", label: "Solo Role Draft", desc: "Draft a 6-role team solo", Icon: Bot, thumb: "/characters/sasuke-rinnegan.jpg", thumbAlt: "Sasuke (Rinnegan) — original SPYDEX portrait" },
  { href: "/collection", slug: "collection", label: "Collection", desc: "Your collected legends", Icon: Layers, thumb: "/characters/gojo.jpg", thumbAlt: "Gojo — original SPYDEX portrait" },
  { href: "/how-to-play", slug: "how-to-play", label: "How to Play", desc: "Rules & game modes", Icon: BookOpen, thumb: "/characters/tanjiro.jpg", thumbAlt: "Tanjiro — original SPYDEX portrait" },
  { href: "/settings", slug: "settings", label: "Settings", desc: "Themes, effects & account", Icon: Settings, thumb: "/characters/vegeta-ue.jpg", thumbAlt: "Vegeta (Ultra Ego) — original SPYDEX portrait" },
];

export default function LandingMenu({
  onPlay,
  onLogin,
  onGuest,
}: {
  onPlay: () => void;
  onLogin: () => void;
  onGuest: () => void;
}) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open ]);

  return (
    <>
      <button
        type="button"
        data-testid="landing-menu-button"
        onClick={() => setOpen(!open)}
        aria-label={open ? "Close menu" : "Open menu"}
        aria-expanded={open}
        className="fixed right-4 top-4 z-50 flex items-center gap-2 rounded-full border border-[#A855F7]/50 bg-[#150A26]/80 px-4 py-2.5 text-xs font-black tracking-[0.2em] text-white backdrop-blur transition hover:border-[#D946EF]/70 hover:bg-[#1B1033] hover:shadow-[0_0_20px_rgba(168,85,247,0.45)] md:right-6 md:top-6"
      >
        {open ? <X size={16} /> : <Menu size={16} />}
        MENU
      </button>
      <AnimatePresence>
        {open && (
          <>
            <motion.button
              type="button"
              aria-label="Close menu"
              onClick={() => setOpen(false)}
              className="fixed inset-0 z-[60] cursor-default bg-black/60 backdrop-blur-[2px]"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
            />
            <motion.aside
              data-testid="landing-menu-panel"
              role="dialog"
              aria-label="Menu"
              className="fixed right-0 top-0 z-[70] flex h-full w-[360px] max-w-[92vw] flex-col overflow-y-auto border-l border-[#A855F7]/40 bg-[linear-gradient(180deg,#241243_0%,#150A26_55%,#0E0618_100%)] shadow-[0_0_60px_rgba(168,85,247,0.35)] backdrop-blur"
              initial={{ x: "100%" }}
              animate={{ x: 0 }}
              exit={{ x: "100%" }}
              transition={{ type: "spring", stiffness: 320, damping: 32 }}
            >
              <div className="flex items-center justify-between border-b border-[#A855F7]/25 px-5 py-4">
                <span className="flex items-center gap-2.5">
                  <Image src="/images/logo-emblem.png" alt="" width={36} height={36} className="h-9 w-9 rounded-full object-cover ring-2 ring-[#FF2D2D]/70" />
                  <span className="text-sm font-black tracking-[0.18em] text-white">
                    SPYDEX <span className="text-[#C084FC]">DRAFTX</span>
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close menu"
                  className="rounded-full p-2 text-white transition hover:bg-white/10"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="p-3">
                <span className="landing-hex-glow block">
                  <button
                    type="button"
                    data-testid="menu-play"
                    onClick={() => { setOpen(false); onPlay(); }}
                    className="landing-hex flex w-full items-center justify-center gap-2 bg-gradient-to-r from-[#7C3AED] via-[#A855F7] to-[#D946EF] px-4 py-3.5 text-sm font-black tracking-wide text-white transition hover:brightness-110 focus-visible:brightness-125"
                  >
                    <Play size={16} fill="currentColor" /> PLAY
                  </button>
                </span>
              </div>

              <nav aria-label="Explore" className="px-3 pb-2">
                <p className="px-2 pb-2 text-[10px] font-black tracking-[0.3em] text-[#C4B5FD]">EXPLORE</p>
                {NAV_ITEMS.map(({ href, slug, label, desc, Icon, thumb, thumbAlt }) => (
                  <Link
                    key={href}
                    href={href}
                    data-testid={`menu-nav-${slug}`}
                    onClick={() => setOpen(false)}
                    className="group mb-1 flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 transition hover:border-[#A855F7]/60 hover:bg-[#A855F7]/10 hover:shadow-[0_0_20px_rgba(168,85,247,0.25)]"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#A855F7]/15 text-[#C084FC]"><Icon size={17} /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-bold text-white">{label}</span>
                      <span className="block truncate text-xs text-[#C4B5FD]">{desc}</span>
                    </span>
                    <span className="relative h-11 w-10 shrink-0 overflow-hidden rounded-lg ring-1 ring-white/20">
                      <Image src={thumb} alt={thumbAlt} width={80} height={96} loading="lazy" className="h-full w-full object-cover object-top transition duration-300 group-hover:scale-105" />
                    </span>
                    <ChevronRight size={16} className="shrink-0 text-[#A855F7]" aria-hidden="true" />
                  </Link>
                ))}
              </nav>

              <div className="mt-auto border-t border-[#A855F7]/25 p-4">
                <p className="px-1 pb-2 text-[10px] font-black tracking-[0.3em] text-[#C4B5FD]">ACCOUNT</p>
                <button
                  type="button"
                  data-testid="menu-login"
                  onClick={() => { setOpen(false); onLogin(); }}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#A855F7]/60 bg-[#A855F7]/10 px-4 py-3 text-sm font-black text-white shadow-[0_0_18px_rgba(168,85,247,0.25)] transition hover:bg-[#A855F7]/20"
                >
                  <LogIn size={16} /> Log in
                </button>
                <button
                  type="button"
                  data-testid="menu-guest"
                  onClick={() => { setOpen(false); onGuest(); }}
                  className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-black text-[#E9D5FF] transition hover:bg-white/5"
                >
                  <UserRound size={16} /> Continue as Guest
                </button>
                <p className="mt-3 text-center text-[11px] leading-relaxed text-[#9D8EC7]">Free points-based play — no cash, no betting.</p>
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </>
  );
}
