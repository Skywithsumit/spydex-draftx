"use client";
import Link from "next/link";
import { useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { Swords, LogOut, Trophy, ChevronRight, Flower2, Settings, Home, Globe, Users, Gamepad2 } from "lucide-react";
import { useAuth } from "@/lib/auth";
import UserAvatar from "@/components/UserAvatar";
import Logo from "@/components/Logo";
import SignInModal from "@/components/SignInModal";

// Top nav (draftparty.me tokens, 2026-12-09 retheme): solid muted-green
// bar, 56px tall, 1px hairline bottom border — no glass, no blur, no
// gradient strip, no neon glow. Active tab: Pale Red text + pale-red
// bottom border. All five section icons share the ink colour (the old
// per-link rainbow tints are gone — one chromatic accent only).
const LINKS = [
  { href: "/dashboard", label: "Dashboard", icon: Home },
  { href: "/games", label: "Games", icon: Gamepad2 },
  { href: "/create", label: "Draft", icon: Swords },
  { href: "/characters", label: "Characters", icon: Users },
  { href: "/anime", label: "Universes", icon: Globe },
  { href: "/leaderboard", label: "Leaderboard", icon: Trophy },
];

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
  // header height (56px) so nothing hides underneath.
  return (
    <header data-testid="navbar" className="fixed inset-x-0 top-0 z-50 h-14 border-b border-[#58765a] bg-[#3f5a44]">
      <div className="mx-auto max-w-7xl px-4 md:px-8 h-full flex items-center justify-between gap-4">
        <Logo />
        <span
          title={mode === "supabase" ? "Connected to Supabase — real accounts, realtime multiplayer" : "Local demo mode — accounts and rooms live only in this browser"}
          className={`hidden 2xl:inline text-caption font-bold rounded-full px-2 py-0.5 ${mode === "supabase" ? "bg-[#22c55e]/15 text-[#86efac]" : "bg-[#f59e0b]/15 text-[#fcd34d]"}`}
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
                className={`flex items-center gap-1.5 rounded-lg px-2 py-2 font-semibold transition ${active ? "text-[#f2a0bc] border-b-2 border-[#f2a0bc]" : "hover:text-[#f5f0e3] hover:bg-white/5 border-b-2 border-transparent"}`}
              >
                <l.icon size={15} /> {l.label}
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
                {user.isGuest && <span className="text-caption font-black bg-[#f59e0b]/15 text-[#f59e0b] rounded-full px-2 py-0.5">GUEST</span>}
              </Link>
              {user.isGuest && <Link href="/login" className="px-3 py-2 text-sm font-bold text-[#f2a0bc]">Log in to save progress</Link>}
              <Link href="/create" className="gradient-bg rounded-lg px-4 py-2 text-sm font-bold flex items-center gap-1.5 transition hover:bg-[#f4afc7]"><Swords size={16} /> Start Battle</Link>
              <Link href="/settings" className="p-2 rounded-lg hover:bg-white/10" title="Settings" aria-label="Settings"><Settings size={18} /></Link>
              <button onClick={async () => { await signOut(); router.push("/"); }} className="p-2 rounded-lg hover:bg-white/10" title="Log out"><LogOut size={18} /></button>
            </>
          ) : (
            <>
              <button data-testid="nav-login" onClick={() => setSignInOpen(true)} className="px-4 py-2 text-sm font-semibold hover:text-[#f5f0e3] text-muted">Log in</button>
              <Link href="/signup" className="gradient-bg rounded-lg px-4 py-2 text-sm font-bold">Sign up</Link>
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
            <div className="mx-4 mb-4 rounded-xl p-2 border border-[#58765a] bg-[#3c4043]">
              <div className="flex items-center gap-2 px-3 pt-2 pb-1 text-caption font-black tracking-[0.25em] text-[#f2a0bc]">
                <Flower2 size={13} /> SAKURA MENU
              </div>
              {LINKS.map((l, i) => (
                <motion.div key={l.href} initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.05 * i }}>
                  <Link href={l.href} onClick={() => setOpen(false)} className="flex items-center gap-3 px-3 py-3 rounded-xl hover:bg-white/5 font-semibold text-sm">
                    <span className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 bg-[#446048] text-[#f5f0e3]">
                      <l.icon size={18} />
                    </span>
                    {l.label}
                    <ChevronRight size={16} className="ml-auto text-muted" />
                  </Link>
                </motion.div>
              ))}
              <motion.div initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.05 * LINKS.length }}>
                <Link href="/settings" onClick={() => setOpen(false)} className="flex items-center gap-3 px-3 py-3 rounded-xl hover:bg-white/5 font-semibold text-sm">
                  <span className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 bg-[#446048] text-[#f5f0e3]">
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
                      {user.isGuest && <span className="text-caption font-black bg-[#f59e0b]/15 text-[#f59e0b] rounded-full px-2 py-0.5">GUEST</span>}
                    </Link>
                    {user.isGuest && <Link href="/login" onClick={() => setOpen(false)} className="mt-1 block px-3 py-2 text-sm font-bold text-[#f2a0bc]">Log in to save progress →</Link>}
                    <Link href="/create" onClick={() => setOpen(false)} className="mt-2 gradient-bg rounded-xl px-4 py-3 font-bold text-center flex items-center justify-center gap-2 text-sm"><Swords size={16} /> Start Battle</Link>
                  </>
                ) : (
                  <div className="flex gap-2">
                    <button data-testid="nav-menu-login" onClick={() => { setOpen(false); setSignInOpen(true); }} className="flex-1 text-center py-2.5 rounded-xl bg-white/10 font-semibold text-sm">Log in</button>
                    <Link href="/signup" onClick={() => setOpen(false)} className="flex-1 text-center py-2.5 rounded-xl gradient-bg font-bold text-sm">Sign up</Link>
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
