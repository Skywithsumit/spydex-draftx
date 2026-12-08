"use client";
import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { Swords, LogOut, Users, Globe, Trophy, BookOpen, ChevronRight, Flower2, Settings } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { initials } from "@/lib/store";
import Logo from "@/components/Logo";
import SignInModal from "@/components/SignInModal";

const LINKS = [
  { href: "/characters", label: "Characters", icon: Users, tint: "#A78BFA" },
  { href: "/anime", label: "Universes", icon: Globe, tint: "#38BDF8" },
  { href: "/leaderboard", label: "Leaderboard", icon: Trophy, tint: "#F59E0B" },
  { href: "/how-to-play", label: "How to Play", icon: BookOpen, tint: "#EC4899" },
];

export default function Navbar() {
  const router = useRouter();
  const { user, mode, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const [signInOpen, setSignInOpen] = useState(false);
  return (
    <header className="sticky top-0 z-50 glass-strong border-b border-[#8B5CF6]/30 shadow-[0_8px_30px_rgba(0,0,0,0.45)]">
      <div className="h-[2px] bg-gradient-to-r from-[#8B5CF6] via-[#E040FB] to-[#38BDF8] opacity-70" />
      <div className="mx-auto max-w-7xl px-4 h-16 flex items-center justify-between gap-4">
        <Logo />
        <span
          title={mode === "supabase" ? "Connected to Supabase — real accounts, realtime multiplayer" : "Local demo mode — accounts and rooms live only in this browser"}
          className={`hidden lg:inline text-[10px] font-bold rounded-full px-2 py-0.5 ${mode === "supabase" ? "bg-green-400/15 text-green-300" : "bg-amber-400/15 text-amber-300"}`}
        >
          {mode === "supabase" ? "● Live" : "Local demo"}
        </span>
        <nav className="hidden md:flex items-center gap-6 text-sm text-[#9CA3AF]">
          {LINKS.map((l) => (
            <Link key={l.href} href={l.href} className="nav-link hover:text-white flex items-center gap-1.5">
              <l.icon size={15} style={{ color: l.tint }} /> {l.label}
            </Link>
          ))}
        </nav>
        <div className="hidden md:flex items-center gap-2">
          {user ? (
            <>
              <Link href="/dashboard" className="flex items-center gap-2 text-sm font-semibold">
                <span className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold" style={{ background: user.avatarColor }}>{initials(user.username)}</span>
                {user.username}
                {user.isGuest && <span className="text-[10px] font-black bg-amber-400/15 text-amber-300 rounded-full px-2 py-0.5">GUEST</span>}
              </Link>
              {user.isGuest && <Link href="/login" className="px-3 py-2 text-sm font-bold text-[#A78BFA]">Log in</Link>}
              <Link href="/create" className="gradient-bg rounded-lg px-4 py-2 text-sm font-bold flex items-center gap-1.5 transition hover:-translate-y-0.5 hover:shadow-[0_8px_30px_rgba(224,64,251,0.45)]"><Swords size={16} /> Start Battle</Link>
              <Link href="/settings" className="p-2 rounded-lg hover:bg-white/10" title="Settings" aria-label="Settings"><Settings size={18} /></Link>
              <button onClick={async () => { await signOut(); router.push("/"); }} className="p-2 rounded-lg hover:bg-white/10" title="Log out"><LogOut size={18} /></button>
            </>
          ) : (
            <>
              <button onClick={() => setSignInOpen(true)} className="px-4 py-2 text-sm font-semibold hover:text-white text-[#9CA3AF]">Log in</button>
              <Link href="/signup" className="gradient-bg sakura-glow rounded-lg px-4 py-2 text-sm font-bold">Sign up</Link>
              <Link href="/settings" className="p-2 rounded-lg hover:bg-white/10" title="Settings" aria-label="Settings"><Settings size={18} /></Link>
            </>
          )}
        </div>
        <button
          className={`menu-btn md:hidden ${open ? "open" : ""}`}
          onClick={() => setOpen(!open)}
          aria-label={open ? "Close menu" : "Open menu"}
          aria-expanded={open}
        >
          <span className="lines" aria-hidden="true"><span /><span /><span /></span>
          {open ? "CLOSE" : "MENU"}
        </button>
      </div>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -10, height: 0 }}
            animate={{ opacity: 1, y: 0, height: "auto" }}
            exit={{ opacity: 0, y: -10, height: 0 }}
            transition={{ duration: 0.22, ease: "easeOut" }}
            className="md:hidden overflow-hidden"
          >
            <div className="mx-4 mb-4 rounded-2xl glass p-2 border-t-2 border-t-[#EC4899]/60">
              <div className="flex items-center gap-2 px-3 pt-2 pb-1 text-[10px] font-black tracking-[0.25em] text-[#F9A8D4]">
                <Flower2 size={13} /> SAKURA MENU
              </div>
              {LINKS.map((l, i) => (
                <motion.div key={l.href} initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.05 * i }}>
                  <Link href={l.href} onClick={() => setOpen(false)} className="flex items-center gap-3 px-3 py-3 rounded-xl hover:bg-white/5 font-semibold text-sm">
                    <span className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0" style={{ background: `${l.tint}22`, color: l.tint }}>
                      <l.icon size={18} />
                    </span>
                    {l.label}
                    <ChevronRight size={16} className="ml-auto text-[#9CA3AF]" />
                  </Link>
                </motion.div>
              ))}
              <motion.div initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.05 * LINKS.length }}>
                <Link href="/settings" onClick={() => setOpen(false)} className="flex items-center gap-3 px-3 py-3 rounded-xl hover:bg-white/5 font-semibold text-sm">
                  <span className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0" style={{ background: "#00E89D22", color: "#00E89D" }}>
                    <Settings size={18} />
                  </span>
                  Settings
                  <ChevronRight size={16} className="ml-auto text-[#9CA3AF]" />
                </Link>
              </motion.div>
              <div className="border-t border-white/5 mt-1 pt-3 px-1 pb-1">
                {user ? (
                  <>
                    <Link href="/dashboard" onClick={() => setOpen(false)} className="flex items-center gap-3 px-3 py-2 text-sm font-semibold">
                      <span className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold" style={{ background: user.avatarColor }}>{initials(user.username)}</span>
                      {user.username}
                      {user.isGuest && <span className="text-[10px] font-black bg-amber-400/15 text-amber-300 rounded-full px-2 py-0.5">GUEST</span>}
                    </Link>
                    {user.isGuest && <Link href="/login" onClick={() => setOpen(false)} className="mt-1 block px-3 py-2 text-sm font-bold text-[#A78BFA]">Log in to save progress →</Link>}
                    <Link href="/create" onClick={() => setOpen(false)} className="mt-2 gradient-bg sakura-glow rounded-xl px-4 py-3 font-bold text-center flex items-center justify-center gap-2 text-sm"><Swords size={16} /> Start Battle</Link>
                  </>
                ) : (
                  <div className="flex gap-2">
                    <button onClick={() => { setOpen(false); setSignInOpen(true); }} className="flex-1 text-center py-2.5 rounded-xl bg-white/10 font-semibold text-sm">Log in</button>
                    <Link href="/signup" onClick={() => setOpen(false)} className="flex-1 text-center py-2.5 rounded-xl gradient-bg sakura-glow font-bold text-sm">Sign up</Link>
                  </div>
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      <SignInModal open={signInOpen} onClose={() => setSignInOpen(false)} />
    </header>
  );
}
