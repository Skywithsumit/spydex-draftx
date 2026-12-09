"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import {
  Menu, X, Play, Trophy, Settings, Users, Globe, CalendarDays,
  Bot, Layers, BookOpen, LogIn, UserRound,
} from "lucide-react";

// Minimalist landing menu (decision 6, Sumit-approved 2026-12-08 22:58
// IST): one fixed top-right MENU button on the clean landing, opening an
// expanded slide-in panel with the FULL real navigation — Characters,
// Universes, Leaderboard, Daily Draft, Solo Role Draft, Collection, How
// to Play, Settings — plus PLAY and the Log in / Continue as Guest auth
// actions. The earlier 3-item version (Play / Leaderboard / Settings)
// violated decision 6 and was replaced. Rendered on the landing only
// (see LandingView); after Play the full Navbar returns.
const NAV_ITEMS = [
  { href: "/characters", label: "Characters", desc: "Browse the full roster", Icon: Users },
  { href: "/anime", label: "Universes", desc: "22 anime universes", Icon: Globe },
  { href: "/leaderboard", label: "Leaderboard", desc: "Top players & XP", Icon: Trophy },
  { href: "/daily", label: "Daily Draft", desc: "Today's seeded deck", Icon: CalendarDays },
  { href: "/solo-role-draft", label: "Solo Role Draft", desc: "Draft a 6-role team solo", Icon: Bot },
  { href: "/collection", label: "Collection", desc: "Your collected legends", Icon: Layers },
  { href: "/how-to-play", label: "How to Play", desc: "Rules & game modes", Icon: BookOpen },
  { href: "/settings", label: "Settings", desc: "Themes, effects & account", Icon: Settings },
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
        className="fixed right-4 top-4 z-50 flex items-center gap-2 rounded-full border border-white/20 bg-[#151522]/80 px-4 py-2.5 text-xs font-black tracking-[0.2em] text-[#FFF3D6] backdrop-blur transition hover:border-[#F9A8D4]/60 hover:bg-[#151522] md:right-6 md:top-6"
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
              className="fixed right-0 top-0 z-[70] flex h-full w-[340px] max-w-[88vw] flex-col overflow-y-auto border-l border-white/15 bg-[#151522]/98 shadow-2xl backdrop-blur"
              initial={{ x: "100%" }}
              animate={{ x: 0 }}
              exit={{ x: "100%" }}
              transition={{ type: "spring", stiffness: 320, damping: 32 }}
            >
              <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
                <span className="text-sm font-black tracking-[0.2em] text-[#FFF3D6]">SPYDEX <span className="text-[#F9A8D4]">DRAFTX</span></span>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close menu"
                  className="rounded-full p-2 text-[#F8FAFC] transition hover:bg-white/10"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="p-4">
                <button
                  type="button"
                  data-testid="menu-play"
                  onClick={() => { setOpen(false); onPlay(); }}
                  className="gradient-bg flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3.5 text-sm font-black text-white transition hover:-translate-y-0.5"
                >
                  <Play size={16} /> PLAY
                </button>
              </div>

              <nav aria-label="Explore" className="px-2 pb-2">
                <p className="px-3 pb-2 text-[10px] font-black tracking-[0.3em] text-[#9DB8A6]">EXPLORE</p>
                {NAV_ITEMS.map(({ href, label, desc, Icon }) => (
                  <Link
                    key={href}
                    href={href}
                    onClick={() => setOpen(false)}
                    className="flex items-center gap-3 rounded-xl px-3 py-3 transition hover:bg-white/5"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/5 text-[#F9A8D4]"><Icon size={17} /></span>
                    <span className="min-w-0">
                      <span className="block text-sm font-bold text-[#F8FAFC]">{label}</span>
                      <span className="block truncate text-xs text-[#9DB8A6]">{desc}</span>
                    </span>
                  </Link>
                ))}
              </nav>

              <div className="mt-auto border-t border-white/10 p-4">
                <p className="px-1 pb-2 text-[10px] font-black tracking-[0.3em] text-[#9DB8A6]">ACCOUNT</p>
                <button
                  type="button"
                  data-testid="menu-login"
                  onClick={() => { setOpen(false); onLogin(); }}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-4 py-3 text-sm font-black text-[#F8FAFC] transition hover:bg-white/10"
                >
                  <LogIn size={16} /> Log in
                </button>
                <button
                  type="button"
                  data-testid="menu-guest"
                  onClick={() => { setOpen(false); onGuest(); }}
                  className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-black text-[#F9A8D4] transition hover:bg-white/5"
                >
                  <UserRound size={16} /> Continue as Guest
                </button>
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </>
  );
}
