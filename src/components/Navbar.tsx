"use client";
import Link from "next/link";
import { useState, type CSSProperties } from "react";
import { usePathname, useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { Swords, LogOut, Trophy, ChevronRight, Flower2, Settings, Home, Globe, Users, Gamepad2 } from "lucide-react";
import { useAuth } from "@/lib/auth";
import UserAvatar from "@/components/UserAvatar";
import Logo from "@/components/Logo";
import SignInModal from "@/components/SignInModal";

// Sakura Eclipse navbar (2026-12-09 dashboard redesign): the app chrome
// carries the five main sections — Dashboard, Draft, Characters, Universes,
// Leaderboard — with the active tab in a purple gradient + glowing bottom
// border, matching the dashboard reference.
const LINKS = [
  { href: "/dashboard", label: "Dashboard", icon: Home, tint: "#B04CFF" },
  { href: "/games", label: "Games", icon: Gamepad2, tint: "#A855F7" },
  { href: "/create", label: "Draft", icon: Swords, tint: "#F472B6" },
  { href: "/characters", label: "Characters", icon: Users, tint: "#60A5FA" },
  { href: "/anime", label: "Universes", icon: Globe, tint: "#34D399" },
  { href: "/leaderboard", label: "Leaderboard", icon: Trophy, tint: "#F59E0B" },
];

// Premium navbar glass (2026-12-09, Sumit: "transparent aur bhi acha
// kardo"): a true see-through bar — the sage field and the falling
// sakura petals show through it, and the strong blur keeps the links
// legible over the moving petals. Inline style, NOT the glass-strong
// class: .glass-strong in globals.css is unlayered (alpha .85, so it
// reads as a solid bar) and would beat any Tailwind bg utility, and the
// theme overrides re-tint it. Inline wins over all classes, so the glass
// is identical in every theme and over both backgrounds it sits on (the
// sage home field #435146 and the dark app pages #080810).
const NAV_GLASS: CSSProperties = {
  background: "rgba(25, 22, 45, 0.45)",
  backdropFilter: "blur(22px) saturate(1.6)",
  WebkitBackdropFilter: "blur(22px) saturate(1.6)",
};

export default function Navbar() {
  const router = useRouter();
  const pathname = usePathname();
  const { user, loading, mode, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const [signInOpen, setSignInOpen] = useState(false);
  // Fixed (not sticky): sticky stops pinning when an ancestor creates a
  // scroll container / containing block, which left the nav floating
  // mid-page over the character grid (usability audit). Fixed always
  // pins to the viewport top; AppChrome offsets page content by the
  // header height (66px) so nothing hides underneath.
  return (
    <header data-testid="navbar" style={NAV_GLASS} className="fixed inset-x-0 top-0 z-50 border-b border-white/10 shadow-[0_10px_40px_rgba(0,0,0,0.28),inset_0_1px_0_rgba(255,255,255,0.08)]">
      <div className="h-[2px] bg-gradient-to-r from-[#8B5CF6] via-[#E040FB] to-[#38BDF8] opacity-70" />
      <div className="mx-auto max-w-[1600px] px-4 md:px-8 h-16 flex items-center justify-between gap-4">
        <Logo />
        <span
          title={mode === "supabase" ? "Connected to Supabase — real accounts, realtime multiplayer" : "Local demo mode — accounts and rooms live only in this browser"}
          className={`hidden 2xl:inline text-caption font-bold rounded-full px-2 py-0.5 ${mode === "supabase" ? "bg-green-400/15 text-green-300" : "bg-amber-400/15 text-amber-300"}`}
        >
          {mode === "supabase" ? "● Live" : "Local demo"}
        </span>
        <nav className="hidden xl:flex items-center gap-1 text-sm text-muted" aria-label="Main">
          {LINKS.map((l) => {
            const active = pathname === l.href || (l.href !== "/dashboard" && pathname.startsWith(l.href));
            return (
              <Link
                key={l.href}
                href={l.href}
                aria-current={active ? "page" : undefined}
                className={`flex items-center gap-1.5 rounded-lg px-2 py-2 font-semibold transition ${active ? "bg-gradient-to-r from-[#9333EA]/50 to-[#B04CFF]/40 text-white shadow-[0_0_18px_rgba(176,76,255,0.45)] border-b-2 border-[#B04CFF]" : "hover:text-white hover:bg-white/5 border-b-2 border-transparent"}`}
              >
                <l.icon size={15} style={{ color: l.tint }} /> {l.label}
              </Link>
            );
          })}
        </nav>
        <div className="hidden md:flex items-center gap-2">
          {loading ? (
            // Session still restoring: a neutral skeleton, NEVER the
            // signed-out Log in / Sign up buttons — a signed-in user must
            // not see login options flash before their name appears
            // (Sumit 2026-12-09: after login, no login/signup option).
            <span aria-hidden="true" className="h-9 w-24 animate-pulse rounded-lg bg-white/10" />
          ) : user ? (
            <>
              <Link href="/dashboard" className="flex items-center gap-2 text-sm font-semibold">
                <UserAvatar name={user.username} color={user.avatarColor} avatarUrl={user.avatarUrl} size={32} />
                <span className="hidden min-[1400px]:inline">{user.username}</span>
                {user.isGuest && <span className="text-caption font-black bg-amber-400/15 text-amber-300 rounded-full px-2 py-0.5">GUEST</span>}
              </Link>
              {user.isGuest && <Link href="/login" className="px-3 py-2 text-sm font-bold text-accent">Log in to save progress</Link>}
              <Link href="/create" className="gradient-bg rounded-lg px-4 py-2 text-sm font-bold flex items-center gap-1.5 transition hover:-translate-y-0.5 hover:shadow-[0_8px_30px_rgba(224,64,251,0.45)]"><Swords size={16} /> Start Battle</Link>
              <Link href="/settings" className="p-2 rounded-lg hover:bg-white/10" title="Settings" aria-label="Settings"><Settings size={18} /></Link>
              <button onClick={async () => { await signOut(); router.push("/"); }} className="p-2 rounded-lg hover:bg-white/10" title="Log out"><LogOut size={18} /></button>
            </>
          ) : (
            <>
              <button data-testid="nav-login" onClick={() => setSignInOpen(true)} className="px-4 py-2 text-sm font-semibold hover:text-white text-muted">Log in</button>
              <Link href="/signup" className="gradient-bg sakura-glow rounded-lg px-4 py-2 text-sm font-bold">Sign up</Link>
              <Link href="/settings" className="p-2 rounded-lg hover:bg-white/10" title="Settings" aria-label="Settings"><Settings size={18} /></Link>
            </>
          )}
        </div>
        <button
          data-testid="nav-menu-button"
          className={`menu-btn xl:hidden ${open ? "open" : ""}`}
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
            data-testid="nav-menu-panel"
            className="xl:hidden overflow-hidden"
          >
            <div data-testid="nav-menu-panel-glass" style={NAV_GLASS} className="mx-4 mb-4 rounded-2xl p-2 border-t-2 border-t-[#EC4899]/60 shadow-[0_16px_40px_rgba(0,0,0,0.35)]">
              <div className="flex items-center gap-2 px-3 pt-2 pb-1 text-caption font-black tracking-[0.25em] text-pink">
                <Flower2 size={13} /> SAKURA MENU
              </div>
              {LINKS.map((l, i) => (
                <motion.div key={l.href} initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.05 * i }}>
                  <Link href={l.href} onClick={() => setOpen(false)} className="flex items-center gap-3 px-3 py-3 rounded-xl hover:bg-white/5 font-semibold text-sm">
                    <span className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0" style={{ background: `${l.tint}22`, color: l.tint }}>
                      <l.icon size={18} />
                    </span>
                    {l.label}
                    <ChevronRight size={16} className="ml-auto text-muted" />
                  </Link>
                </motion.div>
              ))}
              <motion.div initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.05 * LINKS.length }}>
                <Link href="/settings" onClick={() => setOpen(false)} className="flex items-center gap-3 px-3 py-3 rounded-xl hover:bg-white/5 font-semibold text-sm">
                  <span className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0" style={{ background: "#00E89D22", color: "#00E89D" }}>
                    <Settings size={18} />
                  </span>
                  Settings
                  <ChevronRight size={16} className="ml-auto text-muted" />
                </Link>
              </motion.div>
              <div className="border-t border-white/5 mt-1 pt-3 px-1 pb-1">
                {loading ? (
                  // Same rule as the desktop header: no Log in / Sign up
                  // while the session is still restoring.
                  <span aria-hidden="true" className="block h-11 animate-pulse rounded-xl bg-white/10" />
                ) : user ? (
                  <>
                    <Link href="/dashboard" onClick={() => setOpen(false)} className="flex items-center gap-3 px-3 py-2 text-sm font-semibold">
                      <UserAvatar name={user.username} color={user.avatarColor} avatarUrl={user.avatarUrl} size={32} />
                      {user.username}
                      {user.isGuest && <span className="text-caption font-black bg-amber-400/15 text-amber-300 rounded-full px-2 py-0.5">GUEST</span>}
                    </Link>
                    {user.isGuest && <Link href="/login" onClick={() => setOpen(false)} className="mt-1 block px-3 py-2 text-sm font-bold text-accent">Log in to save progress →</Link>}
                    <Link href="/create" onClick={() => setOpen(false)} className="mt-2 gradient-bg sakura-glow rounded-xl px-4 py-3 font-bold text-center flex items-center justify-center gap-2 text-sm"><Swords size={16} /> Start Battle</Link>
                  </>
                ) : (
                  <div className="flex gap-2">
                    <button data-testid="nav-menu-login" onClick={() => { setOpen(false); setSignInOpen(true); }} className="flex-1 text-center py-2.5 rounded-xl bg-white/10 font-semibold text-sm">Log in</button>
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
