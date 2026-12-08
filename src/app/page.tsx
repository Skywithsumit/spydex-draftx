"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { Swords, Users, Trophy, Zap, Search, Sparkles, Crown, Flame, Shield, Star, Flower2, UserRound } from "lucide-react";
import { topCharacters, UNIVERSES, CHARACTERS } from "@/lib/data";
import { computeStats, useBrowserValue } from "@/lib/store";
import { playAsGuest } from "@/lib/auth";
import CharacterCard from "@/components/CharacterCard";
import SakuraRain from "@/components/SakuraRain";

import type { PlayerStats } from "@/lib/store";

const HOW = [
  { icon: Users, title: "1. Create a Room", text: "Pick a mode, universe, team size and timer. Share your 6-letter room code with friends." },
  { icon: Swords, title: "2. Draft Your Legends", text: "Take turns picking anime characters in a snake draft. Once picked, a character is gone for everyone." },
  { icon: Zap, title: "3. Battle & Dominate", text: "Run the seeded battle simulator, watch the rounds unfold, and climb the leaderboard with XP." },
];
const FAQS = [
  { q: "Is SPYDEX DRAFTX free?", a: "Yes. All play is points-based (XP). There is no cash, betting, wagering or money prizes anywhere on the platform." },
  { q: "How does the battle simulator decide a winner?", a: "It combines team power, speed advantage, ability counters, synergy and seeded per-round variance. The highest-rated team does not automatically win — underdogs can stage comebacks. Results are deterministic for the same teams and seed, so battles are replayable." },
  { q: "Are the power ratings official?", a: "No. They are game-balancing estimates created for fair play, not official canonical anime power measurements. Cross-universe battles are fictional simulations." },
  { q: "Can I play alone?", a: "Yes — create a room and add AI opponents to fill it, then draft and battle right away. Invite friends with the room code for real multiplayer." },
  { q: "Can I play without an account?", a: "Yes — Play as Guest and the full game works with no sign-up, including rooms with friends by code. Guest progress isn't saved: log in or sign up to save XP, level up, earn achievements and climb the leaderboard." },
  { q: "Do I need Supabase to play locally?", a: "No. Local mode stores everything in your browser. Connect Supabase (see README) for real accounts and realtime multiplayer across devices." },
];

export default function Home() {
  const router = useRouter();
  const [guestErr, setGuestErr] = useState("");
  const leaders: PlayerStats[] = useBrowserValue("leaders", () => computeStats().slice(0, 5), []);
  const featured = topCharacters(6);
  return (
    <div className="relative">
      <SakuraRain />
      <section className="relative overflow-hidden">
        <div className="absolute inset-0 pointer-events-none" style={{ background: "radial-gradient(600px 300px at 20% 0%, rgba(139,92,246,.35), transparent), radial-gradient(500px 300px at 85% 20%, rgba(56,189,248,.25), transparent), radial-gradient(700px 420px at 50% 10%, rgba(236,72,153,.28), transparent), radial-gradient(420px 260px at 8% 55%, rgba(249,168,212,.16), transparent)" }} />
        <div className="relative z-[2] mx-auto max-w-7xl px-4 py-20 md:py-28 text-center">
          <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}>
            <span className="inline-flex items-center gap-2 text-xs font-black tracking-[0.25em] text-[#F9A8D4] bg-[#EC4899]/15 border border-[#EC4899]/40 rounded-full px-4 py-1.5"><Flower2 size={14} className="sakura-float" /> SAKURA SEASON IN THE MULTIVERSE</span>
            <span className="mt-4 inline-flex items-center gap-2 text-xs font-black tracking-[0.25em] text-[#A78BFA] bg-[#8B5CF6]/15 border border-[#8B5CF6]/30 rounded-full px-4 py-1.5"><Sparkles size={14} /> THE ULTIMATE ANIME DRAFT EXPERIENCE</span>
            <h1 className="mt-6 text-5xl md:text-7xl font-black leading-[0.95] tracking-tight">BUILD YOUR DREAM<br /><span className="sakura-text">ANIME SQUAD.</span></h1>
            <p className="mt-5 text-lg text-[#9CA3AF] max-w-2xl mx-auto">Choose legendary characters. Draft your ultimate team. Challenge your friends. Prove who rules the multiverse.</p>
            <div className="mt-8 flex flex-col sm:flex-row gap-3 justify-center">
              <Link href="/create" className="gradient-bg glow rounded-xl px-8 py-3.5 font-black flex items-center justify-center gap-2"><Swords size={18} /> START BATTLE</Link>
              <Link href="/join" className="glass rounded-xl px-8 py-3.5 font-black flex items-center justify-center gap-2"><Users size={18} /> JOIN ROOM</Link>
              <Link href="/characters" className="glass rounded-xl px-8 py-3.5 font-black flex items-center justify-center gap-2"><Search size={18} /> EXPLORE CHARACTERS</Link>
            </div>
            <button onClick={async () => { setGuestErr(""); const res = await playAsGuest(); if (!res.ok) setGuestErr("Guest play is unavailable right now — please log in or try again."); else router.push("/dashboard"); }} className="mt-4 inline-flex items-center gap-2 text-sm font-bold text-[#A78BFA] hover:text-white"><UserRound size={16} /> Play as Guest — no account needed</button>
            {guestErr && <p className="text-sm text-red-400 mt-2">{guestErr}</p>}
            <div className="mt-10 flex justify-center gap-8 text-sm text-[#9CA3AF]">
              <span><b className="text-white text-xl block">{CHARACTERS.length}+</b>Characters</span>
              <span><b className="text-white text-xl block">{UNIVERSES.length}</b>Universes</span>
              <span><b className="text-white text-xl block">3</b>Game Modes</span>
              <span><b className="text-white text-xl block">100%</b>Free Play</span>
            </div>
          </motion.div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-12">
        <h2 className="text-2xl md:text-3xl font-black">Featured Battles</h2>
        <p className="text-[#9CA3AF] mt-1">Legendary matchups the community keeps talking about.</p>
        <div className="grid md:grid-cols-3 gap-4 mt-6">
          {[{ a: "Goku (Ultra Instinct)", b: "Saitama", tag: "Dream Match" }, { a: "Gojo", b: "Sukuna", tag: "Sorcerer War" }, { a: "Luffy (Gear 5)", b: "Naruto (Kurama Mode)", tag: "Rival Legends" }].map((f) => (
            <div key={f.tag} className="glass rounded-2xl p-5 card-hover">
              <span className="text-[10px] font-black tracking-wider bg-[#8B5CF6]/20 text-[#A78BFA] rounded-full px-2 py-1">{f.tag}</span>
              <div className="flex items-center justify-between mt-4 font-bold"><span>{f.a}</span><span className="gradient-text font-black">VS</span><span className="text-right">{f.b}</span></div>
              <Link href="/create" className="mt-4 block text-center text-sm font-bold gradient-bg rounded-lg py-2.5">Recreate this battle</Link>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-12">
        <div className="flex items-end justify-between"><div><h2 className="text-2xl md:text-3xl font-black">Popular Characters</h2><p className="text-[#9CA3AF] mt-1">Highest-rated legends in the draft pool.</p></div><Link href="/characters" className="text-sm font-bold text-[#A78BFA] shrink-0">View all →</Link></div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 mt-6">{featured.map((c) => <CharacterCard key={c.id} c={c} />)}</div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-12">
        <h2 className="text-2xl md:text-3xl font-black">Anime Universes</h2>
        <p className="text-[#9CA3AF] mt-1">Draft from {UNIVERSES.length} universes — or mix them all in one multiverse draft.</p>
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3 mt-6">
          {UNIVERSES.map((u) => (
            <Link key={u.id} href={`/characters?universe=${u.id}`} className="glass rounded-2xl p-4 card-hover">
              <div className="w-3 h-3 rounded-full mb-3" style={{ background: u.color }} />
              <div className="font-bold">{u.name}</div>
              <div className="text-xs text-[#9CA3AF] mt-1">{u.tagline}</div>
              <div className="text-xs mt-2 text-[#A78BFA] font-bold">{CHARACTERS.filter((c) => c.universe === u.id).length} characters</div>
            </Link>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-12">
        <h2 className="text-2xl md:text-3xl font-black">How It Works</h2>
        <div className="grid md:grid-cols-3 gap-4 mt-6">{HOW.map((s) => <div key={s.title} className="glass rounded-2xl p-6"><s.icon className="text-[#A78BFA]" size={28} /><h3 className="font-bold mt-3">{s.title}</h3><p className="text-sm text-[#9CA3AF] mt-1">{s.text}</p></div>)}</div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-12">
        <h2 className="text-2xl md:text-3xl font-black">Trending Challenges</h2>
        <div className="grid md:grid-cols-3 gap-4 mt-6">
          {[{ icon: Flame, t: "Speed Demon Draft", d: "Build a team averaging 90+ speed. Fastest squad wins the week." }, { icon: Shield, t: "Iron Wall Challenge", d: "Draft the highest-durability team and survive every round." }, { icon: Crown, t: "Multiverse Master", d: "Win 3 battles with characters from 5 different universes." }].map((c) => (
            <div key={c.t} className="glass rounded-2xl p-5 card-hover"><c.icon className="text-[#38BDF8]" size={24} /><h3 className="font-bold mt-3">{c.t}</h3><p className="text-sm text-[#9CA3AF] mt-1">{c.d}</p><Link href="/create" className="text-sm font-bold text-[#A78BFA] mt-3 inline-block">Take the challenge →</Link></div>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-12">
        <div className="flex items-end justify-between"><h2 className="text-2xl md:text-3xl font-black flex items-center gap-2"><Trophy className="text-[#F59E0B]" /> Global Leaderboard</h2><Link href="/leaderboard" className="text-sm font-bold text-[#A78BFA]">Full board →</Link></div>
        <div className="glass rounded-2xl mt-6 divide-y divide-white/5">
          {leaders.length === 0 ? <p className="p-6 text-[#9CA3AF] text-sm">No battles yet — be the first legend on the board. <Link href="/create" className="text-[#A78BFA] font-bold">Start a battle →</Link></p> :
            leaders.map((p, i) => (
              <Link key={p.userId} href={`/profile/${p.userId}`} className="flex items-center gap-4 p-4 hover:bg-white/5">
                <span className="font-black w-6 text-center">{i + 1}</span>
                <span className="w-9 h-9 rounded-full gradient-bg flex items-center justify-center text-xs font-bold">{p.username.slice(0, 2).toUpperCase()}</span>
                <span className="font-bold flex-1">{p.username}</span>
                <span className="text-sm text-[#9CA3AF]">{p.wins}W · {p.battles} battle{p.battles === 1 ? "" : "s"}</span>
                <span className="font-black text-[#A78BFA]">{p.xp} XP</span>
              </Link>
            ))}
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-12">
        <h2 className="text-2xl md:text-3xl font-black">Community Activity</h2>
        <div className="grid md:grid-cols-3 gap-4 mt-6">
          <div className="glass rounded-2xl p-5"><Star className="text-[#F59E0B]" /><p className="mt-3 text-sm">“Goku UI vs Saitama ended in an upset — the simulator gave Saitama the final round on a comeback surge!”</p><p className="text-xs text-[#9CA3AF] mt-2">— Draft of the day</p></div>
          <div className="glass rounded-2xl p-5"><Zap className="text-[#38BDF8]" /><p className="mt-3 text-sm">New this week: Gear 5 Luffy, Ultra Ego Vegeta and Shadow Monarch Jinwoo join the draft pool.</p><p className="text-xs text-[#9CA3AF] mt-2">— Roster update</p></div>
          <div className="glass rounded-2xl p-5"><Users className="text-[#A78BFA]" /><p className="mt-3 text-sm">Rooms support 2–8 players with snake drafts, timers and pause/resume for the host.</p><p className="text-xs text-[#9CA3AF] mt-2">— How rooms work</p></div>
        </div>
      </section>

      <section className="mx-auto max-w-4xl px-4 py-12">
        <h2 className="text-2xl md:text-3xl font-black text-center">Frequently Asked Questions</h2>
        <div className="mt-6 space-y-3">{FAQS.map((f) => <details key={f.q} className="glass rounded-xl p-4"><summary className="font-bold cursor-pointer">{f.q}</summary><p className="text-sm text-[#9CA3AF] mt-2">{f.a}</p></details>)}</div>
        <div className="text-center mt-10"><Link href="/create" className="gradient-bg glow rounded-xl px-8 py-3.5 font-black inline-flex items-center gap-2"><Swords size={18} /> START YOUR FIRST BATTLE</Link></div>
      </section>
    </div>
  );
}
