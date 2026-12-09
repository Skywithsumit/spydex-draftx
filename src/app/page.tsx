"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion, useReducedMotion, type Variants } from "framer-motion";
import Image from "next/image";
import { Swords, Users, Trophy, Zap, Skull, Flower2, UserRound, Wifi, Smartphone, ArrowRight, Sparkles, Bot, Layers, Coins } from "lucide-react";
import { topCharacters, UNIVERSES, CHARACTERS, getCharacter, ratingOf, type Character } from "@/lib/data";
import { ratingTier } from "@/lib/rating";
import { computeStats, useBrowserValue } from "@/lib/store";
import { dailyInfo, dailyTierLetter, DAILY_TIER_COLORS, type DailyInfo } from "@/lib/daily";
import { playAsGuest } from "@/lib/auth";
import { isEntered } from "@/lib/entered";
import LandingView from "@/components/LandingView";
import CharacterCard from "@/components/CharacterCard";
import ModeButtons from "@/components/ModeButtons";
import SakuraBackground from "@/components/SakuraBackground";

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

const FAN_IDS = ["goku-ui", "gojo", "luffy-gear5", "naruto-kcm"];
const FAN_ROT = [-13, -4, 5, 14];
const FAN_FLOAT_S = [5.2, 6.1, 5.7, 6.6]; // desynced sway durations
const FAN_FLOAT_DELAY_S = [0, 0.9, 0.5, 1.4];

// Staggered entrance variants for the hero left column.
const heroContainer: Variants = { hidden: {}, show: { transition: { staggerChildren: 0.09, delayChildren: 0.05 } } };
const heroItem: Variants = {
  hidden: { opacity: 0, y: 18 },
  show: { opacity: 1, y: 0, transition: { duration: 0.5, ease: "easeOut" } },
};
const heroLine: Variants = {
  hidden: { opacity: 0, y: 42, scale: 0.96 },
  show: (i: number) => ({ opacity: 1, y: 0, scale: 1, transition: { type: "spring", stiffness: 260, damping: 22, delay: 0.08 + i * 0.13 } }),
};

// Infinite character marquee: a duplicated track scrolling left forever
// (translateX(-50%) loop), pausing on hover. Portraits only; each tile links
// to that character's real page and shows the name on hover.
function MarqueeRow({ chars, durationS }: { chars: Character[]; durationS: number }) {
  const track = [...chars, ...chars];
  return (
    <div className="group relative overflow-hidden">
      <div className="hero-marquee flex w-max gap-3" style={{ animationDuration: `${durationS}s` }}>
        {/* One accessible name per tile (WCAG audit): the link's aria-label
            names it; the image is decorative inside the link (alt="") and
            the redundant title is dropped so screen readers hear the name
            exactly once. The visible name still shows on hover. */}
        {track.map((c, i) => (
          <Link key={`${c.id}-${i}`} href={`/character/${c.id}`} aria-label={c.name} className="group/tile relative h-36 w-24 shrink-0 overflow-hidden rounded-2xl border border-white/10 md:h-44 md:w-28">
            {c.image && <Image src={c.image} alt="" width={224} height={352} loading="lazy" className="h-full w-full object-cover transition duration-300 group-hover/tile:scale-105" />}
            <span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/80 to-transparent px-2 pb-1.5 pt-6 text-xs font-bold text-white opacity-0 transition group-hover/tile:opacity-100">{c.name}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}

// Fanned portrait cards for the hero: SPYDEX's own original AI portraits,
// tilted at different angles with gold borders, plus a gold roster badge.
// Entrance: cards start stacked/overlapped, then spring out to fanned angles;
// afterwards each sways gently on its own timing. Hover lifts + straightens.
// The name label is hidden on the small (mobile) fan where it overlapped.
function HeroFan({ tall = false }: { tall?: boolean }) {
  const reduce = useReducedMotion();
  const cards = FAN_IDS.map((id) => getCharacter(id)).filter(
    (c): c is NonNullable<ReturnType<typeof getCharacter>> => c?.image !== undefined
  );
  return (
    <div className={`relative mx-auto w-full max-w-md ${tall ? "h-[440px]" : "h-60"}`}>
      {cards.map((c, i) => (
        <motion.div
          key={c.id}
          className="absolute overflow-hidden rounded-2xl border-[3px] border-[#E8C46A] bg-[#151522]"
          style={{ left: `${i * 22}%`, top: i % 2 === 0 ? (tall ? 28 : 10) : 0, width: tall ? 168 : 100, height: tall ? 252 : 150, zIndex: i + 1, boxShadow: "0 18px 40px rgba(0,0,0,.5), 0 0 24px rgba(245,158,11,.22)" }}
          initial={reduce ? false : { opacity: 0, rotate: 0, y: 32, scale: 0.85 }}
          animate={{ opacity: 1, rotate: FAN_ROT[i], y: 0, scale: 1 }}
          transition={{ type: "spring", stiffness: 200, damping: 20, delay: 0.55 + i * 0.14 }}
          whileHover={reduce ? undefined : { scale: 1.07, rotate: FAN_ROT[i] * 0.45, y: -8, zIndex: 10 }}
        >
          <div className="hero-fan-float h-full w-full" style={{ animationDuration: `${FAN_FLOAT_S[i]}s`, animationDelay: `${FAN_FLOAT_DELAY_S[i]}s` }}>
            <Image src={c.image!} alt={`${c.name} — ${c.form}`} width={336} height={504} className="h-full w-full object-cover" />
            {tall && <span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/75 to-transparent px-2 pb-1.5 pt-6 text-xs font-bold text-white">{c.name}</span>}
          </div>
        </motion.div>
      ))}
      <Link href="/characters" aria-label={`${CHARACTERS.length} characters — browse the roster`} className="hero-badge-float absolute -bottom-4 left-0 z-10 flex h-20 w-20 flex-col items-center justify-center rounded-full bg-gradient-to-br from-[#FDE68A] via-[#F59E0B] to-[#B45309] text-ink shadow-xl ring-4 ring-[#16382A] transition hover:scale-105 md:h-24 md:w-24">
        <span className="font-num text-2xl font-bold leading-none md:text-3xl">{CHARACTERS.length}</span>
        <span className="text-caption font-black tracking-wider md:text-caption">CHARACTERS</span>
      </Link>
    </div>
  );
}

// Daily Draft card: fanned tier-letter cards for today's deck (reference
// style: S gold, A purple, B blue, C grey, D dark grey), big DAILY DRAFT,
// pink "{Universe} · #{day}", "Same cards for everyone. One try.", and a
// pink circular arrow to /daily. The deck is deterministic — the same 9
// cards for everyone, every day.
function DailyDraftCard({ info }: { info: DailyInfo }) {
  const FAN_ROT = [-24, -17, -11, -5, 0, 5, 11, 17, 24];
  return (
    <motion.section initial={{ opacity: 0, y: 28 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: "-60px" }} transition={{ duration: 0.55, ease: "easeOut" }} className="mx-auto max-w-7xl px-4 py-4">
      <Link href="/daily" aria-label={`Daily Draft number ${info.dayNumber}, ${info.universe.name} deck — same cards for everyone, one try`} className="green-panel green-card-hover group relative block overflow-hidden rounded-3xl p-6 md:p-8">
        <div aria-hidden="true" className="relative mx-auto h-28 w-full max-w-md">
          {info.deck.map((d, i) => {
            const r = ratingOf(d.character);
            return (
              <div key={d.character.id} className="absolute top-2 flex h-20 w-14 items-center justify-center rounded-xl border border-black/20 text-xl font-black text-ink shadow-lg" style={{ left: `${i * 10.5}%`, transform: `rotate(${FAN_ROT[i]}deg)`, background: DAILY_TIER_COLORS[dailyTierLetter(r)] }}>
                {dailyTierLetter(r)}
              </div>
            );
          })}
        </div>
        <div className="mt-2 flex items-end justify-between gap-4">
          <div className="min-w-0">
            <div className="text-3xl font-black tracking-tight text-cream md:text-5xl">DAILY DRAFT</div>
            <div className="mt-1 text-lg font-black text-pink">{info.universe.name} · #{info.dayNumber}</div>
            <p className="mt-1 text-sm text-sage">Same cards for everyone. One try.</p>
          </div>
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-[#F9A8D4] text-ink transition group-hover:scale-110 md:h-16 md:w-16"><ArrowRight size={26} /></span>
        </div>
      </Link>
    </motion.section>
  );
}

// Main-app home: the full existing homepage (hero, ModeButtons grid,
// Daily, Featured Battle, banners, marquee, characters, universes,
// How It Works, leaderboard, FAQ). Shown on "/" only after Play.
function FullHome() {
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const [guestErr, setGuestErr] = useState("");
  const [partyCode, setPartyCode] = useState("");
  const submitPartyCode = (e: React.FormEvent) => {
    e.preventDefault();
    const c = partyCode.trim().toUpperCase();
    router.push(c ? `/join?code=${c}` : "/join");
  };
  const leaders: PlayerStats[] = useBrowserValue("leaders", () => computeStats().slice(0, 5), []);
  const [dailyToday] = useState(() => dailyInfo(new Date()));
  const featured = topCharacters(6);
  // Marquee rows: stride-picked across the whole roster so both rows span
  // many universes (16 unique portraits each, duplicated for the loop).
  const marqueePool = CHARACTERS.filter((c) => c.image);
  const pickMarqueeRow = (start: number) => { const out: Character[] = []; for (let i = start; out.length < 16 && i < marqueePool.length; i += 5) out.push(marqueePool[i]); return out; };
  const marqueeA = pickMarqueeRow(0);
  const marqueeB = pickMarqueeRow(2);
  return (
    <div className="relative">
      <SakuraBackground />
      {/* Hero: no background of its own — the fixed sage field
          (#435146, SakuraBackground) shows through. The glow blobs below
          float over it. Cream/pink hero text keeps 5:1+ contrast on sage. */}
      <section className="relative overflow-hidden">
        <div aria-hidden="true" className="hero-drift pointer-events-none absolute -left-32 top-10 h-96 w-96 rounded-full" style={{ background: "radial-gradient(circle, rgba(236,72,153,.30), transparent 65%)" }} />
        <div aria-hidden="true" className="hero-drift-slow pointer-events-none absolute -right-24 top-40 h-[28rem] w-[28rem] rounded-full" style={{ background: "radial-gradient(circle, rgba(245,158,11,.22), transparent 65%)" }} />
        <div aria-hidden="true" className="hero-drift pointer-events-none absolute bottom-0 left-1/3 h-80 w-80 rounded-full" style={{ background: "radial-gradient(circle, rgba(139,92,246,.22), transparent 65%)" }} />
        <div className="relative z-[2] mx-auto max-w-7xl px-4 py-14 md:py-20">
          <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12">
            <motion.div className="min-w-0 lg:col-span-7" variants={heroContainer} initial={reduceMotion ? false : "hidden"} animate="show">
              {/* New brand banner: original purple logo art (swordsman, full moon,
                  sakura, "SPYDEX DRAFTX" wordmark). Headline below is untouched. */}
              <motion.div variants={heroItem} className="relative mb-5 w-full max-w-[560px] overflow-hidden rounded-2xl ring-1 ring-white/15 shadow-[0_0_36px_rgba(139,92,246,0.35)]">
                <Image src="/images/logo-banner.png" alt="SPYDEX DRAFTX — original logo banner" width={2352} height={1008} loading="eager" sizes="(max-width: 1024px) 100vw, 560px" className="h-auto w-full" />
              </motion.div>
              <motion.span variants={heroItem} className="inline-flex items-center gap-2 text-caption font-black tracking-[0.18em] text-pink-light bg-[#EC4899]/15 border border-[#EC4899]/40 rounded-full px-4 py-1.5 sm:text-xs sm:tracking-[0.25em]"><Flower2 size={14} className="sakura-float" /> SAKURA SEASON IN THE MULTIVERSE</motion.span>
              <motion.h1 variants={heroContainer} className="mt-5 text-[clamp(2.75rem,12.5vw,7.25rem)] font-black uppercase leading-[0.88] tracking-tight">
                <motion.span variants={heroLine} custom={0} className="block text-cream">Draft.</motion.span>
                <motion.span variants={heroLine} custom={1} className="block text-cream">Battle.</motion.span>
                <motion.span variants={heroLine} custom={2} className="dominate-shimmer dominate-animated block">Dominate.</motion.span>
              </motion.h1>
              <motion.p variants={heroItem} className="mt-5 max-w-xl text-lg text-mist">Draft legendary anime characters with friends, anywhere — make a room, share the code, and battle for the multiverse.</motion.p>
              <motion.div variants={heroItem} className="mt-8 pb-5 lg:hidden"><HeroFan /></motion.div>
              <motion.div variants={heroItem} className="relative mt-8 grid gap-4 sm:grid-cols-2">
                <Link href="/create" className="group relative overflow-hidden rounded-3xl p-6 text-ink shadow-xl transition hover:-translate-y-1" style={{ background: "linear-gradient(135deg,#FBCFE8 0%, #F9A8D4 35%, #F472B6 75%, #FB7185 100%)" }}>
                  <div aria-hidden="true" className="pointer-events-none absolute inset-0" style={{ background: "repeating-conic-gradient(from 180deg at 50% 118%, rgba(255,255,255,.38) 0deg 7deg, transparent 7deg 16deg)" }} />
                  <span aria-hidden="true" className="hero-shine pointer-events-none absolute inset-y-0 left-0 w-1/3" style={{ background: "linear-gradient(90deg, transparent, rgba(255,255,255,.55), transparent)" }} />
                  <div className="relative">
                    <Wifi size={28} />
                    <div className="mt-10 text-3xl font-black leading-[0.95]">Play<br />Online</div>
                    <p className="mt-2 text-sm font-semibold text-ink">Make a room. Friends join with a code.</p>
                    <span className="mt-4 inline-flex items-center gap-1 text-sm font-black">Start a room <ArrowRight size={16} className="transition group-hover:translate-x-1" /></span>
                  </div>
                </Link>
                <Link href="/join" className="group relative overflow-hidden rounded-3xl border border-[#38BDF8]/25 bg-[#0E2233] p-6 text-cream shadow-xl transition hover:-translate-y-1">
                  <Smartphone size={28} />
                  <div className="mt-10 text-3xl font-black leading-[0.95]">Join a<br />Room</div>
                  <p className="mt-2 text-sm font-semibold text-steel">Got a party code? Jump straight in.</p>
                  <span className="mt-4 inline-flex items-center gap-1 text-sm font-black text-pink">Enter a code <ArrowRight size={16} className="transition group-hover:translate-x-1" /></span>
                </Link>
              </motion.div>
              <motion.form variants={heroItem} onSubmit={submitPartyCode} className="mt-4 rounded-2xl border border-[#38BDF8]/20 bg-[#0D1F2D]/85 p-4">
                <label htmlFor="hero-party-code" className="text-xs font-black tracking-[0.3em] text-cream">PARTY CODE</label>
                <div className="mt-2 flex gap-3">
                  <input id="hero-party-code" value={partyCode} onChange={(e) => setPartyCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6))} maxLength={6} placeholder="ABCDEF" autoComplete="off" className="min-w-0 flex-1 rounded-lg border border-white/15 bg-white/5 px-4 py-3 font-mono text-lg tracking-[0.3em] uppercase text-cream placeholder:text-steel" />
                  <button type="submit" className="hero-join-pulse gradient-bg rounded-lg px-6 py-3 font-black flex items-center gap-2">JOIN <ArrowRight size={18} /></button>
                </div>
              </motion.form>
              <motion.div variants={heroItem}>
                <button onClick={async () => { setGuestErr(""); const res = await playAsGuest(); if (!res.ok) setGuestErr("Guest play is unavailable right now — please log in or try again."); /* Already on the homepage (entered) — stay here with all options + PLAY. */ }} className="mt-4 inline-flex items-center gap-2 text-sm font-bold text-pink hover:text-white"><UserRound size={16} /> Play as Guest — no account needed</button>
                {guestErr && <p className="text-sm text-red-400 mt-2">{guestErr}</p>}
                <div className="mt-8 flex flex-wrap gap-8 text-sm text-sage-light">
                  <span><b className="text-cream text-xl block">{CHARACTERS.length}+</b>Characters</span>
                  <span><b className="text-cream text-xl block">{UNIVERSES.length}</b>Universes</span>
                  <span><b className="text-cream text-xl block">7</b>Game Modes</span>
                  <span><b className="text-cream text-xl block">100%</b>Free Play</span>
                </div>
              </motion.div>
            </motion.div>
            <div className="hidden min-w-0 lg:col-span-5 lg:block"><HeroFan tall /></div>
          </div>
        </div>
      </section>

      {/* Rest of the homepage: no background of its own — the fixed sage
          field shows through (green-panel cards are translucent over it). */}
      <div>
      <ModeButtons />
      <DailyDraftCard info={dailyToday} />
      <motion.section initial={reduceMotion ? false : { opacity: 0, y: 28 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: "-60px" }} transition={{ duration: 0.55, ease: "easeOut" }} className="mx-auto max-w-7xl px-4 py-12">
        <div className="green-panel relative overflow-hidden rounded-3xl p-6 md:p-8">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-2 rounded-full border border-[#EC4899]/40 bg-[#EC4899]/15 px-4 py-1.5 text-caption font-black tracking-[0.25em] text-pink-light sm:text-xs"><Sparkles size={14} /> TODAY&rsquo;S FEATURED BATTLE</span>
            <span className="text-xs text-sage">Highest-rated legends in the draft pool</span>
          </div>
          <div className="mt-6 grid items-center gap-8 lg:grid-cols-2">
            <div>
              <div className="text-2xl font-black leading-tight text-cream md:text-3xl">Goku (Ultra Instinct) <span className="text-rose">VS</span> Saitama</div>
              <p className="mt-2 text-sm text-sage">Dream Match — the matchup the community keeps talking about. Recreate it in a room and run the battle simulator to see who really wins.</p>
              <Link href="/create" className="gradient-bg glow mt-5 inline-flex items-center gap-2 rounded-xl px-6 py-3 text-sm font-black">Recreate this battle <ArrowRight size={16} /></Link>
              <div className="mt-6 space-y-2">
                {[{ a: "Gojo", b: "Sukuna", tag: "Sorcerer War" }, { a: "Luffy (Gear 5)", b: "Naruto (Kurama Mode)", tag: "Rival Legends" }].map((f) => (
                  <div key={f.tag} className="flex flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-sm">
                    {/* Tag chip text lightened #A78BFA -> #C4B5FD: the accent
                        was 3.57:1 on the chip's purple/20 over the green
                        panel; lavender is ~6.2:1. */}
                    <span className="rounded-full bg-[#8B5CF6]/20 px-2 py-0.5 text-caption font-black tracking-wider text-lavender">{f.tag}</span>
                    <span className="font-bold text-cream">{f.a} <span className="text-rose">vs</span> {f.b}</span>
                    <Link href="/create" className="ml-auto text-xs font-bold text-pink">Recreate →</Link>
                  </div>
                ))}
              </div>
            </div>
            {/* role="group" makes the aria-label permitted (WCAG audit: a bare
                div may not carry aria-label). The fanned cards inside are
                individually labelled images. */}
            <div role="group" aria-label="Top-rated characters" className="relative mx-auto h-60 w-full max-w-md md:h-72">
              {featured.slice(0, 5).map((c, i) => (
                <div key={c.id} className="absolute overflow-hidden rounded-2xl border-2 border-[#E8C46A] bg-[#151522] shadow-2xl transition duration-300 hover:-translate-y-2 hover:scale-105" style={{ left: `${i * 18}%`, top: i % 2 === 0 ? 24 : 0, width: 96, height: 144, transform: `rotate(${[-12, -6, 0, 6, 12][i]}deg)`, zIndex: i + 1 }}>
                  {c.image && <Image src={c.image} alt={`${c.name} — ${c.form}`} width={192} height={288} className="h-full w-full object-cover" />}
                  <span className="absolute left-1 top-1 rounded bg-black/70 px-1.5 py-0.5 text-caption font-black text-cream">{ratingTier(ratingOf(c))}</span>
                  <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-2 pb-1 pt-5 text-xs font-bold text-white">{ratingOf(c).toFixed(1)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </motion.section>

      <motion.section initial={reduceMotion ? false : { opacity: 0, y: 28 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: "-60px" }} transition={{ duration: 0.55, ease: "easeOut" }} className="mx-auto max-w-7xl px-4 py-4">
        <Link href="/create" className="group relative block overflow-hidden rounded-3xl p-6 text-ink shadow-xl md:p-7" style={{ background: "linear-gradient(135deg,#FDE68A 0%, #F59E0B 55%, #D97706 100%)" }}>
          <span aria-hidden="true" className="hero-gold-shine pointer-events-none absolute inset-y-0 left-0 w-1/3" style={{ background: "linear-gradient(90deg, transparent, rgba(255,255,255,.6), transparent)" }} />
          <div className="relative flex flex-wrap items-center gap-4">
            <Coins size={36} />
            <div className="min-w-0 flex-1">
              <div className="text-2xl font-black md:text-3xl">$20 DRAFT CHALLENGE</div>
              <p className="text-sm font-semibold text-ink">$20 budget · 5 picks · strongest team wins. Choose &ldquo;$20 Draft Challenge&rdquo; in the game-mode list on the create page.</p>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-[#231A1E] px-4 py-2 text-sm font-black text-gold-light">Play now <ArrowRight size={16} className="transition group-hover:translate-x-1" /></span>
          </div>
        </Link>
      </motion.section>

      <motion.section initial={reduceMotion ? false : { opacity: 0, y: 28 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: "-60px" }} transition={{ duration: 0.55, ease: "easeOut" }} className="mx-auto max-w-7xl px-4 py-4">
        <Link href="/solo-role-draft?theme=anti-heroes" className="group relative block overflow-hidden rounded-3xl p-6 text-ink shadow-xl md:p-7" style={{ background: "linear-gradient(135deg,#FDE68A 0%, #F59E0B 55%, #D97706 100%)" }}>
          <span aria-hidden="true" className="hero-gold-shine pointer-events-none absolute inset-y-0 left-0 w-1/3" style={{ background: "linear-gradient(90deg, transparent, rgba(255,255,255,.6), transparent)" }} />
          <div className="relative flex flex-wrap items-center gap-4">
            <Skull size={36} />
            <div className="min-w-0 flex-1">
              <div className="text-2xl font-black md:text-3xl">ANTI-HEROES WEEK</div>
              <p className="text-sm font-semibold text-ink">Heroes with an edge — draft Light, Sasuke, Vegeta and more in Solo Role Draft, starting straight at the Anti-Heroes theme.</p>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-[#231A1E] px-4 py-2 text-sm font-black text-gold-light">Draft anti-heroes <ArrowRight size={16} className="transition group-hover:translate-x-1" /></span>
          </div>
        </Link>
      </motion.section>

      <motion.section initial={reduceMotion ? false : { opacity: 0, y: 28 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: "-60px" }} transition={{ duration: 0.55, ease: "easeOut" }} className="mx-auto max-w-7xl px-4 py-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Link href="/solo-role-draft" className="green-panel green-card-hover group rounded-3xl p-6">
            <Bot size={28} className="text-pink" />
            <div className="mt-8 text-2xl font-black text-cream">Solo Role Draft</div>
            <p className="mt-2 text-sm text-sage">Draft a 6-role team solo — pick a theme or an anime, choose Fair fight or Chaos, and chase a high score or beat the boss.</p>
            <span className="mt-4 inline-flex items-center gap-1 text-sm font-black text-pink">Start a Role Draft <ArrowRight size={16} className="transition group-hover:translate-x-1" /></span>
          </Link>
          <Link href="/collection" className="green-panel green-card-hover group rounded-3xl p-6">
            <Layers size={28} className="text-pink" />
            <div className="mt-8 text-2xl font-black text-cream">Your Collection</div>
            <p className="mt-2 text-sm text-sage">Every legend in one place — browse the roster by universe, rarity and theme, and track the characters you have collected.</p>
            <span className="mt-4 inline-flex items-center gap-1 text-sm font-black text-pink">Open your collection <ArrowRight size={16} className="transition group-hover:translate-x-1" /></span>
          </Link>
        </div>
      </motion.section>

      <motion.section initial={reduceMotion ? false : { opacity: 0, y: 28 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: "-60px" }} transition={{ duration: 0.55, ease: "easeOut" }} className="mx-auto max-w-7xl px-4 py-8">
        <div className="mb-4 flex items-end justify-between">
          <h2 className="text-sm font-black tracking-[0.25em] text-pink">FROM THE MULTIVERSE</h2>
          <Link href="/characters" className="text-sm font-bold text-pink">View all {CHARACTERS.length} characters →</Link>
        </div>
        <div className="space-y-3 overflow-hidden">
          <MarqueeRow chars={marqueeA} durationS={46} />
          <MarqueeRow chars={marqueeB} durationS={58} />
        </div>
      </motion.section>

      <motion.section initial={reduceMotion ? false : { opacity: 0, y: 28 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: "-60px" }} transition={{ duration: 0.55, ease: "easeOut" }} className="mx-auto max-w-7xl px-4 py-12">
        <div className="flex items-end justify-between"><div><h2 className="text-2xl md:text-3xl font-black text-cream">Popular Characters</h2><p className="text-sage mt-1">Highest-rated legends in the draft pool.</p></div><Link href="/characters" className="text-sm font-bold text-pink shrink-0">View all →</Link></div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 mt-6">{featured.map((c) => <CharacterCard key={c.id} c={c} />)}</div>
      </motion.section>

      <motion.section initial={reduceMotion ? false : { opacity: 0, y: 28 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: "-60px" }} transition={{ duration: 0.55, ease: "easeOut" }} className="mx-auto max-w-7xl px-4 py-12">
        <h2 className="text-2xl md:text-3xl font-black text-cream">Anime Universes</h2>
        <p className="text-sage mt-1">Draft from {UNIVERSES.length} universes — or mix them all in one multiverse draft.</p>
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3 mt-6">
          {UNIVERSES.map((u) => (
            <Link key={u.id} href={`/characters?universe=${u.id}`} className="green-panel green-card-hover rounded-2xl p-4">
              <div className="w-3 h-3 rounded-full mb-3" style={{ background: u.color }} />
              <div className="font-bold text-cream">{u.name}</div>
              <div className="text-xs text-sage mt-1">{u.tagline}</div>
              <div className="text-xs mt-2 text-pink font-bold">{CHARACTERS.filter((c) => c.universe === u.id).length} characters</div>
            </Link>
          ))}
        </div>
      </motion.section>

      <motion.section initial={reduceMotion ? false : { opacity: 0, y: 28 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: "-60px" }} transition={{ duration: 0.55, ease: "easeOut" }} className="mx-auto max-w-7xl px-4 py-12">
        <h2 className="text-2xl md:text-3xl font-black text-cream">How It Works</h2>
        <div className="grid md:grid-cols-3 gap-4 mt-6">{HOW.map((s) => <div key={s.title} className="green-panel rounded-2xl p-6"><s.icon className="text-pink" size={28} /><h3 className="font-bold mt-3 text-cream">{s.title}</h3><p className="text-sm text-sage mt-1">{s.text}</p></div>)}</div>
      </motion.section>

      <motion.section initial={reduceMotion ? false : { opacity: 0, y: 28 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: "-60px" }} transition={{ duration: 0.55, ease: "easeOut" }} className="mx-auto max-w-7xl px-4 py-12">
        <div className="flex items-end justify-between"><h2 className="text-2xl md:text-3xl font-black flex items-center gap-2 text-cream"><Trophy className="text-amber" /> Global Leaderboard</h2><Link href="/leaderboard" className="text-sm font-bold text-pink">Full board →</Link></div>
        <div className="green-panel rounded-2xl mt-6 divide-y divide-white/5">
          {leaders.length === 0 ? <p className="p-6 text-sage text-sm">No battles yet — be the first legend on the board. <Link href="/create" className="text-pink font-bold">Start a battle →</Link></p> :
            leaders.map((p, i) => (
              <Link key={p.userId} href={`/profile/${p.userId}`} className="flex items-center gap-4 p-4 hover:bg-white/5">
                <span className="font-black w-6 text-center text-cream">{i + 1}</span>
                <span className="w-9 h-9 rounded-full gradient-bg flex items-center justify-center text-xs font-bold">{p.username.slice(0, 2).toUpperCase()}</span>
                <span className="font-bold flex-1 text-cream">{p.username}</span>
                <span className="text-sm text-sage">{p.wins}W · {p.battles} battle{p.battles === 1 ? "" : "s"}</span>
                <span className="font-black text-pink">{p.xp} XP</span>
              </Link>
            ))}
        </div>
      </motion.section>

      <motion.section initial={reduceMotion ? false : { opacity: 0, y: 28 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: "-60px" }} transition={{ duration: 0.55, ease: "easeOut" }} className="mx-auto max-w-4xl px-4 py-12">
        <h2 className="text-2xl md:text-3xl font-black text-center text-cream">Questions</h2>
        <div className="mt-6 space-y-3">{FAQS.map((f) => <details key={f.q} className="green-panel rounded-xl p-4"><summary className="font-bold cursor-pointer text-cream">{f.q}</summary><p className="text-sm text-sage mt-2">{f.a}</p></details>)}</div>
        <div className="text-center mt-10"><Link href="/create" className="gradient-bg glow rounded-xl px-8 py-3.5 font-black inline-flex items-center gap-2"><Swords size={18} /> START YOUR FIRST BATTLE</Link></div>
      </motion.section>
      </div>
    </div>
  );
}

// "/" gate (minimalist overhaul): the clean landing until Play, the full
// homepage after. `entered` lives in sessionStorage (`sdx-entered`), so a
// fresh tab shows the landing again while in-tab navigation keeps the
// main app.
export default function Home() {
  // Start un-entered (matching the server render) and sync from
  // sessionStorage in the effect below — reading it in the initialiser
  // would hydrate-mismatch for an entered tab (server always renders
  // the landing). An entered tab briefly shows the landing, then the
  // effect swaps in the full homepage.
  const [entered, setEntered] = useState<boolean>(false);
  useEffect(() => {
    const sync = () => setEntered(isEntered());
    sync();
    window.addEventListener("sdx-entered-change", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("sdx-entered-change", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  if (!entered) return <LandingView onEntered={() => setEntered(true)} />;
  return <FullHome />;
}
