import Link from "next/link";
import { Swords, Users, Zap, Trophy, Vote, Shield } from "lucide-react";

const STEPS = [
  { icon: Users, t: "Create or join a room", d: "Create a private or public room, or join with a 6-letter code. Rooms support 2–8 players, configurable team sizes (1–5), turn timers and universe restrictions." },
  { icon: Swords, t: "Draft in snake order", d: "Players take turns picking characters. Round 1 goes in order, round 2 reverses, and so on. A picked character is unavailable to everyone else. The host can pause or resume." },
  { icon: Zap, t: "Analyse your team", d: "After the draft, compare total power, average rating, attack/speed/durability and synergy (0–10) before the battle." },
  { icon: Trophy, t: "Run the battle simulator", d: "The seeded simulator plays rounds using ratings, speed edges, ability counters, synergy and per-round variance. The highest-rated team does not automatically win — comebacks happen. Same teams + same seed = same result." },
  { icon: Vote, t: "Vote & climb", d: "Vote for best team, best strategy and best pick (no self-voting, one vote per category, results hidden until voting closes). Wins earn 100 XP, losses 25 XP." },
];
export default function HowToPlayPage() {
  return (
    <div className="mx-auto max-w-4xl px-4 py-10">
      <h1 className="text-3xl font-black">How to <span className="gradient-text">Play</span></h1>
      <p className="text-[#9CA3AF] mt-2">Three modes: <b className="text-white">Anime Power Draft</b> (turn-based team building), <b className="text-white">1v1 Character Battle</b> (one character each), and <b className="text-white">Team vs Team</b> (full squads). All free, points-based play — no cash, no betting.</p>
      <div className="space-y-4 mt-8">{STEPS.map((s, i) => <div key={s.t} className="glass rounded-2xl p-5 flex gap-4"><span className="w-10 h-10 shrink-0 rounded-xl gradient-bg flex items-center justify-center font-black">{i + 1}</span><div><h2 className="font-black flex items-center gap-2"><s.icon size={18} className="text-[#A78BFA]" /> {s.t}</h2><p className="text-sm text-[#9CA3AF] mt-1">{s.d}</p></div></div>)}</div>
      <div className="glass rounded-2xl p-5 mt-6">
        <h2 className="font-black flex items-center gap-2"><Shield size={18} className="text-[#A78BFA]" /> The rating formula</h2>
        <p className="text-sm text-[#9CA3AF] mt-2">Overall = Attack × 0.25 + Speed × 0.15 + Durability × 0.15 + Abilities × 0.20 + Intelligence × 0.10 + Experience × 0.15 (out of 100). These are game-balancing estimates, not official canonical anime power measurements. Cross-universe battles are fictional simulations.</p>
      </div>
      <div className="flex gap-3 mt-8"><Link href="/create" className="gradient-bg rounded-lg px-6 py-3 font-black">START BATTLE</Link><Link href="/characters" className="glass rounded-lg px-6 py-3 font-bold">Explore characters</Link></div>
    </div>
  );
}
