"use client";
import Link from "next/link";
import { Gamepad2, User, BookOpen, Mail } from "lucide-react";
import Logo from "@/components/Logo";
import { useAuth } from "@/lib/auth";

// App-view footer — it blends with the page it sits on: NO background of
// its own (no mountains image, no dark overlay). The page background shows
// through — sage #435146 on the entered homepage, the theme body colour
// elsewhere — so the footer never looks like a separate dark block. The
// bottom copyright bar shares that same background; only a subtle top
// border separates it (2026-12-09 footer colour-match fix).
//
// Auth-aware Learn column (Sumit 2026-12-09): after login, neither the
// "Log in" nor the "Sign up" link appears. Signed out, both links show;
// a guest sees only the upgrade path ("Log in to save progress"); a full
// account sees neither. While the session is still restoring, show
// neither — the flash of login options is the same bug.
export default function Footer() {
  const { user, loading } = useAuth();
  return (
    <footer className="relative border-t border-white/10">
      {/* Gradient top border: purple -> magenta -> cyan, with a pink glow. */}
      <div className="relative z-10 h-[2px] bg-gradient-to-r from-[#8B5CF6] via-[#E040FB] to-[#38BDF8] shadow-[0_0_24px_rgba(224,64,251,0.9)]" />
      <div className="relative mx-auto max-w-7xl px-4 py-12 grid gap-8 md:grid-cols-4 text-sm">
        <div>
          <Logo compact />
          <p className="text-muted mt-3">Draft your legends. Dominate the multiverse. Free points-based play — no cash, no betting, no prizes.</p>
          <p className="text-sm mt-4">Made by <span className="font-bold text-white">Spydex</span></p>
          <a href="mailto:spydexdraftx@gmail.com" className="mt-1.5 inline-flex items-center gap-2 text-sm font-semibold text-accent hover:text-white transition"><Mail size={15} /> spydexdraftx@gmail.com</a>
        </div>
        <div><div className="font-bold mb-3 flex items-center gap-2"><Gamepad2 size={16} className="text-accent" /> Play</div><div className="flex flex-col gap-2 text-muted"><Link href="/create">Create Battle</Link><Link href="/join">Join Room</Link><Link href="/characters">Characters</Link><Link href="/leaderboard">Leaderboard</Link></div></div>
        <div><div className="font-bold mb-3 flex items-center gap-2"><User size={16} className="text-accent" /> Account</div><div className="flex flex-col gap-2 text-muted"><Link href="/dashboard">Dashboard</Link><Link href="/history">Battle History</Link><Link href="/settings">Settings</Link><Link href="/admin">Admin</Link></div></div>
        <div><div className="font-bold mb-3 flex items-center gap-2"><BookOpen size={16} className="text-accent" /> Learn</div><div className="flex flex-col gap-2 text-muted"><Link href="/how-to-play">How to Play</Link><Link href="/anime">Anime Universes</Link>{!loading && !user && (<><Link href="/login">Log in</Link><Link href="/signup">Sign up</Link></>)}{!loading && user?.isGuest && <Link href="/login">Log in to save progress</Link>}</div></div>
      </div>
      <div className="relative border-t border-white/5 py-4 text-center text-xs text-muted">© 2026 SPYDEX DRAFTX. Fictional fan-made game stats — not official anime power measurements. Cross-universe battles are simulations, not canonical outcomes.</div>
    </footer>
  );
}
