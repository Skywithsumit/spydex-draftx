import Link from "next/link";
import Logo from "@/components/Logo";
export default function Footer() {
  return (
    <footer className="border-t border-white/10 bg-[#0B0B14]">
      <div className="mx-auto max-w-7xl px-4 py-12 grid gap-8 md:grid-cols-4 text-sm">
        <div>
          <Logo compact />
          <p className="text-[#9CA3AF] mt-3">Draft your legends. Dominate the multiverse. Free points-based play — no cash, no betting, no prizes.</p>
        </div>
        <div><div className="font-bold mb-3">Play</div><div className="flex flex-col gap-2 text-[#9CA3AF]"><Link href="/create">Create Battle</Link><Link href="/join">Join Room</Link><Link href="/characters">Characters</Link><Link href="/leaderboard">Leaderboard</Link></div></div>
        <div><div className="font-bold mb-3">Account</div><div className="flex flex-col gap-2 text-[#9CA3AF]"><Link href="/dashboard">Dashboard</Link><Link href="/history">Battle History</Link><Link href="/settings">Settings</Link><Link href="/admin">Admin</Link></div></div>
        <div><div className="font-bold mb-3">Learn</div><div className="flex flex-col gap-2 text-[#9CA3AF]"><Link href="/how-to-play">How to Play</Link><Link href="/anime">Anime Universes</Link><Link href="/login">Log in</Link><Link href="/signup">Sign up</Link></div></div>
      </div>
      <div className="border-t border-white/5 py-4 text-center text-xs text-[#9CA3AF]">© 2026 SPYDEX DRAFTX. Fictional fan-made game stats — not official anime power measurements. Cross-universe battles are simulations, not canonical outcomes.</div>
    </footer>
  );
}
