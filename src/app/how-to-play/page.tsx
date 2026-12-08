import Link from "next/link";
import Image from "next/image";
import { Swords, Users, Zap, Trophy, Vote, Shield, CalendarDays } from "lucide-react";

const STEPS = [
  { icon: Users, t: "Create or join a room", d: "Create a private or public room, or join with a 6-letter code. Rooms support 2–8 players, configurable team sizes (1–5), turn timers and universe restrictions.", img: "/characters/naruto-kcm.jpg", alt: "Naruto" },
  { icon: Swords, t: "Draft in snake order", d: "Players take turns picking characters. Round 1 goes in order, round 2 reverses, and so on. A picked character is unavailable to everyone else.", img: "/characters/sasuke-rinnegan.jpg", alt: "Sasuke" },
  { icon: Zap, t: "Analyse your team", d: "After the draft, compare total power, average rating, attack/speed/durability and synergy (0–10) before the battle.", img: "/characters/gojo.jpg", alt: "Gojo" },
  { icon: Trophy, t: "Run the battle simulator", d: "The seeded simulator plays rounds using ratings, speed edges, ability counters, synergy and per-round variance. The highest-rated team does not automatically win — comebacks happen.", img: "/characters/goku-ui.jpg", alt: "Goku" },
  { icon: Vote, t: "Vote & climb", d: "Vote for best team, best strategy and best pick (no self-voting, one vote per category, results hidden until voting closes). Wins earn 100 XP, losses 25 XP.", img: "/characters/luffy-gear5.jpg", alt: "Luffy" },
];
export default function HowToPlayPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-10">
      {/* Hero banner with original crew artwork */}
      <div className="relative rounded-3xl overflow-hidden border border-[#8B5CF6]/30">
        <Image src="/images/howto-crew.jpg" alt="" fill priority className="object-cover object-top" />
        <div className="absolute inset-0 bg-gradient-to-r from-[#09090F]/95 via-[#09090F]/70 to-[#09090F]/20" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#09090F]/90 via-transparent to-transparent" />
        <div className="relative p-6 md:p-8">
          <h1 className="text-3xl md:text-4xl font-black flex items-center gap-2">How to <span className="gradient-text">Play</span></h1>
          <p className="text-[#D1D5DB] mt-2 max-w-2xl">Six modes: <b className="text-white">Anime Power Draft</b> (turn-based team building), <b className="text-white">$20 Draft Challenge</b> (build a 5-character team within a $20 budget — prices $2–$9 from ratings), <b className="text-white">Character Auction</b> (2 players, $20 each — fixed; bid on 10 characters one by one, 20s per lot, starting bid $1, minimum raise +$1; highest bidder wins; first to 5 wins a full team), <b className="text-white">Daily Draft</b> (one deck a day — the same 9 cards for everyone, skip 1, pick 5, Captain ×3, Vice Captain ×2, battle the Daily Rival), <b className="text-white">1v1 Character Battle</b> (one character each), and <b className="text-white">Team vs Team</b> (full squads). All free, points-based play — no cash, no betting.</p>
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 mt-6">
        {STEPS.map((s, i) => (
          <div key={s.t} className="glass rounded-2xl overflow-hidden flex flex-col">
            <div className="p-5 pb-3">
              <span className="w-10 h-10 rounded-xl gradient-bg flex items-center justify-center font-black">{i + 1}</span>
              <h2 className="font-black flex items-center gap-2 mt-3"><s.icon size={18} className="text-[#A78BFA] shrink-0" /> {s.t}</h2>
              <p className="text-sm text-[#9CA3AF] mt-1">{s.d}</p>
            </div>
            <div className="mt-auto relative h-28">
              <Image src={s.img} alt={s.alt} fill className="object-cover object-top" />
              <div className="absolute inset-0 bg-gradient-to-t from-[#151522] via-transparent to-transparent" />
            </div>
          </div>
        ))}
      </div>
      <div className="glass rounded-2xl p-5 mt-6">
        <h2 className="font-black flex items-center gap-2"><CalendarDays size={18} className="text-[#A78BFA]" /> Daily Draft — one deck a day</h2>
        <p className="text-sm text-[#9CA3AF] mt-2">Every day brings a new deck: the same 9 cards for everyone, from that day&rsquo;s universe (the universe rotates daily; Season 1 started 9 Oct 2026). Skip exactly 1 card, pick 5 from the remaining 8, then assign a Captain (rating ×3) and a Vice Captain (rating ×2) — your team score is the sum of the ratings with those multipliers. Submit and your team battles that day&rsquo;s seeded Daily Rival through the same simulator. You get exactly one try per day: logged-in players are locked in server-side, guests play in their own browser. The daily leaderboard ranks everyone by score (ties go to the earlier submission).</p>
        <Link href="/daily" className="text-sm font-bold text-[#A78BFA] mt-3 inline-block">Play today&rsquo;s Daily Draft →</Link>
      </div>
      <div className="glass rounded-2xl p-5 mt-6">
        <h2 className="font-black flex items-center gap-2"><Shield size={18} className="text-[#A78BFA]" /> The rating formula</h2>
        <p className="text-sm text-[#9CA3AF] mt-2">Overall = Attack × 0.25 + Speed × 0.15 + Durability × 0.15 + Abilities × 0.20 + Intelligence × 0.10 + Experience × 0.15 (out of 100). These are game-balancing estimates, not official canonical anime power measurements. Cross-universe battles are fictional simulations.</p>
      </div>
      <div className="flex flex-wrap gap-3 mt-8"><Link href="/create" className="gradient-bg rounded-lg px-6 py-3 font-black flex items-center gap-2"><Swords size={16} /> Start Battle</Link><Link href="/characters" className="glass rounded-lg px-6 py-3 font-bold flex items-center gap-2"><Users size={16} /> Explore characters</Link></div>
    </div>
  );
}
