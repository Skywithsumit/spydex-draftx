import Link from "next/link";

export default function TermsPage() {
  return (
    <div className="mx-auto max-w-2xl px-4 py-12">
      <h1 className="gaming-title text-3xl">Terms of Use</h1>
      <p className="text-sm text-[#A5A5BC] mt-2">Last updated: 8 December 2026</p>
      <div className="glass rounded-2xl p-6 mt-6 space-y-4 text-sm leading-relaxed text-[#D1D5DB]">
        <p><b className="text-white">1. Free play.</b> SPYDEX DRAFTX is a free, points-based anime drafting and battle game. There is no cash betting, no paid entry, no money prizes and no real-money purchases.</p>
        <p><b className="text-white">2. Accounts.</b> You can play as a guest or create an account with an email address or a Google / Apple sign-in. You are responsible for keeping your account credentials safe.</p>
        <p><b className="text-white">3. Fan-made game.</b> Character names, universes and artwork are fan-made interpretations for entertainment. Power ratings and battle results are simulations, not official measurements or canonical outcomes. SPYDEX DRAFTX is not affiliated with, endorsed by, or connected to any anime studio or rights holder.</p>
        <p><b className="text-white">4. Fair play.</b> Do not cheat, abuse, impersonate other players, or disrupt rooms and battles. Accounts that break the game for others may be restricted.</p>
        <p><b className="text-white">5. Content.</b> Battle results, XP, levels and leaderboard positions are virtual and have no monetary value. We may change game rules, characters and features at any time.</p>
        <p><b className="text-white">6. Contact.</b> Questions about these terms: <a href="mailto:spydexdraftx@gmail.com" className="text-[#A78BFA] font-bold">spydexdraftx@gmail.com</a>.</p>
      </div>
      <Link href="/" className="inline-block mt-6 text-sm font-bold text-[#A78BFA]">← Back to home</Link>
    </div>
  );
}
